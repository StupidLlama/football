"""重新編號（Tools shell，v3.2）：同一批框，換一種方法決定「這一格的誰是上一格的誰」。不用重跑 YOLO、不用 GPU。

ByteTrack 只看「框跟框重疊多少」，兩個人一靠近就常常換錯。這裡像一個記性比較好的助教：
1. 記得每個人往哪裡跑、多快（Kalman 濾波），先猜下一格會在哪，再看誰最接近那個位置。
2. 同時比長相（上衣、褲子、襪子的顏色 look），位置差不多時，穿得像的優先。跟別人疊在一起時不更新長相，不然會記成別人的衣服（v3.4）。
3. 前後遮擋：被前面的人擋住時，框會滑到前面那個人身上，所以少相信框、多相信原本跑的方向（v3.3，Evan 的點子）；
   框突然變矮、下面有別人擋著 → 看到的「腳」是假的，用這個位置平常的身高把腳補回去。
4. 全部的人一起配（匈牙利演算法），不是一個一個先搶先贏。
5. 斷掉的片段一起接：用跑得到的距離、方向、長相，挑整體最合理的接法；兩隊的人一定不接。

單位是「公尺」。沒有場地校正時，用每個人的身高當尺（身高 ≈ 1.8 公尺）；有校正（Camera，網站點場地那幾個點算出來的）
就是真的公尺，而且知道遠近，還可以把場外的人先拿掉。

要 numpy、scipy，所以放在 infra；門檻（FollowRules）在 domain/tracking.py、config/settings.toml 的 [follow]。
"""
from dataclasses import dataclass, replace

import numpy as np

from domain.stitching import StitchRules, cut_pieces
from domain.tracking import PLAYER, Detection, FollowRules

BODY = 1.8          # 身高幾公尺（把身高換成公尺用）
NO = 1e6            # 不可能的配對


