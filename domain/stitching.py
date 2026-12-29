"""追蹤片段合併（Core，v3.1.1）：把 ByteTrack 的短片段接成「一個人一個編號」。純 Python。

比喻：賽後看錄影帶整理出場名單。攝影機常常「跟丟」——兩個人交叉、被擋住、離太遠看不清——
ByteTrack 就會換一個新編號。但我們是**賽後**分析，整支影片都在，可以往前往後看，把碎片接回去：

1. 切段：同一個編號中間斷太久、或一格之間跳太遠（人不可能跑那麼快），切成兩段，避免 ByteTrack 接錯人。
2. 接段：A 段結束後，B 段在「A 跑得到的地方」出現，而且穿著、身高像 → 很可能是同一個人。
   - 跑得到：用身高當尺（遠的人小、近的人大），一秒最多跑 max_speed 個身高（10 m/s ≈ 5.5 個身高）。
   - 像：上半身顏色（不假設有球衣、號碼；穿便服也能比）、框的高度。
   - 同時出現在畫面上的兩段一定是不同人（一個人不會在兩個地方）。
3. 交叉配對（Evan 的「消去法」）：兩個人交叉後分不出誰是誰，先記成一組「待定」，
   再用整段（前面＋後面很多秒）的顏色和身高重新比一次，選總差異最小的配法；還是分不出來就不接，留給網站讓人選。
4. 提示（Hint）：沒接的地方，把「最像的下一段」和「交叉的兩人」變成網站上的題目，球隊管理員點一下就修好。

v3.1.2 修正：
5. 分隊鎖：上衣色調分兩隊，同一段裡連續好幾格換成另一隊 → 切開；兩隊的段一定不接。
6. 跑動：速度、方向用最後一秒擬合一條直線；接起來要掉頭的成本比較高。
7. 緩衝區（Evan 的點子）：切開的那頭先扣掉幾秒不拿來判斷（overlap_s，實測還沒變好，預設關）。
8. re-ID 指紋：Colab 用 OSNet 每秒幫每個人算一個「長相指紋」，接段和消去法都多看指紋像不像（w_reid）。

門檻都在 config/settings.toml 的 [stitching]。不需要重跑 YOLO：直接吃 .tracks.csv。
"""
from bisect import bisect_right
from dataclasses import dataclass, field, replace
from math import hypot
from statistics import median

from domain.tracking import PLAYER, Detection


@dataclass(frozen=True)
class StitchRules:
    max_gap_s: float = 15.0         # 斷掉幾秒內還可以接
    cut_gap_s: float = 0.6          # 同一個編號中間斷超過這麼久，先切開重新判斷
    max_speed: float = 5.5          # 一秒最多跑幾個身高（約 10 m/s）
    margin: float = 1.0             # 位置誤差容許幾個身高（框會抖）
    max_color: float = 100.0        # 顏色差多少以內才可能是同一人（RGB 距離，0–441）
    max_size: float = 0.35          # 身高差幾成以內（遠近造成的變化）
    w_color: float = 0.1            # 成本裡顏色的比重（小球員顏色很雜，主要拿來擋不同隊，不太拿來比）
    w_gap: float = 1.5              # 成本裡「斷越久越不確定」的比重（每秒算幾個身高）
    w_size: float = 0.0             # 成本裡身高差的比重
    split_look: float = 0.0         # 同一段裡前 1 秒和後 1 秒長相差超過這個 → 可能換了人，切開（0 = 不切；研究報告的 GTA 方法）
    max_look: float = 60.0          # 有「長相」（look：上衣、褲子、腿三塊顏色）時，用這兩個取代 max_color、w_color
    w_look: float = 1.0
    sure: float = 0.0               # 只接「明顯最像」的：第二像的成本要多這麼多（前後兩邊都要），不然寧可不接（少接一次 = 管理員點一次；接錯 = 點兩次）
    same_track: float = 0.5         # 原本就是同一個 ByteTrack 編號（被我們切開的）→ 成本減這麼多（ByteTrack 大部分時候是對的）
    tie: float = 0.15               # 兩種配法成本差不到這個 → 算分不出來：兩邊都不接，變成網站上的一題
    max_hints: int = 200            # 最多給幾題（網站一題一題問）
    crowd: float = 0.0              # 兩個人靠這麼近（幾個身高）時 ByteTrack 最容易換錯人：進出人群的地方都先切開，0 = 不切
    event: float = 0.0              # 旁邊（幾個身高內）有別的編號剛出現或消失 → 可能兩個人被框成一個又分開，也切開；0 = 不切
    aspect: float = 4096 / 1080     # 畫面寬 ÷ 高（x、y 是畫面比例，要換回同一把尺）
    # v3.1.2 分隊鎖：球衣顏色分兩隊，同一段裡顏色「換隊」就切開，兩隊的段永遠不接
    team_run: int = 0               # 連續幾格都是另一隊才算真的換隊（0 = 不用分隊鎖；短短幾格可能是框到旁邊的人）
    team_sure: float = 0.7          # 一段裡七成以上的格子同一隊，才算「確定是這隊」
    team_gap: float = 0.15          # 一格離兩隊顏色的距離差不到這麼多成 → 這格不算（擠在一起、看不清楚）
    # v3.1.2 緩衝區（Evan 的點子）：切開的地方前後 overlap_s 秒先不拿來判斷，用乾淨的格子決定誰接誰，最後再分回去
    overlap_s: float = 0.0
    # v3.1.2 跑動：速度、方向用最後 vel_window 秒擬合；接起來要急轉彎的，成本加 w_turn（方向差 180 度 = 加滿）
    vel_window: float = 1.0
    w_turn: float = 0.0
    turn_speed: float = 1.0         # 跑得比這慢（每秒幾個身高）就不看方向（站著的人方向亂跳）
    # v3.1.2 re-ID 指紋（Detection.emb，Colab 每秒算一格）：越不像成本越高；max_reid > 0 時太不像就不接
    w_reid: float = 0.0
    max_reid: float = 0.0


