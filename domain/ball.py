"""比賽用的那顆球在哪裡（Core，v3.3）。純 Python。

難在哪：全景畫面裡球只有 8–12 個像素。YOLO 只有大約兩成的時間認得出來，場邊放著不動的備用球反而每一格都認得。
做法像「看煙火找軌跡」：單看一格，一個小白點可能是球、襪子、草地反光；連續看好幾格，只有球會又快又順地飛。

1. 小白點（infra/video/ball.py 找的「比背景亮的小東西」）＋ YOLO 認的球，大小要像球（人的身高的 1/8 左右）。
2. 一直出現在同一個地方的不要（備用球、草地反光、旗子）。
3. 照「速度差不多」把前後格的點接成一段一段（run）。
4. 每一段打分數：YOLO 認過幾次、是不是比人跑得快、是不是在人的框裡面跟著人動。
5. 從頭到尾都沒動過的一段，前後要接著「會動的球」才算（要發的自由球、停下來的球）；不然就是草地上的亮點。
6. 一次只有一顆球：挑出時間不重疊、前後接得上、總分最高的那一串。
7. v3.4 兩頭追（Evan 的點子）：球不見的那幾秒，從不見的地方往後、從再出現的地方往回，一格一格只看上一格附近，
   前面太短、太零星而沒被挑到的點就用得上；追不到就停，照舊說看不到。
8. 還是空白的（都是 Evan 的點子）：有人帶球就看他的腳邊和兩頭之間那條路；路上沒有人就當作球還在滾，照草地摩擦越滾越慢，
   只看它該滾到的地方；在某個人腳下不見的，就找有沒有一串點從他腳邊直直滾出去（= 他傳球了）。這一步連模型沒把握的點也看。

長度的單位都用「那個位置的人有多高」，遠近不同的球才能用同一套門檻。門檻在 config/settings.toml 的 [ball]。
"""
from bisect import bisect_left, bisect_right
from collections import defaultdict
from dataclasses import dataclass, replace
from math import exp, hypot

from domain.tracking import BALL, PLAYER, Detection


@dataclass(frozen=True)
class Spot:
    """一格裡的一個小白點。x、y、w、h 是畫面比例（中心點）；conf = 模型的信心，0 = 模型沒認出來，只是亮。
    w、h = 0：模型只說在哪裡、沒說多大（infra/video/ball_net.py），就當作那個位置的球該有的大小。"""
    t: float
    x: float
    y: float
    w: float
    h: float
    conf: float = 0.0


@dataclass(frozen=True)
class BallRules:
    size: float = 0.125          # 球的直徑 ÷ 人的身高（0.22 公尺 ÷ 1.75 公尺）
    smallest: float = 0.45       # 比應該有的直徑小到這個倍數以下 → 不是球
    longest: float = 3.2         # 飛很快會拖成長條，但不會超過這個倍數
    repeat_s: float = 5.0        # 前後這麼多秒
    repeats: int = 6             # 同一個地方出現超過幾次 → 不會動的東西
    fastest: float = 20.0        # 一秒最多幾個人高（約 35 公尺／秒）
    runner: float = 5.5          # 人一秒最多跑幾個人高（約 9.5 公尺／秒）；比這快就不是人的一部分
    miss_s: float = 0.25         # 同一段中間最多幾秒沒看到
    min_spots: int = 4
    min_score: float = 3.0       # 一段球要這麼多分才算（接在上一段後面的不用）
    join_s: float = 1.2          # 跟上一段隔幾秒以內算「接著」
    still: float = 0.5           # 整段都在幾個人高的範圍裡 = 沒動過
    chase: float = 0.0           # 第 7 步只用信心這麼高的點（0 = 沒有第 7 步）
    sure: float = 0.0            # 自己訓練的模型：信心低於這個的點只在第 8 步用
    lane: float = 0.0            # 第 8 步只用信心這麼高的點（0 = 沒有第 8 步）
    roll: float = 0.0            # 滾的球每秒慢多少（自然對數，0.36 = 一秒後剩七成速度）；0 = 不照滾的路線找
    kick: int = 0                # 從腳邊滾出去的一串至少幾個點才算傳球；0 = 不找
    routes: int = 8              # 第 7 步同時試幾條路


