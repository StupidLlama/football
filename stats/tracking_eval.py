"""追蹤準確度（Inner shell，v3.1）：拿標準答案（例如 SoccerTrack v2 的 MOT 標記）跟我們追蹤的結果比。純 Python。

SPEC「準確度指標」的兩個門檻：
- 球員偵測率：標準答案裡的人，有幾 % 被我們框到（IoU ≥ 0.5）——目標 ≥ 90%
- 追蹤編號切換：同一個人的編號換掉幾次，換算成每 10 分鐘——目標 ≤ 5 次

比喻：考卷對答案。答案卷上每一格寫「誰在哪裡」，我們的卷子寫「編號幾在哪裡」；
先一格一格配對（框重疊夠多就算同一個人），再看同一個人前後是不是都配到同一個編號。
"""
from dataclasses import dataclass

Box = tuple[float, float, float, float]        # 左上 x、左上 y、寬、高（像素）
Frame = dict[int, Box]                           # 編號 → 框


def iou(a: Box, b: Box) -> float:
    ax2, ay2, bx2, by2 = a[0] + a[2], a[1] + a[3], b[0] + b[2], b[1] + b[3]
    w = max(0.0, min(ax2, bx2) - max(a[0], b[0]))
    h = max(0.0, min(ay2, by2) - max(a[1], b[1]))
    inter = w * h
    union = a[2] * a[3] + b[2] * b[3] - inter
    return inter / union if union > 0 else 0.0


def match_frame(truth: Frame, ours: Frame, min_iou: float = 0.5) -> dict[int, int]:
    """一格裡配對：重疊最多的先配（貪婪法），每個框只能配一次。回傳 答案編號 → 我們的編號。"""
    pairs = sorted(((iou(tb, ob), t, o) for t, tb in truth.items() for o, ob in ours.items()), reverse=True)
    used_t: set[int] = set()
    used_o: set[int] = set()
    out = {}
    for score, t, o in pairs:
        if score < min_iou:
            break
        if t in used_t or o in used_o:
            continue
        out[t] = o
        used_t.add(t)
        used_o.add(o)
    return out


@dataclass(frozen=True)
class TrackingScore:
    frames: int
    truth_boxes: int
    matched: int
    id_switches: int
    minutes: float

    @property
    def detection_rate(self) -> float:
        return self.matched / self.truth_boxes if self.truth_boxes else 0.0

    @property
    def switches_per_10min(self) -> float:
        return self.id_switches / self.minutes * 10 if self.minutes else 0.0


def evaluate(truth: dict[int, Frame], ours: dict[int, Frame], fps: float, min_iou: float = 0.5) -> TrackingScore:
    """truth / ours：格號 → 那一格的框。只比答案卷有標記的格。"""
    last: dict[int, int] = {}          # 答案編號 → 上一次配到的我們的編號
    total = matched = switches = 0
    frames = sorted(truth)
    for f in frames:
        pairs = match_frame(truth[f], ours.get(f, {}), min_iou)
        total += len(truth[f])
        matched += len(pairs)
        for t, o in pairs.items():
            if t in last and last[t] != o:
                switches += 1
            last[t] = o
    minutes = (frames[-1] - frames[0] + 1) / fps / 60 if frames and fps else 0.0
    return TrackingScore(len(frames), total, matched, switches, minutes)


def passes(score: TrackingScore, min_detection: float = 0.9, max_switches_per_10min: float = 5) -> bool:
    return score.detection_rate >= min_detection and score.switches_per_10min <= max_switches_per_10min
