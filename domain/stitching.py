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


@dataclass
class Piece:
    """一段連續的追蹤（同一個人一定沒錯的那一小段）。"""
    id: int
    track: int                                       # 原本 ByteTrack 的編號
    dets: list[Detection] = field(default_factory=list)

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

    def edge_color(self, at_end: bool):
        key = "_ce" if at_end else "_cs"
        if key not in self.__dict__:
            self.__dict__[key] = self.color(self.dets[-20:] if at_end else self.dets[:20])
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
                    cur = None
            if cur is None:
                cur = Piece(len(pieces), tid)
                pieces.append(cur)
            cur.dets.append(d)
    if rules.event > 0:
        pieces = _cut_at_events(pieces, rules)
    return _cut_at_look_change(pieces, rules) if rules.split_look > 0 else pieces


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
            first, second = Piece(len(out), p.track, p.dets[:at]), None
            out.append(first)
            second = Piece(len(out), p.track, p.dets[at:])
            out.append(second)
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
        cur = Piece(len(out), p.track)
        out.append(cur)
        for d in p.dets:
            if d.t in cut_at and cur.dets:
                cur = Piece(len(out), p.track)
                out.append(cur)
            cur.dets.append(d)
    return out


def _velocity(p: Piece, at_end: bool, window: float = 1.0) -> tuple[float, float]:
    """這段開頭／結尾一秒內的移動速度（畫面比例 / 秒）。"""
    if at_end:
        seg = [d for d in p.dets if d.t >= p.end - window]
    else:
        seg = [d for d in p.dets if d.t <= p.start + window]
    if len(seg) < 2 or seg[-1].t == seg[0].t:
        return 0.0, 0.0
    dt = seg[-1].t - seg[0].t
    return (seg[-1].x - seg[0].x) / dt, (seg[-1].y - seg[0].y) / dt


def _color_dist(a, b) -> float | None:
    if a is None or b is None:
        return None
    return sum((p - q) ** 2 for p, q in zip(a, b)) ** 0.5


def link_cost(a: Piece, b: Piece, rules: StitchRules) -> float | None:
    """A 結束後接 B 的成本（越小越像同一人）；不可能是同一人就回傳 None。"""
    gap = b.start - a.end
    if gap <= 0 or gap > rules.max_gap_s:
        return None
    last, first = a.dets[-1], b.dets[0]
    vx, vy = _velocity(a, at_end=True)
    k = min(gap, 1.0)                                    # 速度只往前推一秒，再久就不準了
    guess = replace(last, x=last.x + vx * k, y=last.y + vy * k)
    reach = rules.margin + rules.max_speed * gap
    if _hstep(last, first, rules.aspect) > reach:        # 用最快速度都跑不到
        return None
    ha, hb = a.height(), b.height()
    size = abs(ha - hb) / max(ha, hb)
    if size > rules.max_size:
        return None
    cd = _color_dist(a.edge_color(True), b.edge_color(False))
    if cd is not None and cd > rules.max_color:
        return None
    pos = _hstep(guess, first, rules.aspect)             # 跟預測的位置差幾個身高
    same = rules.same_track if a.track == b.track else 0.0
    return pos + rules.w_gap * gap + rules.w_color * (cd or 0) / rules.max_color + rules.w_size * size - same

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
        return col, median(d.h for d in ds)

    def diff(x, y) -> float:
        cd = _color_dist(x[0], y[0])
        return (cd or 0) / rules.max_color + abs(x[1] - y[1]) / max(x[1], y[1])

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