@dataclass
class Run:
    spots: list[Spot]
    score: float = 0.0


def _heights(people: list[Detection]) -> tuple[float, float]:
    """人的身高（畫面比例）跟腳的位置大約是一條直線：近的高、遠的矮。最小平方法。"""
    ps = [(d.y + d.h / 2, d.h) for d in people if d.conf >= 0.4]
    if len(ps) < 20:
        return 0.0, 0.1
    n, mx, my = len(ps), sum(a for a, _ in ps) / len(ps), sum(b for _, b in ps) / len(ps)
    var = sum((a - mx) ** 2 for a, _ in ps) / n
    slope = sum((a - mx) * (b - my) for a, b in ps) / n / var if var > 1e-9 else 0.0
    return slope, my - slope * mx


def _around(there: dict[float, list[Detection]], times: list[float], t: float, within: float = 0.1) -> list[Detection]:
    """這一刻的人。人隔一格才找一次：沒找的那幾格，用前一格加後一格的（0.1 秒內），人在中間走也罩得到。"""
    if t in there:
        return there[t]
    i = bisect_left(times, t)
    return [p for n in times[max(0, i - 1):i + 1] if abs(n - t) <= within for p in there[n]]


def find_ball(spots: list[Spot], people: list[Detection], aspect: float, rules: BallRules = BallRules()) -> list[Detection]:
    """回傳比賽用球看得到的每一格（kind = ball；track = 第幾段，同一段中間沒有斷）。aspect = 畫面寬 ÷ 高。"""
    slope, base = _heights(people)

    def tall(y: float) -> float:
        return max(0.02, slope * y + base)

    faint: dict[float, list[Spot]] = defaultdict(list)
    for s in spots:
        if rules.lane <= s.conf < rules.sure and not s.w:
            faint[s.t].append(replace(s, w=tall(s.y) * rules.size / aspect, h=tall(s.y) * rules.size))
    by_t: dict[float, list[Spot]] = defaultdict(list)
    for s in spots:
        if not s.w and s.conf < rules.sure:
            continue
        d, w = tall(s.y) * rules.size, s.w * aspect
        if not s.w:
            s, w = replace(s, w=d / aspect, h=d), d
        if min(w, s.h) >= rules.smallest * d and max(w, s.h) <= rules.longest * d:
            by_t[s.t].append(s)
    there: dict[float, list[Detection]] = defaultdict(list)
    for p in people:
        if p.kind == PLAYER and p.conf >= 0.25:
            there[p.t].append(p)
    times = sorted({*by_t, *faint} if rules.lane else by_t)
    if len(times) < 3:
        return []
    seen_at = sorted(there)
    boxes = {t: _around(there, seen_at, t) for t in times}

    def on_someone(s: Spot) -> bool:       # 襪子、手套、衣服上的反光：在人的框裡面，YOLO 又沒說是球
        return s.conf == 0 and any(abs(s.x - p.x) < p.w / 2 and abs(s.y - p.y) < p.h / 2 for p in boxes.get(s.t, ()))

    frames = [[s for s in _merge(by_t[t], aspect, tall, rules) if not on_someone(s)] for t in times]
    frames = _drop_still(frames, times, aspect, tall, rules)
    runs = _link(frames, times, aspect, tall, rules)
    for r in runs:
        r.score = _score(r, boxes, aspect, tall, rules)
    best = _chain(_moved([r for r in runs if r.score > 0], aspect, tall, rules), aspect, tall, rules)
    if rules.chase:
        def on_head(s: Spot) -> bool:      # 框的最上面一截是頭；頭球那一下會少看到，換來不把頭當成球
            return any(abs(s.x - p.x) < p.w / 2 and -0.05 < (s.y - p.y) / p.h + 0.5 < 0.1 for p in boxes.get(s.t, ()))
        _chase(best, [[s for s in f if s.conf >= rules.chase and not on_head(s)] for f in frames], times, aspect, tall, rules)
        if rules.lane:
            weak = [[s for s in [*f, *faint[t]] if not on_head(s)] for t, f in zip(times, frames)]
            _chase(best, _lanes(best, weak, times, boxes, aspect, tall, rules), times, aspect, tall, replace(rules, miss_s=0.5), meet_only=True)
        if rules.lane and rules.roll:
            by = dict(zip(times, weak))
            free = [[s for s in by[t] if not any(_feet(d, s, aspect) for d in boxes.get(t, ()))] for t in times]
            _chase(best, free, times, aspect, tall, rules, walk=lambda known, gap: _roll(known, gap, boxes, aspect, tall, rules))
            if rules.kick:
                lit = dict(zip(times, free))
                times = sorted({*times, *there})                   # 踢的那一刻可能一個亮點都沒有，所以人在的每一格都要看
                for a, b in zip(best, best[1:]):
                    a.spots += _kicked(a.spots[-1], b.spots[0].t, [lit.get(t, []) for t in times], times, {**there, **boxes}, aspect, tall, rules)
    return [Detection(s.t, i + 1, BALL, round(s.x, 5), round(s.y, 5), round(s.w, 5), round(s.h, 5), round(s.conf, 3))
            for i, r in enumerate(best) for s in r.spots]


