"""球員追蹤的規則（Core，v3.1）：YOLO＋ByteTrack 每一格的框 → 每個追蹤編號的摘要、分兩隊。純 Python。

比喻：賽後整理出賽名單。追蹤程式只會說「編號 7 在這裡、編號 12 在那裡」，
這裡把每個編號整理成：什麼時候出現、看得到多久、平常在畫面哪裡、球衣顏色、屬於哪一隊；
太短的編號（跟丟又找回來的碎片、場邊的人）不列出來，讓球隊管理員只要對應幾十個編號。
辨識（YOLO、OpenCV）在 infra/video/tracker.py；門檻在 config/settings.toml 的 [tracking]。
"""
from dataclasses import dataclass
from statistics import median

PLAYER, BALL = "player", "ball"
TEAM_A, TEAM_B = "A", "B"


@dataclass(frozen=True)
class TrackingRules:
    sample_fps: float = 5           # 每秒看幾格
    min_track_seconds: float = 20   # 看得到的時間少於這個不列出來
    max_tracks: int = 60            # 最多列幾個編號給球隊管理員對應


@dataclass(frozen=True)
class FollowRules:
    """v3.2 重新編號（infra/video/follow.py）的門檻；數字在 config/settings.toml 的 [follow]。"""
    on: bool = False                # Colab 要不要用（False = 照舊用 ByteTrack 的編號）
    min_conf: float = 0.0           # 信心分數低於這個的框不看（多半不是人、或框歪了，會把編號帶走）
    sure_conf: float = 0.4          # 信心分數這個以上的框先配，剩下的再補
    new_conf: float = 0.6           # 這個以上才算「新出現的人」
    keep_s: float = 2.0             # 看不到幾秒內還記得這個人
    accel: float = 3.0              # 人一秒能改變多少速度（公尺／秒²）：越大越允許急轉彎
    max_speed: float = 11.0         # 最快幾公尺／秒
    box_x: float = 0.06             # 框左右、上下平常會抖多少（幾個身高）
    box_y: float = 0.08
    box_hidden: float = 0.25        # 下半身被擋住時，補回來的腳多不準
    covered: float = 0.2            # 被站在前面的人擋住框的幾成以上：框會滑到前面那個人身上，少相信一點（v3.3）
    covered_x: float = 0.15         # 那時候框左右、上下當作會差多少（幾個身高）
    covered_y: float = 0.25
    mixed: float = 1.0              # 跟別人的框重疊（IoU）超過這個，那一格不學他的長相：框裡有別人的衣服；1.0 = 關掉（v3.4）
    short: float = 0.8              # 框比平常矮到幾成以下才懷疑被擋住
    gate: float = 16.0              # 離預測位置太遠就不可能（標準差的平方）
    w_look: float = 5.0             # 長相的比重
    look_scale: float = 18.0        # 長相平常會差多少（Lab）
    max_gap_s: float = 15.0         # 接片段：最多斷幾秒
    join_look: float = 12.0         # 接片段：長相平常會差多少
    no_link: float = 12.0           # 接片段：成本超過這個就不接
    outside: float = 2.0            # 有場地校正時，場外幾公尺以外的人拿掉


@dataclass(frozen=True)
class Detection:
    """一格畫面裡的一個框。座標是畫面比例 0–1（左上是 0, 0），框的中心點。"""
    t: float                        # 第幾秒
    track: int                      # 追蹤編號（ByteTrack 給的；沒有編號 = -1）
    kind: str                       # player / ball
    x: float
    y: float
    w: float
    h: float
    conf: float
    color: tuple[int, int, int] | None = None   # 上半身的球衣顏色 RGB
    look: tuple[float, ...] | None = None       # v3.1.1 長相：上衣、褲子、腿三塊的顏色（Lab，扣掉草地），比 color 準
    emb: bytes | None = None                    # v3.1.2 re-ID 指紋（infra/video/reid.py）：512 個 −127～127 的數字，每秒一格才有
    num: str = ""                    # v3.4 讀到的球衣號碼和把握（百分比）："18:97 28:2"；太小、看不清楚就空的（infra/video/numbers.py）