@dataclass
class Piece:
    """一段連續的追蹤（同一個人一定沒錯的那一小段）。"""
    id: int
    track: int                                       # 原本 ByteTrack 的編號
    dets: list[Detection] = field(default_factory=list)
    cut_start: bool = False                          # 開頭是我們切的（不是 ByteTrack 自己開始的）→ 開頭幾格可能不乾淨
    cut_end: bool = False
    team: int | None = None                          # 0 / 1：確定是哪一隊；None = 分不出來

    def clean(self, at_end: bool, overlap: float) -> list[Detection]:
        """拿來判斷的格子：切開的那一頭扣掉 overlap 秒（緩衝區）；扣完太少就整段都用。"""
        if overlap <= 0 or not (self.cut_end if at_end else self.cut_start):
            return self.dets
        if at_end:
            ds = [d for d in self.dets if d.t <= self.end - overlap]
        else:
            ds = [d for d in self.dets if d.t >= self.start + overlap]
        return ds if len(ds) >= 3 else self.dets

    @property
    def start(self) -> float:
        return self.dets[0].t

    @property
    def end(self) -> float:
        return self.dets[-1].t

    def height(self) -> float:
        if "_h" not in self.__dict__:
            self.__dict__["_h"] = median(d.h for d in self.dets[-5:] + self.dets[:5])
        return self.__dict__["_h"]

    def edge_color(self, at_end: bool, overlap: float = 0.0):
        key = "_ce" if at_end else "_cs"
        if key not in self.__dict__:
            ds = self.clean(at_end, overlap)
            self.__dict__[key] = self.color(ds[-20:] if at_end else ds[:20])
        return self.__dict__[key]

    def edge_emb(self, at_end: bool, overlap: float = 0.0, n: int = 5):
        """開頭／結尾（扣掉緩衝區）最多 n 個有指紋的格子，平均起來的指紋；這段都沒有指紋就 None。"""
        key = "_ee" if at_end else "_es"
        if key not in self.__dict__:
            ds = self.clean(at_end, overlap)
            embs = [d.emb for d in (reversed(ds) if at_end else ds) if d.emb]
            self.__dict__[key] = mean_emb(embs[:n])
        return self.__dict__[key]

    def color(self, dets: list[Detection] | None = None) -> tuple[float, float, float] | None:
        cs = [_appearance(d) for d in (dets if dets is not None else self.dets)]
        cs = [c for c in cs if c is not None]
        return tuple(median(c[i] for c in cs) for i in range(len(cs[0]))) if cs else None   # type: ignore[return-value]


@dataclass(frozen=True)
class Link:
    a: int                          # 前一段（Piece.id）
    b: int                          # 後一段
    cost: float


