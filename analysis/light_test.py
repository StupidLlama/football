"""畫面先調亮、調對比，找人、找球、分隊會不會變準（Evan 2026-12-29 問的）。只是測試，不改任何設定。

    python -m analysis.light_test --clips D:/clips --net D:/ball_net.pt --out D:/light

--clips 裡每支 <名字>.mp4 旁邊有 <名字>.txt（MOT 標準答案）就會考。每支影片、每種調法各跑一次，跑完一種就寫進 report.csv；
中途停掉再跑，會跳過做完的。--balls 放 <名字>.json（analysis/train_ball.py label 做的球的位置）就順便考找球。
因為手上沒有很暗的影片，「暗」是把同一支影片調暗、加上雜訊做出來的，不是真的晚上的比賽。
"""
import argparse
import csv
import json
import time
from collections import Counter
from math import hypot
from pathlib import Path

import cv2
import numpy as np

from analysis.eval_tracking import ours_to_frames, read_mot
from domain.ball import find_ball
from domain.stitching import team_labels
from domain.tracking import PLAYER
from infra.config import load_ball, load_ball_net, load_benchmark, load_follow, load_stitching, load_tracking
from infra.video import ball as ball_tools
from infra.video import tracker
from stats.benchmark import benchmark, interpolate
from stats.tracking_eval import match_frame

_noise = np.random.default_rng(7).normal(0, 5, (512, 512, 3)).astype(np.int16)


