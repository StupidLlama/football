"""追蹤設定的標準成績單（Inner shell，v3.1.1）：同時看「準不準」和「快不快」。純 Python。

為什麼不只看「每 10 分鐘切換幾次」：
- 切換次數跟每秒看幾格有關（看越多格，同一個錯誤被數越多次），不同設定沒辦法公平比。
- 研究報告（/mnt/project-files/tracking-research/reports/）建議：用 HOTA 排名次（國際上追蹤比賽的主要分數），
  再加兩道門檻（偵測率、速度），最後換算成球隊管理員真正在意的「一場比賽要手動修幾次」。

比喻：選先發不能只看進球數。先過體能測驗（門檻），再比綜合評分（HOTA），平手看失誤（要修幾次），再看速度。

成績單的欄位：
- recall 偵測率：答案裡的人有幾 % 被我們框到（IoU ≥ 0.5）。門檻 ≥ 0.90。
- precision 準確率：我們的框有幾 % 是真的人（框到觀眾、框到兩次都算錯）。
- det_a、ass_a、hota：HOTA 在 IoU 0.5 的簡化版。DetA = 找人找得好不好；AssA = 同一個人前後是不是同一個編號；
  HOTA = √(DetA × AssA)。官方 HOTA 會在 19 個 IoU 門檻取平均，數字通常比這個低一點；要投稿或對照論文用 TrackEval。
- idf1：整段影片「編號對到人」的比例（每個我們的編號只能對一個真人，用最好的對法）。
- fixes_per_match 每場要修幾次：合併（一個人被拆成好幾個編號，每多一段要點一次「這是同一個人」）
  ＋ 拆開（一個編號前後跑到不同人身上，每多一個人要點一次）。不到 1 秒的碎片網站本來就不列，不算。換算成 90 分鐘。
- realtime 速度倍率：跑的秒數 ÷ 影片秒數。1.0 = 跟影片一樣長；門檻 ≤ 1.5（90 分鐘的比賽 2 小時 15 分鐘內跑完）。

有跳格（每秒只看 10 格）時：先把我們的框在中間的格補上（線性內插），再跟每一格的答案比，
這樣「每秒看幾格」不同的設定也能公平比較（interpolate）。
"""
from dataclasses import dataclass
from math import sqrt

from stats.tracking_eval import Frame, match_frame

MATCH_MINUTES = 90


@dataclass(frozen=True)
class Standard:
    """及格標準（數字放 config/settings.toml 的 [benchmark]）。"""
    min_recall: float = 0.9
    max_realtime: float = 1.5
    max_fixes_per_match: float = 30
    min_piece_seconds: float = 1.0      # 比這短的碎片不算要修
    hota_tie: float = 0.005             # HOTA 差不到 0.5 分算平手，改比要修幾次


@dataclass(frozen=True)
class Benchmark:
    name: str
    minutes: float                      # 比了幾分鐘的影片
    recall: float
    precision: float
    det_a: float
    ass_a: float
    hota: float
    idf1: float
    merges: int                         # 一個人被拆成幾段（多出來的段數）
    splits: int                         # 一個編號跑到幾個人身上（多出來的人數）
    realtime: float | None              # 跑的秒數 ÷ 影片秒數；沒量就是 None

    @property
    def fixes(self) -> int:
        return self.merges + self.splits

    @property
    def fixes_per_match(self) -> float:
        return self.fixes / self.minutes * MATCH_MINUTES if self.minutes else 0.0

    @property
    def match_minutes(self) -> float | None:
        """跑一整場（90 分鐘）大約要幾分鐘。"""
        return None if self.realtime is None else self.realtime * MATCH_MINUTES

    def failures(self, std: Standard = Standard()) -> list[str]:
        """沒過的門檻（空的 = 全部過關）。"""
        out = []
        if self.recall < std.min_recall:
            out.append("recall")
        if self.realtime is not None and self.realtime > std.max_realtime:
            out.append("speed")
        if self.fixes_per_match > std.max_fixes_per_match:
            out.append("fixes")
        return out

    def passes(self, std: Standard = Standard()) -> bool:
        return not self.failures(std)


def interpolate(ours: dict[int, Frame], max_gap: int) -> dict[int, Frame]:
    """同一個編號在兩格之間（最多隔 max_gap 格）沒有框時，用前後兩格線性補上。"""
    by_id: dict[int, list[tuple[int, tuple]]] = {}
    for f in sorted(ours):
        for tid, box in ours[f].items():
            by_id.setdefault(tid, []).append((f, box))
    out: dict[int, Frame] = {f: dict(boxes) for f, boxes in ours.items()}
    for tid, seq in by_id.items():
        for (f0, b0), (f1, b1) in zip(seq, seq[1:]):
            gap = f1 - f0
            if gap <= 1 or gap > max_gap:
                continue
            for f in range(f0 + 1, f1):
                k = (f - f0) / gap
                out.setdefault(f, {})[tid] = tuple(a + (b - a) * k for a, b in zip(b0, b1))
    return out