SAME, CROSSING = "same", "crossing"


@dataclass(frozen=True)
class Hint:
    """給球隊管理員的提示（網站上變成一題）：合併後的編號 a 結束後，b 很可能是同一個人。
    - same：沒把握所以沒接，但 b 是 a 最像的下一段（「編號 31 是不是編號 12？」）
    - crossing：a、另一個人在第 t 秒交叉，分不出誰是誰，所以都沒接；同一個 t 有兩題，是比較可能的配法
      （網站問：「交叉後誰是誰？」對 → 照這樣配；相反 → 對調）"""
    a: int
    b: int
    kind: str
    t: float                        # b 出現的秒數（管理員跳到這裡看）
    score: float                    # 多有把握 0–1


@dataclass(frozen=True)
class StitchResult:
    detections: list[Detection]     # 編號換成合併後的（球、沒編號的框原樣保留）
    mapping: dict[int, list[int]]   # 合併後的編號 → 原本 ByteTrack 的哪些編號
    hints: list[Hint]
    pieces: int                     # 切段後有幾段
    people: int                     # 合併後剩幾個編號


def _appearance(d: Detection):
    """長相：有 look（三塊顏色）用 look，沒有就用上半身顏色。"""
    return d.look if d.look is not None else d.color


def _hstep(a: Detection, b: Detection, aspect: float) -> float:
    """兩個框中心差幾個身高（x 換成跟 y 同一把尺）。"""
    h = max(1e-6, (a.h + b.h) / 2)
    return hypot((b.x - a.x) * aspect, b.y - a.y) / h


def _crowded(dets: list[Detection], rules: StitchRules) -> set[int]:
    """哪些框旁邊 crowd 個身高內有別人（用 id(框) 記）。同一秒的框先照 x 排，只比附近的。"""
    out: set[int] = set()
    if rules.crowd <= 0:
        return out
    by_t: dict[float, list[Detection]] = {}
    for d in dets:
        by_t.setdefault(d.t, []).append(d)
    for ds in by_t.values():
        ds.sort(key=lambda d: d.x)
        for i, a in enumerate(ds):
            for b in ds[i + 1:]:
                if (b.x - a.x) * rules.aspect > rules.crowd * max(a.h, b.h):
                    break
                if b.track != a.track and _hstep(a, b, rules.aspect) <= rules.crowd:
                    out |= {id(a), id(b)}
    return out


def cut_pieces(dets: list[Detection], rules: StitchRules) -> list[Piece]:
    """每個 ByteTrack 編號照時間排好；斷太久、跳太遠、或進出人群（最容易換錯人）就切開。"""
    by_track: dict[int, list[Detection]] = {}
    players = [d for d in dets if d.kind == PLAYER and d.track >= 0]
    crowded = _crowded(players, rules)
    for d in players:
        by_track.setdefault(d.track, []).append(d)
    pieces: list[Piece] = []
    for tid in sorted(by_track):
        cur: Piece | None = None
        for d in sorted(by_track[tid], key=lambda d: d.t):
            if cur is not None:
                prev = cur.dets[-1]
                dt = d.t - prev.t
                too_far = _hstep(prev, d, rules.aspect) > rules.margin + rules.max_speed * dt
                if dt > rules.cut_gap_s or too_far or ((id(prev) in crowded) != (id(d) in crowded)):
                    cur.cut_end = True
                    cur = Piece(len(pieces), tid, cut_start=True)
                    pieces.append(cur)
            if cur is None:
                cur = Piece(len(pieces), tid)
                pieces.append(cur)
            cur.dets.append(d)
    if rules.event > 0:
        pieces = _cut_at_events(pieces, rules)
    if rules.split_look > 0:
        pieces = _cut_at_look_change(pieces, rules)
    if rules.team_run > 0:
        labels = team_labels(players, rules)
        pieces = _cut_at_team_flips(pieces, labels, rules)
        for p in pieces:
            p.team = _piece_team(p, labels, rules)
    return pieces


def _shirt(d: Detection):
    """分隊用的上衣「色調」：只看顏色、不看亮暗（陰影、陽光下同一件球衣亮度差很多，會被分成兩隊）。
    有長相用上衣 Lab 的 a、b；沒有就用 RGB 除以總亮度後的紅−綠、綠−藍（乘 100）。"""
    if d.look is not None and len(d.look) >= 3:
        return d.look[1:3]
    if d.color is not None:
        r, g, b = d.color
        s = max(r + g + b, 1)
        return (100 * (r - g) / s, 100 * (g - b) / s)
    return None