def _merge(spots: list[Spot], aspect: float, tall, rules: BallRules) -> list[Spot]:
    """YOLO 認的球和小白點是同一個東西時合成一個（位置用小白點的，比較準）。"""
    seen, white = [s for s in spots if s.conf > 0], [s for s in spots if s.conf == 0]
    for y in sorted(seen, key=lambda s: -s.conf):
        near = min(white, key=lambda s: hypot((s.x - y.x) * aspect, s.y - y.y), default=None)
        if near is not None and hypot((near.x - y.x) * aspect, near.y - y.y) <= rules.size * tall(y.y):
            white.remove(near)
            white.append(Spot(near.t, near.x, near.y, near.w, near.h, max(y.conf, near.conf)))
        else:
            white.append(y)
    return white


def _drop_still(frames: list[list[Spot]], times: list[float], aspect: float, tall, rules: BallRules) -> list[list[Spot]]:
    """一直出現在同一個地方的點不要。格子大小約半顆球；剛剛經過的（0.6 秒內）不算，球也會慢慢滾。"""
    cell = 0.006
    white: dict[tuple[int, int], list[float]] = defaultdict(list)
    balls: dict[tuple[int, int], list[float]] = defaultdict(list)
    for t, spots in zip(times, frames):
        for s in spots:
            (balls if s.conf > 0 else white)[int(s.x * aspect / cell), int(s.y / cell)].append(t)

    def often(seen: dict, s: Spot) -> int:
        a, b, n = int(s.x * aspect / cell), int(s.y / cell), 0
        for i in (a - 1, a, a + 1):
            for j in (b - 1, b, b + 1):
                ts = seen.get((i, j))
                if ts:
                    n += bisect_left(ts, s.t - 0.6) - bisect_left(ts, s.t - rules.repeat_s)
                    n += bisect_left(ts, s.t + rules.repeat_s) - bisect_left(ts, s.t + 0.6)
        return n

    # YOLO 說是球的，要一直都在才當成備用球；只是小白點的，重複幾次就不要
    return [[s for s in spots if often(balls, s) <= 4 * rules.repeats and (s.conf > 0 or often(white, s) <= rules.repeats)]
            for spots in frames]


def _link(frames: list[list[Spot]], times: list[float], aspect: float, tall, rules: BallRules) -> list[Run]:
    """從每個點開始，照「下一格應該在哪」往後接；接得越長、越直越好。"""
    used: set[tuple[int, int]] = set()
    runs: list[Run] = []
    for i in range(len(frames) - 1):
        for j, a in enumerate(frames[i]):
            if (i, j) in used:
                continue
            best: tuple[float, list[tuple[int, int]]] | None = None
            unit = tall(a.y)
            for k, b in enumerate(frames[i + 1]):
                if (i + 1, k) in used:
                    continue
                dt = times[i + 1] - times[i]
                if hypot((b.x - a.x) * aspect, b.y - a.y) > rules.fastest * unit * dt:
                    continue
                path, off = _follow(frames, times, (i, j), (i + 1, k), aspect, tall, rules, used)
                value = len(path) - off
                if len(path) >= rules.min_spots and (best is None or value > best[0]):
                    best = (value, path)
            if best:
                used.update(best[1])
                runs.append(Run([frames[p][q] for p, q in best[1]]))
    return runs


