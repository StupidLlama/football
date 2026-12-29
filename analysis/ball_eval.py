"""v3.3 找球的考試：同一段影片，比「現在的找法」和「自己訓練的模型」看得到幾成、認錯幾成。要有訓練用的影片（analysis/train_ball.py get）。

    python -m analysis.ball_eval --data D:/ball --net D:/ball/ball_net.pt [--final] [--conf 0.2]

沒加 --final 只用小考的 4 段（調設定用）；--final 是期末考的 8 段，最後才看一次。
"""
import argparse
import math
import time
from pathlib import Path

import cv2

from analysis.train_ball import balls, people, split
from domain.ball import BallRules, Spot, find_ball
from domain.tracking import PLAYER, Detection
from infra.config import load_ball, load_tracking
from infra.video.ball import BallFinder, NetBallFinder

SIZE = (6500, 1000)


def everyone(path: Path, step: int) -> list[Detection]:
    """標準答案裡每個球員的框：找球的規則要知道人在哪、多高。這樣比的只有「找球」。"""
    import csv
    W, H = SIZE
    out = []
    for i, r in enumerate(list(csv.reader(path.open(encoding="utf-8")))[4:]):
        v = r[1:-4]
        for k in range(0, len(v) - 3, 4) if i % step == 0 else ():
            if all(v[k:k + 4]):
                h, left, top, w = map(float, v[k:k + 4])
                out.append(Detection(round(i / 25, 2), -1, PLAYER, (left + w / 2) / W, (top + h / 2) / H, w / W, h / H, 0.9))
    return out


def look(finder, video: Path, step: int, seconds: float, who: list[Detection]) -> tuple[list[Spot], float]:
    by: dict[float, list] = {}
    for d in who:
        by.setdefault(d.t, []).append((d.x, d.y, d.w, d.h))
    cap, i, spent = cv2.VideoCapture(str(video)), 0, 0.0
    while cap.grab() and i / 25 < seconds:
        if i % step == 0:
            img, t = cap.retrieve()[1], time.perf_counter()
            finder.look(round(i / 25, 2), img, by.get(round(i / 25, 2), []))
            spent += time.perf_counter() - t
        i += 1
    cap.release()
    t = time.perf_counter()
    spots = finder.done()
    return spots, spent + time.perf_counter() - t


def grade(spots: list[Spot], who: list[Detection], truth: dict[float, tuple], rules: BallRules) -> tuple[int, ...]:
    """(有標球的格數, 找對, 認錯, 4 像素內找對)。4 像素 = 1920 寬的 4 像素（WASB 論文的標準）換算到 6500 寬。"""
    W, H = SIZE
    got = {d.t: d for d in find_ball(spots, who, W / H, rules)}
    right = sum(t in got and math.hypot(got[t].x * W - x, got[t].y * H - y) <= max(20, 1.2 * d) for t, (x, y, d) in truth.items())
    near = sum(t in got and math.hypot(got[t].x * W - x, got[t].y * H - y) <= 4 * W / 1920 for t, (x, y, _) in truth.items())
    return len(truth), right, sum(t in got for t in truth) - right, near


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--net", type=Path, required=True)
    ap.add_argument("--conf", type=float, default=0.2)
    ap.add_argument("--final", action="store_true")
    a = ap.parse_args()
    _, rules, seeing = load_ball()
    model = load_tracking()[1].get("model", "yolo11s.pt")
    total: dict[str, list[float]] = {}
    for name in split(a.data)[2 if a.final else 1]:
        notes, video = a.data / "annotations" / f"{name}.csv", a.data / "videos" / f"{name}.mp4"
        who = everyone(notes, 2)
        truth = {round(i / 25, 2): b for i, b in enumerate(balls(notes)) if b and i % 2 == 0}
        for tag, finder in (("現在", BallFinder(model, **seeing)), ("模型", NetBallFinder(str(a.net), str(video), a.conf))):
            spots, spent = look(finder, video, 2, 30, who)
            row = [*grade(spots, who, truth, rules), spent]
            total[tag] = [x + y for x, y in zip(total.get(tag, [0] * 5), row)]
            print(f"{name}　{tag}　找對 {row[1] / row[0]:.0%}　認錯 {row[2] / row[0]:.0%}　{spent:.0f} 秒", flush=True)
    for tag, (n, right, wrong, near, spent) in total.items():
        print(f"全部　{tag}　{int(n)} 格　找對 {right / n:.1%}　認錯 {wrong / n:.1%}　{spent:.0f} 秒")
        for rule, ok in (("20 px", right), ("4px@1920", near)):
            p, r = ok / max(1, right + wrong), ok / n
            print(f"　{rule}　Precision {p:.1%}　Recall {r:.1%}　F1 {2 * p * r / (p + r) if p + r else 0:.1%}")


if __name__ == "__main__":
    main()