SHADE = 0.25   # 分隊時亮度只算四分之一（v3.4）


def _kit(d: Detection):
    """分隊用的上衣：色調，加上打折的亮度。白衣在陰影裡會偏藍，只看色調會被當成藍隊；亮度全算又會被陰影騙，所以只算四分之一。"""
    hue = _shirt(d)
    return (*hue, SHADE * d.look[0]) if hue is not None and d.look is not None and len(d.look) >= 3 else hue


def team_labels(players: list[Detection], rules: StitchRules) -> dict[int, int | None]:
    """每一格是哪一隊（0 / 1）：上衣顏色分兩群（2-means）。
    起點用「每個 ByteTrack 編號的中位數顏色」裡離彼此最遠的兩個，比一格一格穩；
    一格離兩邊差不多（擠在一起、框到兩個人）就記 None，不拿來判斷。"""
    by_track: dict[int, list] = {}
    for d in players:
        c = _kit(d)
        if c is not None:
            by_track.setdefault(d.track, []).append(c)
    pts = [(tuple(median(c[i] for c in cs) for i in range(len(cs[0]))), len(cs))
           for cs in by_track.values() if len(cs) >= 5]
    if len(pts) < 2:
        return {}
    centers = _two_means(pts)
    out: dict[int, int | None] = {}
    for d in players:
        c = _kit(d)
        if c is None:
            continue
        d0, d1 = _color_dist(c, centers[0]) or 0, _color_dist(c, centers[1]) or 0
        out[id(d)] = None if abs(d0 - d1) < rules.team_gap * max(d0, d1, 1e-6) else (0 if d0 < d1 else 1)
    return out


def _two_means(pts: list[tuple[tuple, int]]) -> list[tuple]:
    """把球衣顏色分兩群，回傳兩群的中心（權重 = 那個編號有幾格）。起點試「最長的 10 個編號」兩兩一組，挑總誤差最小的。

    v3.4：誤差用「距離」不用「距離平方」、中心用中位數不用平均。平方會讓一個顏色很特別的人（螢光黃的裁判）
    自己就占掉一群，兩支球隊反而被擠成同一隊（118576 就是這樣）。像算平均分數：一個 0 分會把平均拉很低，中位數不會。"""
    def d(a, b):
        return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5

    def middle(rows):
        rows, half, run = sorted(rows), sum(w for _, w in rows) / 2, 0
        for v, w in rows:
            run += w
            if run >= half:
                return v

    seeds = [p for p, _ in sorted(pts, key=lambda pw: -pw[1])[:10]]
    best, best_err = None, None
    for i, a in enumerate(seeds):
        for b in seeds[i + 1:]:
            if a == b:
                continue
            cs = [a, b]
            for _ in range(10):
                g = [[], []]
                for p, w in pts:
                    g[0 if d(p, cs[0]) <= d(p, cs[1]) else 1].append((p, w))
                if not g[0] or not g[1]:
                    break
                cs = [tuple(middle([(p[k], w) for p, w in grp]) for k in range(len(a))) for grp in g]
            err = sum(w * min(d(p, cs[0]), d(p, cs[1])) for p, w in pts)
            if best_err is None or err < best_err:
                best, best_err = cs, err
    return best or [seeds[0], seeds[-1]]


def _piece_team(p: Piece, labels: dict[int, int | None], rules: StitchRules) -> int | None:
    ls = [labels.get(id(d)) for d in p.dets]
    ls = [x for x in ls if x is not None]
    if len(ls) < 5:
        return None
    ones = sum(ls)
    share = max(ones, len(ls) - ones) / len(ls)
    return (1 if ones * 2 > len(ls) else 0) if share >= rules.team_sure else None