def _follow(frames, times, first, second, aspect, tall, rules, used):
    a, b = frames[first[0]][first[1]], frames[second[0]][second[1]]
    dt = times[second[0]] - times[first[0]]
    vx, vy = (b.x - a.x) * aspect / dt, (b.y - a.y) / dt
    path, off, cur, i = [first, second], 0.0, b, second[0]
    while i + 1 < len(frames):
        i += 1
        gap = times[i] - cur.t
        if gap > rules.miss_s:
            break
        px, py, unit = cur.x * aspect + vx * gap, cur.y + vy * gap, tall(cur.y)
        room = 0.06 * unit + 0.22 * gap * hypot(vx, vy)
        near, far = None, room
        for q, s in enumerate(frames[i]):
            r = hypot(s.x * aspect - px, s.y - py)
            if r < far and (i, q) not in used:
                near, far = q, r
        if near is None:
            continue
        s = frames[i][near]
        vx, vy = 0.5 * vx + 0.5 * (s.x - cur.x) * aspect / gap, 0.5 * vy + 0.5 * (s.y - cur.y) / gap
        off += 0.5 * far / room
        path.append((i, near))
        cur = s
    return path, off


def _score(run: Run, boxes: dict[float, list[Detection]], aspect: float, tall, rules: BallRules) -> float:
    """這一段有多像球。慢慢動、YOLO 也沒認過的 = 襪子、手套，不要。"""
    ss = run.spots
    seconds = ss[-1].t - ss[0].t
    unit = tall(sum(s.y for s in ss) / len(ss))
    speed = hypot((ss[-1].x - ss[0].x) * aspect, ss[-1].y - ss[0].y) / unit / max(seconds, 1e-6)
    inside = sum(any(abs(s.x - p.x) < p.w / 2 and abs(s.y - p.y) < p.h / 2 for p in boxes.get(s.t, ())) for s in ss) / len(ss)
    seen = sum(min(1.0, 2 * s.conf) for s in ss)
    fast = min(2.0, speed / rules.runner)
    free = len(ss) * (1 - inside)
    return 2.5 * seen * (1 - 0.7 * inside) + (0.5 * free * (fast - 1) if fast > 1 else 0.0)


def _joined(a: Spot, b: Spot, aspect: float, tall, rules: BallRules) -> bool:
    """b 是不是剛好接在 a 後面（時間、位置都接得上）。"""
    gap = b.t - a.t
    far = hypot((b.x - a.x) * aspect, b.y - a.y) / tall((a.y + b.y) / 2)
    return 0 < gap <= rules.join_s and far <= 0.5 + rules.runner * gap


def _moved(runs: list[Run], aspect: float, tall, rules: BallRules) -> list[Run]:
    """沒動過的那幾段，要直接或一段接一段連到會動的球才留下來。模型偶爾會把草地上的亮點每隔幾秒認成球，那種點永遠不會動。"""
    def moves(r: Run) -> bool:
        a, unit = r.spots[0], tall(r.spots[0].y)
        return any(hypot((s.x - a.x) * aspect, s.y - a.y) > rules.still * unit for s in r.spots)

    keep = [moves(r) for r in runs]
    todo = [r for r, k in zip(runs, keep) if k]
    while todo:
        m = todo.pop()
        for i, r in enumerate(runs):
            if not keep[i] and (_joined(m.spots[-1], r.spots[0], aspect, tall, rules) or _joined(r.spots[-1], m.spots[0], aspect, tall, rules)):
                keep[i] = True
                todo.append(r)
    return [r for r, k in zip(runs, keep) if k]


def _chain(runs: list[Run], aspect: float, tall, rules: BallRules) -> list[Run]:
    """挑一串：時間不重疊。每多一段要付 min_score 分；剛好接在上一段後面的（時間、位置都接得上）不用付，
    所以沒把握的短片段只有在「夾在兩段球中間」時才會被留下來。中間的距離球飛不到，要扣很多分。"""
    runs = sorted(runs, key=lambda r: r.spots[-1].t)
    total: list[float] = []
    back: list[int] = []
    for i, r in enumerate(runs):
        best, prev, b = r.score - rules.min_score, -1, r.spots[0]
        for j in range(i - 1, -1, -1):
            a = runs[j].spots[-1]
            gap = b.t - a.t
            if gap <= 0:
                continue
            far = hypot((b.x - a.x) * aspect, b.y - a.y) / tall((a.y + b.y) / 2)
            if far > rules.fastest * gap + 1:
                cost = rules.min_score + 8.0
            elif _joined(a, b, aspect, tall, rules):
                cost = 0.0
            else:
                cost = rules.min_score
            if total[j] + r.score - cost > best:
                best, prev = total[j] + r.score - cost, j
        total.append(best)
        back.append(prev)
    out: list[Run] = []
    i = max(range(len(runs)), key=total.__getitem__) if runs else -1
    if i >= 0 and total[i] <= 0:
        return []
    while i >= 0:
        out.append(runs[i])
        i = back[i]
    return out[::-1]