@dataclass(frozen=True)
class TrackSummary:
    track: int
    first_s: float
    last_s: float
    seen_s: float                   # 實際看得到幾秒（格數 ÷ 每秒格數）
    x: float                        # 平常在畫面的位置（中位數）
    y: float
    color: tuple[int, int, int] | None
    team: str | None = None         # A / B；顏色分不出來就是 None
    role: str = "player"            # v3.1.2：player 球員 / keeper 可能是守門員 / other 裁判、場邊的人（domain/roles.py）


def _median_color(colors: list[tuple[int, int, int]]) -> tuple[int, int, int] | None:
    if not colors:
        return None
    return tuple(int(median(c[i] for c in colors)) for i in range(3))   # type: ignore[return-value]


def _dist2(a: tuple[float, ...], b: tuple[float, ...]) -> float:
    return sum((p - q) ** 2 for p, q in zip(a, b))


def split_teams(colors: list[tuple[int, int, int] | None], rounds: int = 10) -> list[str | None]:
    """球衣顏色分兩群（2-means）。人多的那群叫 A。

    起點固定（離彼此最遠的兩個顏色），所以每次結果一樣；裁判、門將會被分到比較像的那隊，
    交給球隊管理員對應時改。
    """
    pts = [c for c in colors if c is not None]
    if len(pts) < 2:
        return [None] * len(colors)
    a, b = max(((p, q) for i, p in enumerate(pts) for q in pts[i + 1:]), key=lambda pq: _dist2(*pq))
    if a == b:
        return [None if c is None else TEAM_A for c in colors]
    centers = [tuple(map(float, a)), tuple(map(float, b))]
    for _ in range(rounds):
        groups: list[list[tuple[int, int, int]]] = [[], []]
        for p in pts:
            groups[0 if _dist2(p, centers[0]) <= _dist2(p, centers[1]) else 1].append(p)
        if not groups[0] or not groups[1]:
            break
        centers = [tuple(sum(p[i] for p in g) / len(g) for i in range(3)) for g in groups]
    big = 0 if sum(_dist2(p, centers[0]) <= _dist2(p, centers[1]) for p in pts) * 2 >= len(pts) else 1
    out: list[str | None] = []
    for c in colors:
        if c is None:
            out.append(None)
        else:
            near = 0 if _dist2(c, centers[0]) <= _dist2(c, centers[1]) else 1
            out.append(TEAM_A if near == big else TEAM_B)
    return out


def summarize(detections: list[Detection], rules: TrackingRules) -> list[TrackSummary]:
    """每個追蹤編號整理成一行；太短的不列；看得最久的排前面；分兩隊。"""
    by_track: dict[int, list[Detection]] = {}
    for d in detections:
        if d.kind == PLAYER and d.track >= 0:
            by_track.setdefault(d.track, []).append(d)
    # 兩格之間隔幾秒，看實際的時間：設定寫每秒 10 格，25 格的影片其實是每秒 12.5 格，照設定算會多算四分之一
    times = sorted({d.t for ds in by_track.values() for d in ds})
    step = median(b - a for a, b in zip(times, times[1:])) if len(times) > 1 else 1 / rules.sample_fps
    rows = []
    for track, ds in by_track.items():
        seen = len(ds) * step
        if seen < rules.min_track_seconds:
            continue
        rows.append(TrackSummary(
            track=track, first_s=round(min(d.t for d in ds), 1), last_s=round(max(d.t for d in ds), 1),
            seen_s=round(seen, 1), x=round(median(d.x for d in ds), 3), y=round(median(d.y for d in ds), 3),
            color=_median_color([d.color for d in ds if d.color is not None])))
    rows.sort(key=lambda r: (-r.seen_s, r.track))
    rows = rows[:rules.max_tracks]
    teams = split_teams([r.color for r in rows])
    return [TrackSummary(**{**r.__dict__, "team": team}) for r, team in zip(rows, teams)]


def screen_area(x: float, y: float) -> str:
    """畫面位置的白話（給球隊管理員對照影片找人）：左上、中間、右下…"""
    col = "左" if x < 1 / 3 else "右" if x > 2 / 3 else "中"
    row = "上" if y < 1 / 3 else "下" if y > 2 / 3 else ""
    if col == "中" and not row:
        return "中間"
    return col + (row or "邊") if col != "中" else ("中" + row)