def dark(img: np.ndarray) -> np.ndarray:
    """假裝很暗：亮度剩 1/4，加一點雜訊。"""
    h, w = img.shape[:2]
    noise = np.tile(_noise, (h // 512 + 1, w // 512 + 1, 1))[:h, :w]
    return np.clip((img >> 2).astype(np.int16) + noise, 0, 255).astype(np.uint8)


def bright(img: np.ndarray) -> np.ndarray:
    """自動曝光：讓畫面中間調的亮度到 115（用查表，很快）；本來就夠亮就不動。"""
    small = cv2.cvtColor(img[::16, ::16], cv2.COLOR_BGR2GRAY)
    lit = small[small > 8]                                  # 全景影片邊邊是黑的，不算
    mid = float(np.median(lit)) / 255 if lit.size else 0.45
    g = np.clip(np.log(115 / 255) / np.log(max(0.01, min(0.98, mid))), 0.35, 1.0)
    return cv2.LUT(img, (np.linspace(0, 1, 256) ** g * 255).astype(np.uint8))


def contrast(img: np.ndarray) -> np.ndarray:
    """局部對比（CLAHE）：陰影和太陽下各自拉開，只動亮度、不動顏色。"""
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    lab[..., 0] = cv2.createCLAHE(2.0, (8, 8)).apply(lab[..., 0])
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)


WAYS = {"原樣": lambda i: i, "調亮": bright, "對比": contrast, "調亮＋對比": lambda i: contrast(bright(i)),
        "暗": dark, "暗→調亮": lambda i: bright(dark(i)), "暗→調亮＋對比": lambda i: contrast(bright(dark(i)))}


def shirts(dets: list, truth: dict, width: int, height: int, fps: float, rules) -> float:
    """分隊分錯幾成：同一個真的球員，被分到比較少的那一隊的格子。"""
    labels, frames = team_labels(dets, rules), {}
    for d in dets:
        frames.setdefault(round(d.t * fps) + 1, []).append(d)
    votes: dict[int, Counter] = {}
    for f, ds in frames.items():
        ours = {i: ((d.x - d.w / 2) * width, (d.y - d.h / 2) * height, d.w * width, d.h * height) for i, d in enumerate(ds)}
        for who, i in match_frame(truth.get(f, {}), ours).items():
            if (side := labels.get(id(ds[i]))) is not None:
                votes.setdefault(who, Counter())[side] += 1
    every = sum(sum(v.values()) for v in votes.values())
    return sum(min(v[0], v[1]) for v in votes.values()) / every if every else float("nan")


def run(video: Path, gt: Path, balls: Path | None, change, net: str, seconds: float) -> dict:
    from infra.video.follow import renumber
    from infra.video.quality import probe
    info, (trules, tools), srules = probe(str(video)), load_tracking(), None
    width, height, fps = info.width, info.height, info.fps
    srules, every = load_stitching(aspect=width / height), int(tools.get("people_every", 1))
    ahead, some = tracker.read_ahead, ball_tools._some_frames
    tracker.read_ahead = lambda path, stride, keep=6: ((i, change(img)) for i, img in ahead(path, stride, keep))
    ball_tools._some_frames = lambda *a: [change(f) for f in some(*a)]
    try:
        began = time.perf_counter()
        finder = ball_tools.NetBallFinder(net, str(video), load_ball_net()[1]) if net else None
        dets = list(tracker.track(str(video), trules.sample_fps, tools["model"], int(tools["imgsz"]), float(tools["conf"]), tracker="",
                                  people_every=every, watch=finder.look if finder else None, max_seconds=seconds))
        spent = time.perf_counter() - began
    finally:
        tracker.read_ahead, ball_tools._some_frames = ahead, some
    men = [d for d in dets if d.kind == PLAYER]
    last = min(seconds, max((d.t for d in men), default=0))
    truth = {f: b for f, b in read_mot(gt).items() if (f - 1) / fps <= last}
    ours = renumber(men, load_follow(), srules)
    b = benchmark("", truth, interpolate(ours_to_frames(ours, width, height, fps), every * max(1, round(fps / trules.sample_fps)) * 2), fps, None, load_benchmark())
    out = {"HOTA": b.hota, "找到的人": b.recall, "找對的框": b.precision, "每場要修": round(b.fixes_per_match), "分錯隊": shirts(ours, truth, width, height, fps, srules)}
    if finder:
        got = {d.t: d for d in find_ball(finder.done(), men, width / height, load_ball()[1])}
        times = sorted(got)
        out["看得到球"] = sum(y - x for x, y in zip(times, times[1:]) if y - x <= 0.4) / max(1.0, last)
        if balls:
            marks = {round(int(f) / fps, 2): p for f, p in json.loads(balls.read_text(encoding="utf-8"))["balls"].items() if int(f) / fps <= last}
            right = sum(t in got and hypot(got[t].x * width - p[0], got[t].y * height - p[1]) <= max(20, 1.2 * p[2]) for t, p in marks.items())
            out |= {"球找對": right / max(1, len(marks)), "球認錯": (sum(t in got for t in marks) - right) / max(1, len(marks))}
    return out | {"秒": round(spent)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--clips", type=Path, nargs="+", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--net", default="")
    ap.add_argument("--balls", type=Path)
    ap.add_argument("--seconds", type=float, default=120)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    report, names = a.out / "report.csv", ["影片", "調法", "HOTA", "找到的人", "找對的框", "每場要修", "分錯隊", "看得到球", "球找對", "球認錯", "秒"]
    done = {(r["影片"], r["調法"]) for r in csv.DictReader(report.open(encoding="utf-8-sig"))} if report.is_file() else set()
    if not report.is_file():
        report.write_text(",".join(names) + "\n", encoding="utf-8-sig")
    clips = {v.stem: v for d in a.clips for v in sorted(d.glob("*.mp4"))}
    answers = {g.stem: g for d in a.clips for g in d.glob("*.txt")}
    for name, video in clips.items():
        if name not in answers:
            continue
        balls = a.balls / f"{name}.json" if a.balls and (a.balls / f"{name}.json").is_file() else None
        for way, change in WAYS.items():
            if (name, way) in done:
                continue
            try:
                r = run(video, answers[name], balls, change, a.net, a.seconds)
            except Exception as e:  # noqa: BLE001                # 一種壞掉，其他的照跑
                print(f"{name}　{way}　失敗：{type(e).__name__} {e}", flush=True)
                continue
            row = {"影片": name, "調法": way} | {k: f"{v:.4f}" if isinstance(v, float) else v for k, v in r.items()}
            with report.open("a", encoding="utf-8", newline="") as f:
                csv.DictWriter(f, names).writerow(row)
            print("　".join(f"{k} {v}" for k, v in row.items()), flush=True)


if __name__ == "__main__":
    main()