def _chase(runs: list[Run], frames: list[list[Spot]], times: list[float], aspect: float, tall, rules: BallRules, meet_only: bool = False, walk=None) -> None:
    """第 7 步：每兩段球中間，從前面往後追、從後面往回追，在兩邊說一樣的地方接起來；一直對不上就各留還沒碰到對方的那一截。"""
    walk = walk or (lambda known, gap: _creep(known, gap, aspect, tall, rules))
    for a, b in zip(runs, runs[1:]):
        lo, hi = bisect_right(times, a.spots[-1].t), bisect_left(times, b.spots[0].t)
        gap = [(times[i], frames[i]) for i in range(lo, hi)]
        ahead = walk(a.spots[-4:], gap)
        back = walk(b.spots[3::-1], gap[::-1])
        meet = next((t for t, s in ahead.items() if t in back and hypot((s.x - back[t].x) * aspect, s.y - back[t].y) <= 0.25 * tall(s.y)), None)
        if meet is None and meet_only:
            continue
        until, since = (meet, meet) if meet is not None else (min(back, default=b.spots[0].t) - 1e-6, max(ahead, default=a.spots[-1].t))
        a.spots += [s for t, s in ahead.items() if t <= until]
        b.spots[:0] = [back[t] for t in reversed(back) if t > since]


def _creep(known: list[Spot], gap: list[tuple[float, list[Spot]]], aspect: float, tall, rules: BallRules) -> dict[float, Spot]:
    """照剛剛的速度猜球下一格在哪，只看那附近；不只一個點像球就每條路都先走走看，最後挑走得最順的（Evan 的點子）。
    超過 miss_s 找不到就停。gap 倒過來給就是往回追。"""
    routes, best = [(0.0, known, 0)], (0.0, known, 0)            # 分數、走過的點、有幾個是新找到的
    for t, spots in gap:
        ways = {}
        for value, trail, n in routes:
            p, q = trail[-4:][0], trail[-1]
            wait = abs(t - q.t)
            if wait > rules.miss_s:
                continue
            ways[q] = max(ways.get(q, (float("-inf"),)), (value, trail, n), key=lambda w: w[0])      # 這一格沒看到
            k = (t - q.t) / (q.t - p.t) if p.t != q.t and abs(q.t - p.t) < 0.6 else 0.0
            x, y, room = q.x + (q.x - p.x) * k, q.y + (q.y - p.y) * k, (0.2 + 1.9 * wait) * tall(q.y)
            for s in spots:
                off = hypot((s.x - x) * aspect, s.y - y) / room
                if off <= 1:                                     # 離猜的地方越近、越有把握越好；中間漏掉的要扣分
                    new = (value + 0.3 + s.conf - off - wait, [*trail, s], n + 1)
                    ways[s] = max(ways.get(s, (float("-inf"),)), new, key=lambda w: w[0])
        routes = sorted(ways.values(), key=lambda w: -w[0])[:rules.routes]
        if not routes:
            break
        best = max(best, routes[0], key=lambda w: w[0])
    return {s.t: s for s in best[1][len(best[1]) - best[2]:]}


def _feet(p: Detection, s: Spot, aspect: float) -> bool:
    """這個點在不在這個人的腳邊。"""
    return abs(s.x - p.x) * aspect < 0.5 * p.w * aspect + 0.25 * p.h and -0.35 * p.h < s.y - (p.y + p.h / 2) < 0.15 * p.h