def _best_assignment(weights: dict[tuple[int, int], int]) -> int:
    """二分圖最大權重配對（匈牙利法），回傳最大的總權重。用在 IDF1：每個真人最多配一個我們的編號。"""
    rows = sorted({t for t, _ in weights})
    cols = sorted({o for _, o in weights})
    if not rows or not cols:
        return 0
    n = max(len(rows), len(cols))
    top = max(weights.values())
    cost = [[top - weights.get((rows[i], cols[j]), 0) if i < len(rows) and j < len(cols) else top
             for j in range(n)] for i in range(n)]
    # 經典 O(n³) 匈牙利法（最小成本），陣列從 1 開始算
    INF = float("inf")
    u, v, p, way = [0.0] * (n + 1), [0.0] * (n + 1), [0] * (n + 1), [0] * (n + 1)
    for i in range(1, n + 1):
        p[0], j0 = i, 0
        minv, used = [INF] * (n + 1), [False] * (n + 1)
        while True:
            used[j0] = True
            i0, delta, j1 = p[j0], INF, 0
            for j in range(1, n + 1):
                if not used[j]:
                    cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
                    if cur < minv[j]:
                        minv[j], way[j] = cur, j0
                    if minv[j] < delta:
                        delta, j1 = minv[j], j
            for j in range(n + 1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while j0:
            j1 = way[j0]
            p[j0] = p[j1]
            j0 = j1
    total = 0
    for j in range(1, n + 1):
        i = p[j]
        if i and i <= len(rows) and j <= len(cols):
            total += weights.get((rows[i - 1], cols[j - 1]), 0)
    return total


def benchmark(name: str, truth: dict[int, Frame], ours: dict[int, Frame], fps: float,
              run_seconds: float | None = None, std: Standard = Standard(), min_iou: float = 0.5) -> Benchmark:
    """truth / ours：格號 → 那一格的框（像素）。只比答案有標記的格；跳格的結果先用 interpolate 補好再傳進來。"""
    frames = sorted(truth)
    gt_count: dict[int, int] = {}       # 真人出現幾格
    our_count: dict[int, int] = {}      # 我們的編號出現幾格（只算有答案的格）
    pair: dict[tuple[int, int], int] = {}   # (真人, 我們的編號) 配到幾格
    tp = n_truth = n_ours = 0
    for f in frames:
        t_boxes, o_boxes = truth[f], ours.get(f, {})
        n_truth += len(t_boxes)
        n_ours += len(o_boxes)
        for t in t_boxes:
            gt_count[t] = gt_count.get(t, 0) + 1
        for o in o_boxes:
            our_count[o] = our_count.get(o, 0) + 1
        for t, o in match_frame(t_boxes, o_boxes, min_iou).items():
            tp += 1
            pair[(t, o)] = pair.get((t, o), 0) + 1
    fn, fp = n_truth - tp, n_ours - tp
    det_a = tp / (tp + fn + fp) if tp + fn + fp else 0.0
    # AssA：每一個配對成功的框，看它那一對（真人, 編號）前後一致的程度，再平均
    ass_sum = sum(c * c / (gt_count[t] + our_count[o] - c) for (t, o), c in pair.items())
    ass_a = ass_sum / tp if tp else 0.0
    idtp = _best_assignment(pair)
    idf1 = 2 * idtp / (n_truth + n_ours) if n_truth + n_ours else 0.0

    min_frames = max(1, round(std.min_piece_seconds * fps))
    real = {k: c for k, c in pair.items() if c >= min_frames}      # 太短的碎片不算
    pieces_per_person: dict[int, int] = {}
    people_per_piece: dict[int, int] = {}
    for t, o in real:
        pieces_per_person[t] = pieces_per_person.get(t, 0) + 1
        people_per_piece[o] = people_per_piece.get(o, 0) + 1
    merges = sum(n - 1 for n in pieces_per_person.values())
    splits = sum(n - 1 for n in people_per_piece.values())

    minutes = (frames[-1] - frames[0] + 1) / fps / 60 if frames and fps else 0.0
    realtime = run_seconds / (minutes * 60) if run_seconds is not None and minutes else None
    return Benchmark(name, minutes, tp / n_truth if n_truth else 0.0, tp / n_ours if n_ours else 0.0,
                     det_a, ass_a, sqrt(det_a * ass_a), idf1, merges, splits, realtime)


def rank(results: list[Benchmark], std: Standard = Standard()) -> list[Benchmark]:
    """排名次：先看門檻（偵測率、速度）有沒有過 → HOTA 高的前面（差不到 hota_tie 算平手）→ 要修的少 → 跑得快。
    「每場要修幾次」不當門檻擋人，因為現在每一組都還沒過，只拿來比。"""
    def key(b: Benchmark):
        gate = [x for x in b.failures(std) if x != "fixes"]
        return (len(gate), -round(b.hota / std.hota_tie), b.fixes_per_match,
                b.realtime if b.realtime is not None else float("inf"))
    return sorted(results, key=key)
