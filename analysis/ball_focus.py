"""v3.4 兩頭追（domain/ball.py 第 7 步）有沒有用：同一支影片，開關前後各看得到幾成，補出來的每一格印出來，加 --pictures 就切成圖用眼睛看（慢）。

    python -m analysis.ball_focus --video 132831.mp4 --tracks 132831.stitched.csv --net ball_net.pt --out D:/ball/focus

顯示卡只跑一次（所有的點存成 <影片>.spots.csv），之後改設定不用重跑。--truth 有標好的球（t,x,y，畫面比例）就順便算找對、認錯。
放大 2、3 倍再找試過（12-29）：沒有比原本大小好，拿掉了，數字在 docs/PROGRESS.md。
"""
import argparse
import csv
import time
from dataclasses import replace
from math import hypot
from pathlib import Path

from domain.ball import Spot, find_ball
from domain.tracking import BALL, PLAYER, Detection
from infra.config import load_ball, load_ball_net, load_tracking
from infra.video.tracker import read_ahead, read_csv

FAINT = 0.02            # 跑一次時留到這麼沒把握的點
TRY = ((0.0, 0.0), (0.2, 0.0), (0.2, 0.1), (0.2, 0.05), (0.2, 0.03))      # 兩頭追、第 8 步各用信心多高的點（0 = 關）


def spots_of(video: Path, net: str, out: Path) -> tuple[list[Spot], float]:
    """整支影片的點（跑過就讀檔）、跑了幾秒。"""
    saved = out / f"{video.stem}.spots.csv"
    if saved.is_file():
        with saved.open(encoding="utf-8") as f:
            return [Spot(float(t), float(x), float(y), 0.0, 0.0, float(c)) for t, x, y, c in csv.reader(f)], 0.0
    from infra.video.ball import NetBallFinder
    from infra.video.quality import probe
    fps, began = probe(str(video)).fps, time.perf_counter()
    stride = max(1, round(fps / load_tracking()[0].sample_fps))
    finder = NetBallFinder(net, str(video), FAINT)
    for i, img in read_ahead(str(video), stride):
        finder.look(round(i / fps, 2), img, [])
    spots = finder.done()
    with saved.open("w", encoding="utf-8", newline="") as f:
        csv.writer(f).writerows((s.t, round(s.x, 6), round(s.y, 6), s.conf) for s in spots)
    return spots, time.perf_counter() - began


def seen(balls: list[Detection]) -> float:
    """看得到球幾秒：前後兩格差不到 0.4 秒就算中間也看得到（跟網站一樣）。"""
    ts = [d.t for d in balls]
    return sum(b - a for a, b in zip(ts, ts[1:]) if b - a <= 0.4)


def pictures(video: Path, balls: list[Detection], to: Path, most: int = 60) -> None:
    """補出來的球：平均挑 most 格，切出旁邊那一小塊、圈起來，排成一張圖。"""
    import cv2
    import numpy as np
    pick = balls[::max(1, -(-len(balls) // most))]
    if not pick:
        return
    cap, tiles = cv2.VideoCapture(str(video)), []
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    for d in pick:
        cap.set(cv2.CAP_PROP_POS_FRAMES, round(d.t * fps))
        ok, img = cap.read()
        if not ok:
            continue
        H, W = img.shape[:2]
        x, y, r = int(d.x * W), int(d.y * H), 40
        img = cv2.copyMakeBorder(img[max(0, y - r):y + r, max(0, x - r):x + r], max(0, r - y), max(0, y + r - H), max(0, r - x), max(0, x + r - W), cv2.BORDER_CONSTANT)
        img = cv2.resize(img, (200, 200), interpolation=cv2.INTER_CUBIC)
        cv2.circle(img, (100, 100), 26, (255, 255, 255), 1)
        cv2.putText(img, f"{d.t:.2f}", (4, 194), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        tiles.append(img)
    cap.release()
    tiles += [np.zeros_like(tiles[0])] * (-len(tiles) % 10)
    cv2.imwrite(str(to), np.vstack([np.hstack(tiles[i:i + 10]) for i in range(0, len(tiles), 10)]))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", type=Path, required=True)
    ap.add_argument("--tracks", type=Path, required=True)
    ap.add_argument("--net", default="")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--truth", type=Path)
    ap.add_argument("--pictures", action="store_true")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    from infra.video.quality import probe
    info = probe(str(a.video))
    aspect = info.width / info.height
    people = [d for d in read_csv(a.tracks) if d.kind == PLAYER]
    spots, spent = spots_of(a.video, a.net or load_ball_net()[0], a.out)
    if spent:
        print(f"跑模型 {spent:.0f} 秒（影片 {info.seconds:.0f} 秒），{len(spots)} 個點")
    truth = {}
    if a.truth:
        with a.truth.open(encoding="utf-8") as f:
            truth = {round(float(t), 2): (float(x), float(y)) for t, x, y in csv.reader(f)}
    rules, base = load_ball()[1], set()
    sure = load_ball_net()[1]                 # 放迴圈外面：每次都重讀設定檔，很慢
    for least, lane in TRY:
        began = time.perf_counter()
        balls = [d for d in find_ball(spots, people, aspect, replace(rules, chase=least, lane=lane, sure=sure)) if d.kind == BALL]
        line = f"兩頭追 {least or '（關）'}　跟著人和路線找 {lane or '（關）'}　看得到 {seen(balls) / info.seconds:.1%}　挑球 {time.perf_counter() - began:.1f} 秒"
        if truth:
            right = sum(d.t in truth and hypot((d.x - truth[d.t][0]) * aspect, d.y - truth[d.t][1]) < 0.015 for d in balls)
            line += f"　找對 {right / len(truth):.1%}　認錯 {(sum(d.t in truth for d in balls) - right) / len(truth):.1%}"
        print(line, flush=True)
        if not least:
            base = {d.t for d in balls}
        elif not lane:                        # 後面的只看第 8 步多補的
            base = {d.t for d in balls}
        else:
            new = [d for d in balls if d.t not in base]
            print("    補的", ";".join(f"{d.t},{d.x},{d.y},{d.conf}" for d in new))
            if a.pictures:
                pictures(a.video, new, a.out / f"{a.video.stem}.chase{least}.{lane}.jpg")


if __name__ == "__main__":
    main()