def _cut_at_team_flips(pieces: list[Piece], labels: dict[int, int | None], rules: StitchRules) -> list[Piece]:
    """同一段裡，連續 team_run 格都是 A 隊、後來連續 team_run 格都是 B 隊 → 換人了，從兩邊中間切開。
    中間那幾格（看不清楚、或兩隊混著）就是緩衝區：判斷誰接誰時先不用（overlap_s）。"""
    out: list[Piece] = []
    for p in pieces:
        runs: list[list] = []                       # [隊, 第一格 index, 最後一格 index, 格數]
        for i, d in enumerate(p.dets):
            lab = labels.get(id(d))
            if lab is None:
                continue
            if runs and runs[-1][0] == lab:
                runs[-1][2], runs[-1][3] = i, runs[-1][3] + 1
            else:
                runs.append([lab, i, i, 1])
        sure = [r for r in runs if r[3] >= rules.team_run]
        cuts = []
        for r1, r2 in zip(sure, sure[1:]):
            if r1[0] != r2[0]:
                cuts.append((r1[2] + r2[1] + 1) // 2)
        start = 0
        for k, at in enumerate(cuts + [len(p.dets)]):
            q = Piece(len(out), p.track, p.dets[start:at],
                      cut_start=p.cut_start if start == 0 else True,
                      cut_end=p.cut_end if at == len(p.dets) else True)
            if q.dets:
                out.append(q)
            start = at
    return out


def _cut_at_look_change(pieces: list[Piece], rules: StitchRules, n: int = 12) -> list[Piece]:
    """GTA 的「切」：一段裡某一格前後各 n 格的長相（中位數）差很多，就從差最多的地方切開。只切一次。"""
    out: list[Piece] = []
    for p in pieces:
        looks = [_appearance(d) for d in p.dets]
        best, at = 0.0, None
        if len(looks) >= 2 * n and all(c is not None for c in looks):
            for i in range(n, len(looks) - n + 1, max(1, n // 3)):
                a = [median(c[k] for c in looks[i - n:i]) for k in range(len(looks[0]))]
                b = [median(c[k] for c in looks[i:i + n]) for k in range(len(looks[0]))]
                dist = _color_dist(a, b) or 0.0
                if dist > best:
                    best, at = dist, i
        if at is not None and best > rules.split_look:
            out.append(Piece(len(out), p.track, p.dets[:at], cut_start=p.cut_start, cut_end=True))
            out.append(Piece(len(out), p.track, p.dets[at:], cut_start=True, cut_end=p.cut_end))
        else:
            p.id = len(out)
            out.append(p)
    return out


def _cut_at_events(pieces: list[Piece], rules: StitchRules) -> list[Piece]:
    """別的段在旁邊開始或結束的那一格，把這段切開（只切一輪：用原本的開始／結束點）。"""
    events = sorted([(p.start, p.dets[0], p.id) for p in pieces] + [(p.end, p.dets[-1], p.id) for p in pieces],
                    key=lambda e: e[0])
    times = [e[0] for e in events]
    out: list[Piece] = []
    for p in pieces:
        cut_at: set[float] = set()
        lo, hi = bisect_right(times, p.start), bisect_right(times, p.end)
        if lo < hi:
            at = {d.t: d for d in p.dets}
            for t, d, pid in events[lo:hi]:
                mine = at.get(t)
                if pid != p.id and mine is not None and t < p.end and _hstep(mine, d, rules.aspect) <= rules.event:
                    cut_at.add(t)
        cur = Piece(len(out), p.track, cut_start=p.cut_start)
        out.append(cur)
        for d in p.dets:
            if d.t in cut_at and cur.dets:
                cur.cut_end = True
                cur = Piece(len(out), p.track, cut_start=True)
                out.append(cur)
            cur.dets.append(d)
        cur.cut_end = p.cut_end
    return out


def _velocity(p: Piece, at_end: bool, window: float = 1.0, overlap: float = 0.0) -> tuple[float, float]:
    """這段開頭／結尾 window 秒內的移動速度（畫面比例 / 秒）。
    v3.1.2：用那一秒裡每一格擬合一條直線（最小平方法），一格框抖一下不會把方向帶歪；切開的那頭扣掉緩衝區。"""
    ds = p.clean(at_end, overlap)
    if at_end:
        seg = [d for d in ds if d.t >= ds[-1].t - window]
    else:
        seg = [d for d in ds if d.t <= ds[0].t + window]
    if len(seg) < 2 or seg[-1].t == seg[0].t:
        return 0.0, 0.0
    mt = sum(d.t for d in seg) / len(seg)
    var = sum((d.t - mt) ** 2 for d in seg)
    mx, my = sum(d.x for d in seg) / len(seg), sum(d.y for d in seg) / len(seg)
    return (sum((d.t - mt) * (d.x - mx) for d in seg) / var, sum((d.t - mt) * (d.y - my) for d in seg) / var)


def turn(va: tuple[float, float], vb: tuple[float, float], h: float, rules: StitchRules) -> float:
    """接起來要轉多大的彎：0 = 同方向、1 = 掉頭。有一邊跑太慢（站著）就不算，回傳 0。"""
    sa = hypot(va[0] * rules.aspect, va[1]) / max(h, 1e-6)
    sb = hypot(vb[0] * rules.aspect, vb[1]) / max(h, 1e-6)
    if sa < rules.turn_speed or sb < rules.turn_speed:
        return 0.0
    cos = (va[0] * vb[0] * rules.aspect ** 2 + va[1] * vb[1]) / (sa * sb * h * h)
    return (1 - max(-1.0, min(1.0, cos))) / 2


def mean_emb(embs: list[bytes]) -> tuple[float, ...] | None:
    """幾個 re-ID 指紋（−127～127 的位元組）平均、再縮成長度 1。"""
    if not embs:
        return None
    n = min(len(e) for e in embs)
    total = [0.0] * n
    for e in embs:
        for i in range(n):
            v = e[i]
            total[i] += v - 256 if v > 127 else v          # bytes 是 0–255，換回有正負號的 int8
    norm = sum(v * v for v in total) ** 0.5 or 1.0
    return tuple(v / norm for v in total)


def reid_dist(a, b) -> float | None:
    """兩個指紋多不像：0 = 一模一樣，1 = 沒關係，2 = 完全相反（1 − cos）。"""
    if a is None or b is None:
        return None
    return max(0.0, 1.0 - sum(x * y for x, y in zip(a, b)))


def _color_dist(a, b) -> float | None:
    if a is None or b is None:
        return None
    return sum((p - q) ** 2 for p, q in zip(a, b)) ** 0.5


def link_cost(a: Piece, b: Piece, rules: StitchRules) -> float | None:
    """A 結束後接 B 的成本（越小越像同一人）；不可能是同一人就回傳 None。"""
    gap = b.start - a.end
    if gap <= 0 or gap > rules.max_gap_s:
        return None
    if a.team is not None and b.team is not None and a.team != b.team:   # v3.1.2 分隊鎖：兩隊的人一定不是同一個
        return None
    last, first = a.dets[-1], b.dets[0]
    reach = rules.margin + rules.max_speed * gap
    if _hstep(last, first, rules.aspect) > reach:        # 用最快速度都跑不到
        return None
    ha, hb = a.height(), b.height()
    size = abs(ha - hb) / max(ha, hb)
    if size > rules.max_size:
        return None
    cd = _color_dist(a.edge_color(True, rules.overlap_s), b.edge_color(False, rules.overlap_s))
    if cd is not None and cd > rules.max_color:
        return None
    # 預測位置：從乾淨的最後一格（緩衝區之前）照速度往前推，最多推一秒，再久就不準了
    ca, cb = a.clean(True, rules.overlap_s), b.clean(False, rules.overlap_s)
    src, dst = ca[-1], cb[0]
    va = _velocity(a, True, rules.vel_window, rules.overlap_s)
    k = min(dst.t - src.t, 1.0)
    guess = replace(src, x=src.x + va[0] * k, y=src.y + va[1] * k)
    pos = _hstep(guess, dst, rules.aspect)               # 跟預測的位置差幾個身高
    bend = 0.0
    if rules.w_turn > 0:
        bend = turn(va, _velocity(b, False, rules.vel_window, rules.overlap_s), (ha + hb) / 2, rules)
    rd = None
    if rules.w_reid > 0 or rules.max_reid > 0:
        rd = reid_dist(a.edge_emb(True, rules.overlap_s), b.edge_emb(False, rules.overlap_s))
        if rd is not None and rules.max_reid > 0 and rd > rules.max_reid:   # 長相差太多：一定不是同一人
            return None
    same = rules.same_track if a.track == b.track else 0.0
    return (pos + rules.w_gap * gap + rules.w_color * (cd or 0) / rules.max_color + rules.w_size * size
            + rules.w_turn * bend + rules.w_reid * (rd or 0) - same)

def _find(parent: dict[int, int], i: int) -> int:
    while parent[i] != i:
        parent[i] = parent[parent[i]]
        i = parent[i]
    return i


def stitch(dets: list[Detection], rules: StitchRules = StitchRules()) -> StitchResult:
    if any(d.look is not None for d in dets):            # 新的 .tracks.csv 有長相：顏色門檻換成長相的
        rules = replace(rules, max_color=rules.max_look, w_color=rules.w_look)
    pieces = cut_pieces(dets, rules)
    by_id = {p.id: p for p in pieces}
    cands = []
    starts = sorted(pieces, key=lambda p: p.start)
    start_t = [p.start for p in starts]
    for a in pieces:
        i = bisect_right(start_t, a.end)                 # 只看 A 結束後 max_gap_s 秒內開始的段
        while i < len(starts) and start_t[i] <= a.end + rules.max_gap_s:
            c = link_cost(a, starts[i], rules)
            if c is not None:
                cands.append(Link(a.id, starts[i].id, c))
            i += 1
    cands.sort(key=lambda l: l.cost)

    # 便宜的先接（貪婪）；每段最多一個前一段、一個後一段
    best_a: dict[int, list[float]] = {}
    best_b: dict[int, list[float]] = {}
    for l in cands:                                   # 已照成本排好：每段記最便宜的兩個
        if len(best_a.setdefault(l.a, [])) < 2:
            best_a[l.a].append(l.cost)
        if len(best_b.setdefault(l.b, [])) < 2:
            best_b[l.b].append(l.cost)

    def clear(l: Link) -> bool:
        ra, rb = best_a[l.a], best_b[l.b]
        return all(len(r) < 2 or r[1] - l.cost >= rules.sure for r in (ra, rb))

    nxt: dict[int, Link] = {}
    prv: dict[int, Link] = {}
    for l in cands:
        if l.a in nxt or l.b in prv or (rules.sure > 0 and not clear(l)):
            continue
        nxt[l.a], prv[l.b] = l, l

    # 消去法：兩個接法互換也差不多便宜 → 用整段顏色和身高重新決定
    cost_of = {(l.a, l.b): l.cost for l in cands}
    undecided_pairs: list[tuple[int, int, int, int]] = []
    done: set[int] = set()
    linked = sorted(nxt, key=lambda a: by_id[a].end)
    for i, a1 in enumerate(linked):
        if a1 in done:
            continue
        l1 = nxt[a1]
        for a2 in linked[i + 1:]:
            if by_id[a2].end - by_id[a1].end > rules.max_gap_s:
                break
            if a2 in done:
                continue
            l2 = nxt[a2]
            swap = (cost_of.get((a1, l2.b)), cost_of.get((a2, l1.b)))
            if swap[0] is None or swap[1] is None or swap[0] + swap[1] - (l1.cost + l2.cost) > rules.tie:
                continue
            done |= {a1, a2}
            undecided_pairs.append((a1, a2, l1.b, l2.b))
            break

    # 先照現在的接法串起來，算出每個人整段的樣子，再回頭判斷待定的
    def chains() -> dict[int, list[int]]:
        out: dict[int, list[int]] = {}
        for p in pieces:
            if p.id in prv:
                continue
            seq, cur = [], p.id
            while True:
                seq.append(cur)
                if cur not in nxt:
                    break
                cur = nxt[cur].b
            out[p.id] = seq
        return out

    def chain_before(pid: int) -> list[Detection]:
        seq, cur = [], pid
        while True:
            seq = by_id[cur].dets + seq
            if cur not in prv:
                return seq
            cur = prv[cur].a

    def chain_after(pid: int) -> list[Detection]:
        seq, cur = [], pid
        while True:
            seq = seq + by_id[cur].dets
            if cur not in nxt:
                return seq
            cur = nxt[cur].b

    def looks(ds: list[Detection]) -> tuple:
        cs = [c for c in (_appearance(d) for d in ds) if c is not None]
        col = tuple(median(c[i] for c in cs) for i in range(len(cs[0]))) if cs else None
        embs = [d.emb for d in ds if d.emb][:: max(1, sum(1 for d in ds if d.emb) // 30)][:30] if rules.w_reid > 0 else []
        return col, median(d.h for d in ds), mean_emb(embs)

    def diff(x, y) -> float:
        cd = _color_dist(x[0], y[0])
        rd = reid_dist(x[2], y[2]) or 0.0
        return (cd or 0) / rules.max_color + abs(x[1] - y[1]) / max(x[1], y[1]) + rules.w_reid * rd

    unsure: list[tuple[int, int, int, int]] = []
    for a1, a2, b1, b2 in undecided_pairs:
        A1, A2 = looks(chain_before(a1)), looks(chain_before(a2))
        B1, B2 = looks(chain_after(b1)), looks(chain_after(b2))
        keep, swap = diff(A1, B1) + diff(A2, B2), diff(A1, B2) + diff(A2, B1)
        if swap < keep:
            b1, b2 = b2, b1
        if abs(swap - keep) <= rules.tie:              # 分不出來：兩邊都不接，留給人選
            for a in (a1, a2):
                prv.pop(nxt.pop(a).b, None)
            unsure.append((a1, a2, b1, b2))
        else:
            nxt[a1], nxt[a2] = Link(a1, b1, cost_of[(a1, b1)]), Link(a2, b2, cost_of[(a2, b2)])
            prv[b1], prv[b2] = nxt[a1], nxt[a2]

    groups = chains()
    new_id = {}
    mapping: dict[int, list[int]] = {}
    for n, (head, seq) in enumerate(sorted(groups.items(), key=lambda kv: by_id[kv[0]].start), start=1):
        for pid in seq:
            new_id[pid] = n
        mapping[n] = sorted({by_id[pid].track for pid in seq})
    owner = {id(d): new_id[p.id] for p in pieces for d in p.dets}
    out = [replace(d, track=owner[id(d)]) if id(d) in owner else d for d in dets]

    hints: list[Hint] = []
    asked: set[tuple[int, int]] = set()
    for a1, a2, b1, b2 in unsure:
        t = min(by_id[b1].start, by_id[b2].start)       # 同一次擦身而過用同一個秒數，網站才合得成一題
        for a, b in ((a1, b1), (a2, b2)):
            hints.append(Hint(new_id[a], new_id[b], CROSSING, t, 0.5))
            asked.add((a, b))
    seen_tail: set[int] = set()
    for l in cands:                                     # 便宜的先：每個斷掉的人，最像的下一段問一次
        if l.a in nxt or l.b in prv or l.a in seen_tail or (l.a, l.b) in asked:
            continue
        seen_tail.add(l.a)
        hints.append(Hint(new_id[l.a], new_id[l.b], SAME, by_id[l.b].start, round(1 / (1 + max(0.0, l.cost)), 3)))
    crossing = [h for h in hints if h.kind == CROSSING]
    same = sorted((h for h in hints if h.kind == SAME), key=lambda h: -h.score)
    hints = (crossing + same)[:rules.max_hints]
    return StitchResult(out, mapping, hints, len(pieces), len(groups))


def suggest(dets: list[Detection], rules: StitchRules = StitchRules()) -> StitchResult:
    """v3.2：編號已經由 infra/video/follow.py 接好了，這裡不再接，只列出「可能是同一個人」的題目給球隊管理員。"""
    if any(d.look is not None for d in dets):
        rules = replace(rules, max_color=rules.max_look, w_color=rules.w_look)
    by_track: dict[int, list[Detection]] = {}
    for d in dets:
        if d.kind == PLAYER and d.track >= 0:
            by_track.setdefault(d.track, []).append(d)
    labels = team_labels([d for ds in by_track.values() for d in ds], rules) if rules.team_run > 0 else {}
    pieces = []
    for track, ds in sorted(by_track.items()):
        p = Piece(track, track, sorted(ds, key=lambda d: d.t))
        p.team = _piece_team(p, labels, rules)
        pieces.append(p)
    links = sorted((Link(a.id, b.id, c) for a in pieces for b in pieces
                    if a is not b and (c := link_cost(a, b, rules)) is not None), key=lambda l: l.cost)
    tails, heads, hints = set(), set(), []
    start = {p.id: p.start for p in pieces}
    for l in links:                                     # 最像的先問；一段只問一次「後面是誰」、一次「前面是誰」
        if l.a not in tails and l.b not in heads:
            tails.add(l.a)
            heads.add(l.b)
            hints.append(Hint(l.a, l.b, SAME, start[l.b], round(1 / (1 + max(0.0, l.cost)), 3)))
    return StitchResult(list(dets), {p.id: [p.id] for p in pieces}, hints[:rules.max_hints], len(pieces), len(pieces))