def _roll(known: list[Spot], gap: list[tuple[float, list[Spot]]], boxes: dict[float, list[Detection]], aspect: float, tall, rules: BallRules) -> dict[float, Spot]:
    """球自己在滾、路上沒有人：照摩擦算它該滾到哪，只看那附近，最多 3 秒。快停下來就不再猜：沒在動的多半是地上的字、備用球、草地亮點。有人到了那裡就停（可能被他踢走）；至少對到 3 個點才算。
    gap 倒過來給就是往回推，越早越快。"""
    trail, new = list(known), {}
    for t, spots in gap:
        p, q = trail[-4:][0], trail[-1]
        wait = t - q.t
        if abs(t - known[-1].t) > 3 or p.t == q.t or hypot((q.x - p.x) * aspect, q.y - p.y) < 1.5 * tall(q.y) * abs(q.t - p.t):
            break
        k = (1 - exp(-rules.roll * wait)) / rules.roll / (q.t - p.t)
        here = Spot(t, q.x + (q.x - p.x) * k, q.y + (q.y - p.y) * k, q.w, q.h)
        if any(_feet(d, here, aspect) for d in boxes.get(t, ())):
            break
        off, s = min(((hypot((s.x - here.x) * aspect, s.y - here.y), s) for s in spots), key=lambda w: w[0], default=(9.0, here))
        if off < (0.2 + 0.5 * abs(wait)) * tall(here.y):
            trail.append(s)
            new[t] = s
    return new if len(new) >= 3 else {}


def _kicked(last: Spot, until: float, free: list[list[Spot]], times: list[float], boxes: dict[float, list[Detection]], aspect: float, tall, rules: BallRules) -> list[Spot]:
    """球在某個人腳下不見（夾在兩腿中間看不到）：4 秒內，有沒有一串點從他腳邊直直滾出去、越滾越慢。有就是他傳球了，挑點最多的那一串。"""
    who = {d.track for d in boxes.get(last.t, ()) if _feet(d, last, aspect)}
    lo, hi = bisect_right(times, last.t), bisect_left(times, min(until, last.t + 4))
    best: list[Spot] = []
    for i in range(lo, hi) if who else ():
        for d in boxes.get(times[i], ()):
            if d.track not in who:
                continue
            foot = Spot(times[i], d.x, d.y + 0.45 * d.h, 0.0, 0.0)
            for j in range(i + 1, hi):
                wait = times[j] - times[i]
                if wait > 0.5:
                    break
                for s in free[j]:
                    if not 3 < hypot((s.x - foot.x) * aspect, s.y - foot.y) / tall(s.y) / wait < rules.fastest:      # 比 5 公尺／秒慢的不像傳球
                        continue
                    found = [s, *_roll([foot, s], [(times[k], free[k]) for k in range(j + 1, hi)], boxes, aspect, tall, rules).values()]
                    if len(found) > len(best) and len(found) >= max(rules.kick, 0.6 * (bisect_right(times, found[-1].t) - j)):      # 一路上大多看得到
                        best = found
    return best


def _lanes(runs: list[Run], weak: list[list[Spot]], times: list[float], boxes: dict[float, list[Detection]], aspect: float, tall, rules: BallRules) -> list[list[Spot]]:
    """第 8 步看哪裡（Evan 的點子）：球不見前、再出現時旁邊那個人的腳邊（他跑到哪就看到哪），加上從不見的地方到再出現的地方那條路的附近。"""
    out: list[list[Spot]] = [[] for _ in times]
    for a, b in zip(runs, runs[1:]):
        p, q = a.spots[-1], b.spots[0]
        if q.t - p.t > 4:
            continue
        who = {d.track for s in (p, q) for d in boxes.get(s.t, ()) if _feet(d, s, aspect)}
        dx, dy = (q.x - p.x) * aspect, q.y - p.y
        far = dx * dx + dy * dy
        for i in range(bisect_right(times, p.t), bisect_left(times, q.t)):
            carriers = [d for d in boxes.get(times[i], ()) if d.track in who]
            for s in weak[i]:
                ux, uy = (s.x - p.x) * aspect, s.y - p.y
                k = max(0.0, min(1.0, (ux * dx + uy * dy) / far)) if far else 0.0
                if hypot(ux - k * dx, uy - k * dy) < 0.4 * tall(s.y) or any(_feet(d, s, aspect) for d in carriers):
                    out[i].append(s)
    return out