def _covered(x: np.ndarray, top: np.ndarray, w: np.ndarray, h: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """每個框（被「腳比較低 = 站在前面」的框擋住幾成、跟任何一個框重疊多少 IoU），各取最多的那一個。"""
    foot = top + h
    wide = np.minimum.outer(x + w / 2, x + w / 2) - np.maximum.outer(x - w / 2, x - w / 2)
    high = np.minimum.outer(foot, foot) - np.maximum.outer(top, top)
    both, size = np.maximum(wide, 0) * np.maximum(high, 0), w * h
    iou = both / (np.add.outer(size, size) - both)
    np.fill_diagonal(iou, 0)
    return np.where(foot[None] > foot[:, None], both / size[:, None], 0).max(1, initial=0), iou.max(1, initial=0)


# ---------- 畫面 → 公尺 ----------

@dataclass(frozen=True)
class Camera:
    """網站的場地校正（web/lib/pitch.ts 的 Camera）：畫面 0–1 → 視線 → 3×3 矩陣 → 球場公尺。兩邊的公式要一樣。"""
    kind: str                       # lens：一般鏡頭 / sweep：超寬全景
    p: tuple[float, float]
    h: tuple[float, ...]            # 3×3，一列一列
    aspect: float                   # 寬 ÷ 高
    length: float = 105.0
    width: float = 68.0

    def to_pitch(self, u: np.ndarray, v: np.ndarray) -> np.ndarray:
        x, y = 2 * u - 1, (2 * v - 1) / self.aspect
        if self.kind == "lens":
            rays = np.stack([x, y, 1 + self.p[0] * (x * x + y * y)], -1)
        else:
            t, f = x * self.p[0], y * self.p[0] + self.p[1]
            rays = np.stack([np.sin(t) * np.cos(f), np.sin(f), np.cos(t) * np.cos(f)], -1)
        q = rays @ np.array(self.h).reshape(3, 3).T
        w = np.maximum(q[:, 2:], 1e-6)                    # 地平線以上沒有地面：推到很遠
        k = self.length / 2
        return q[:, :2] / w * k + [k, self.width / 2]


@dataclass
class _Frame:
    t: float
    dets: list[Detection]
    look: np.ndarray                # n×9，沒有長相 = nan
    conf: np.ndarray
    pos: np.ndarray                 # n×2 公尺（腳）
    jac: np.ndarray                 # n×2×2：框偏一個身高，位置差幾公尺（遠的人深度很不準，近的比較準）
    unit: np.ndarray                # n：這裡的 1 公尺要當幾公尺看（沒有校正時，遠的人看起來跑得慢）
    hidden: np.ndarray              # n：下半身被擋住
    covered: np.ndarray             # n：被站在前面的人擋住幾成（0–1）
    mixed: np.ndarray               # n：跟別人的框重疊多少（IoU）


def _usual_height(x: np.ndarray, foot: np.ndarray, h: np.ndarray):
    """站在畫面某個位置的人平常框多高：log(身高) 對位置的二次曲線，不怕離譜的框（一直降低離群的比重）。"""
    if len(h) < 200:                                      # 太少，算不出曲線：全部當一樣高
        m = float(np.median(h)) if len(h) else 0.1
        return lambda u, v: np.full(np.shape(u), m)

    def basis(u, v):
        u = u * 2 - 1
        return np.stack([np.ones_like(u), u, v, u * u, u * v, v * v, u * u * v, u ** 4], -1)

    A, y, w = basis(x, foot), np.log(h), np.ones(len(h))
    b = np.zeros(A.shape[1])
    for _ in range(20):
        s = np.sqrt(w)[:, None]
        b = np.linalg.lstsq(A * s, y * s[:, 0], rcond=None)[0]
        w = 1 / np.maximum(np.abs(y - A @ b), 0.02)
    lo, hi = np.log(h.min()), np.log(h.max())
    return lambda u, v: np.exp(np.clip(basis(u, v) @ b, lo, hi))


def _frames(players: list[Detection], rules: FollowRules, aspect: float, camera: Camera | None) -> list[_Frame]:
    by_t: dict[float, list[Detection]] = {}
    for d in players:
        by_t.setdefault(d.t, []).append(d)
    good = [d for d in players if d.conf > 0.5] or players
    usual = _usual_height(np.array([d.x for d in good]), np.array([d.y + d.h / 2 for d in good]), np.array([d.h for d in good]))
    middle = float(np.median([d.h for d in good]))
    out = []
    for t in sorted(by_t):
        ds = by_t[t]
        x, w, h = (np.array([getattr(d, k) for d in ds]) for k in ("x", "w", "h"))
        top = np.array([d.y for d in ds]) - h / 2
        foot = top + h
        full = foot.copy()                                # 頭的位置不變，照平常身高，腳應該在哪
        for _ in range(4):
            full = top + usual(x, full)
        hidden = np.zeros(len(ds), bool)
        for i in np.where(h < rules.short * (full - top))[0]:
            over = (foot > foot[i] - 0.002) & (np.abs(x - x[i]) < (w + w[i]) / 2) & (top < foot[i])
            over[i] = False
            hidden[i] = over.any()                        # 太矮、而且下面有人擋著，才算被遮住
        foot = np.where(hidden, full, foot)
        tall = usual(x, foot)
        if camera is None:
            k = BODY / middle
            pos = np.stack([x * aspect, foot], -1) * k
            jac = np.eye(2)[None] * (tall * k)[:, None, None]
            unit = tall / middle
        else:
            pos = camera.to_pitch(x, foot)
            e = 1e-3
            jac = np.stack([(camera.to_pitch(x + e / aspect, foot) - pos) / e, (camera.to_pitch(x, foot + e) - pos) / e], -1)
            jac = jac * tall[:, None, None]
            unit = np.ones(len(ds))
        look = np.array([d.look if d.look is not None and len(d.look) == 9 else [np.nan] * 9 for d in ds], float)
        out.append(_Frame(t, ds, look, np.array([d.conf for d in ds]), pos, jac, unit, hidden, *_covered(x, top, w, h)))
    return out


# ---------- 一格一格往下跟 ----------

@dataclass
class _Person:
    id: int
    x: np.ndarray                   # 位置、速度（公尺、公尺／秒）
    P: np.ndarray                   # 多不確定（4×4）
    t: float
    seen: float
    look: np.ndarray
    unit: float


def _follow(frames: list[_Frame], rules: FollowRules) -> list[list[int]]:
    """回傳每一格每個框的新編號（−1 = 沒把握，不編）。"""
    from scipy.optimize import linear_sum_assignment

    people: list[_Person] = []
    count, ids = 0, []
    for f in frames:
        spread = np.zeros((len(f.dets), 2, 2))
        spread[:, 0, 0] = rules.box_x ** 2
        spread[:, 1, 1] = np.where(f.hidden, rules.box_hidden, rules.box_y) ** 2
        spread[f.covered > rules.covered] = np.diag([rules.covered_x ** 2, rules.covered_y ** 2])
        noise = f.jac @ spread @ np.transpose(f.jac, (0, 2, 1)) + np.eye(2) * 0.05 ** 2
        people = [p for p in people if f.t - p.seen <= rules.keep_s]
        for p in people:                                  # 先猜每個人現在在哪
            dt = f.t - p.t
            step = np.eye(4)
            step[0, 2] = step[1, 3] = dt
            a = (rules.accel * p.unit) ** 2
            q = np.array([[dt ** 4 / 4, dt ** 3 / 2], [dt ** 3 / 2, dt ** 2]]) * a
            p.x, p.P, p.t = step @ p.x, step @ p.P @ step.T, f.t
            for k in (0, 1):
                p.P[np.ix_([k, k + 2], [k, k + 2])] += q
            if f.t - p.seen > 0.3:                        # 看不到一陣子：慢慢當他停下來
                p.x[2:] *= np.exp(-dt / 1.5)
        out = [-1] * len(f.dets)
        free_p, free_d = list(range(len(people))), list(range(len(f.dets)))
        for lo, hi in ((rules.sure_conf, 9.0), (0.0, rules.sure_conf)):      # 清楚的框先配，模糊的再補
            js = [j for j in free_d if lo <= f.conf[j] < hi]
            if not js or not free_p:
                continue
            where = np.array([people[i].x[:2] for i in free_p])
            S = np.array([people[i].P[:2, :2] for i in free_p])[:, None] + noise[js][None]
            gap = f.pos[js][None] - where[:, None]
            inv = np.linalg.inv(S)
            far = np.einsum("abi,abij,abj->ab", gap, inv, gap)               # 差幾個標準差（平方）
            cost = far + np.log(np.linalg.det(S) / np.linalg.det(noise[js])[None])
            looks = np.array([people[i].look for i in free_p])
            cost += rules.w_look * np.nan_to_num(((looks[:, None] - f.look[js][None]) ** 2).mean(-1)) / rules.look_scale ** 2
            cost = np.where(far > rules.gate, NO, cost)
            got_p, got_d = set(), set()
            for a, b in zip(*linear_sum_assignment(cost)):
                if cost[a, b] >= rules.gate * 1.5:
                    continue
                p, j = people[free_p[a]], js[b]
                K = p.P[:, :2] @ inv[a, b]
                p.x = p.x + K @ gap[a, b]
                p.P = p.P - K @ p.P[:2]
                fast = np.hypot(*p.x[2:]) / (rules.max_speed * f.unit[j])
                if fast > 1:
                    p.x[2:] /= fast
                p.seen, p.unit = f.t, f.unit[j]
                if not np.isnan(f.look[j]).any() and f.mixed[j] <= rules.mixed:
                    p.look = f.look[j].copy() if np.isnan(p.look).any() else 0.93 * p.look + 0.07 * f.look[j]
                out[j] = p.id
                got_p.add(free_p[a])
                got_d.add(j)
            free_p = [i for i in free_p if i not in got_p]
            free_d = [j for j in free_d if j not in got_d]
        for j in free_d:                                  # 沒人認領、又很清楚的框 = 新出現的人
            if f.conf[j] >= rules.new_conf:
                count += 1
                P = np.zeros((4, 4))
                P[:2, :2] = noise[j]
                P[2:, 2:] = np.eye(2) * (3 * f.unit[j]) ** 2
                people.append(_Person(count, np.r_[f.pos[j], 0, 0], P, f.t, f.t, f.look[j].copy(), float(f.unit[j])))
                out[j] = count
        ids.append(out)
    return ids


# ---------- 斷掉的片段一起接 ----------

def _edge(rows: list[tuple], at_end: bool):
    """片段開頭／結尾的位置和速度（最後 1 秒擬合一條直線）。rows = (t, 位置, 單位, 被擋住)。"""
    rows = [r for r in rows if not r[3]] or rows
    t0 = rows[-1][0] if at_end else rows[0][0]
    near = [r for r in rows if abs(r[0] - t0) <= 1.0]
    P = np.array([r[1] for r in near])
    if len(near) < 4:
        return P.mean(0), np.zeros(2), t0
    v, p = np.polyfit(np.array([r[0] for r in near]) - t0, P, 1)
    fast = np.hypot(*v) / (9 * near[0][2])
    return p, v / max(1.0, fast), t0


def _join(dets: list[Detection], place: dict[int, tuple], rules: FollowRules, stitch: StitchRules) -> list[Detection]:
    """全部片段一起決定誰接誰：接的成本加起來最小；太勉強的寧可不接（no_link）。"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import min_weight_full_bipartite_matching

    pieces = cut_pieces(dets, stitch)                     # 換隊的地方先切開（v3.1.2 分隊鎖）
    n = len(pieces)
    if n < 2:
        return dets
    rows = [[(d.t, *place[id(d)]) for d in p.dets] for p in pieces]
    first, last = [_edge(r, False) for r in rows], [_edge(r, True) for r in rows]

    def look(ds):
        ls = [d.look for d in ds if d.look is not None and len(d.look) == 9]
        return (np.median(ls, 0), len(ls)) if ls else (None, 0)

    begin = [look([d for d in p.dets if d.t <= p.start + 8]) for p in pieces]
    finish = [look([d for d in p.dets if d.t >= p.end - 8]) for p in pieces]
    starts = np.array([p.start for p in pieces])
    I, J, C = [], [], []
    for i, p in enumerate(pieces):
        pe, ve, te = last[i]
        for j in np.where((starts > p.end) & (starts <= p.end + rules.max_gap_s))[0]:
            q = pieces[j]
            if p.team is not None and q.team is not None and p.team != q.team:
                continue
            ps, vs, ts = first[j]
            unit = (rows[i][-1][2] + rows[j][0][2]) / 2
            gap = max(ts - te, 0.08)
            if np.hypot(*(ps - pe)) > (2.5 + rules.max_speed * 0.75 * gap) * unit:     # 跑不到
                continue
            half = 0.75 * (1 - np.exp(-gap / 1.5))        # 兩邊各往中間推一點，看碰不碰得到
            miss = ((pe + ve * half) - (ps - vs * half)) / unit
            sd = np.hypot(0.8, 1.3 * gap)
            c = miss @ miss / sd ** 2 + 4 * np.log(sd / 0.8)
            (la, na), (lb, nb) = finish[i], begin[j]
            if na and nb:
                few = np.sqrt(1 / min(na, 25) + 1 / min(nb, 25))
                c += np.mean((la - lb) ** 2) / rules.join_look ** 2 / (1 + 2 * few)
            if c < rules.no_link:
                I.append(i), J.append(j), C.append(c)
    # 每段一定要選一個：接某一段，或「後面沒有了」（自己專用的那一格，成本 no_link）。整體成本最小。
    # 稀疏矩陣裡 0 = 沒有這條路，所以全部加 10。
    cols = np.r_[np.array(J, int), n + np.arange(n)]
    m = coo_matrix((np.r_[np.array(C, float), np.full(n, rules.no_link)] + 10, (np.r_[np.array(I, int), np.arange(n)], cols)),
                   shape=(n, 2 * n)).tocsr()
    nxt = {i: j for i, j in zip(*min_weight_full_bipartite_matching(m)) if j < n}
    head: dict[int, int] = {}
    for i in sorted(range(n), key=lambda i: pieces[i].start):
        head.setdefault(i, i)
        if i in nxt:
            head[nxt[i]] = head[i]
    owner = {id(d): head[i] + 1 for i, p in enumerate(pieces) for d in p.dets}
    return [replace(d, track=owner[id(d)]) if id(d) in owner else d for d in dets]


def renumber(dets: list[Detection], rules: FollowRules, stitch: StitchRules, camera: Camera | None = None) -> list[Detection]:
    """同一批框重新編號。沒把握的框（不清楚、又接不到任何人）不編號、直接拿掉；球原樣保留。
    camera 有給就用真的公尺，並先拿掉場外 rules.outside 公尺以上的人（替補、教練席、觀眾）。"""
    players = [d for d in dets if d.kind == PLAYER]
    rest = [d for d in dets if d.kind != PLAYER]
    if not players:
        return list(dets)
    players = [d for d in players if d.conf >= rules.min_conf]
    if not players:
        return rest
    frames = _frames(players, rules, stitch.aspect, camera)
    named: list[Detection] = []
    place: dict[int, tuple] = {}
    for f, ids in zip(frames, _follow(frames, rules)):
        for j, no in enumerate(ids):
            if no < 0:
                continue
            x, y = f.pos[j]
            if camera is not None and not (-rules.outside <= x <= camera.length + rules.outside
                                           and -rules.outside <= y <= camera.width + rules.outside):
                continue
            d = replace(f.dets[j], track=no)
            named.append(d)
            place[id(d)] = (f.pos[j], float(f.unit[j]), bool(f.hidden[j]))
    if not named:
        return rest
    return sorted(_join(named, place, rules, stitch) + rest, key=lambda d: d.t)
