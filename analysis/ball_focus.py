"""v3.4 人堆裡再找一次球（domain/ball.py 第 7 步）有沒有用：同一支影片，放寬前後各看得到幾成，補出來的每一段都切成圖用眼睛看。

    python -m analysis.ball_focus --video 132831.mp4 --tracks 132831.stitched.csv --net ball_net.pt --out D:/ball/focus

顯示卡只跑一次（所有的點存成 <影片>.spots.csv），之後改設定不用重跑。--truth 有標好的球（t,x,y，畫面比例）就順便算找對、認錯。
--zoom（Evan 12-29 的點子）：球不見的那幾秒，只切「球可能到的地方」那一小塊，放大 1、2 倍再讓模型看。補出來的每一格寫進 <影片>.zoom.csv，用眼睛看對不對。
"""
import argparse
import csv
import time
from dataclasses import replace
from math import hypot
from pathlib import Path

from domain.ball import Run, Spot, _fill, _heights, find_ball
from domain.tracking import BALL, PLAYER, Detection
from infra.config import load_ball, load_ball_net, load_tracking
from infra.video.tracker import read_ahead, read_csv

FAINT = 0.02            # 跑一次時留到這麼沒把握的點
TRY = (0.0, 0.08, 0.05, 0.03, 0.02)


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


def creep(known: list[Spot], points: dict[float, list[Spot]], times: list[float], aspect: float, tall, least: float) -> list[Spot]:
    """從看得到球的地方一格一格往下追（times 倒過來給就是往回追，Evan 12-29 的點子）：照剛剛的速度猜下一格在哪，只看那附近；連續 3 格找不到就停。"""
    out, trail, misses = [], [(s.t, s.x, s.y) for s in known[-4:]], 0
    for t in times:
        (t0, x0, y0), (t1, x1, y1) = trail[max(0, len(trail) - 4)], trail[-1]
        k = (t - t1) / (t1 - t0) if t1 != t0 and abs(t1 - t0) < 0.6 else 0.0
        x, y = x1 + (x1 - x0) * k, y1 + (y1 - y0) * k
        room = (0.35 + 0.15 * misses) * tall(y1)
        near = [(s.conf - 0.5 * far / room, s) for s in points.get(t, ()) if s.conf >= least and (far := hypot((s.x - x) * aspect, s.y - y)) <= room]
        if not near:
            misses += 1
            if misses == 3:
                break
            continue
        misses, s = 0, max(near, key=lambda n: n[0])[1]
        out.append(s)
        trail.append((s.t, s.x, s.y))
    return out


def both_ways(runs: list[Run], faint: list[Spot], times: list[float], aspect: float, tall, rules, least: float) -> list[Spot]:
    """每一段看不到球的時間，從前面往後追、從後面往回追；同一格兩邊說的不一樣就都不要。"""
    points: dict[float, list[Spot]] = {}
    for s in faint:
        points.setdefault(s.t, []).append(s)
    out: list[Spot] = []
    for a, b in zip(runs, runs[1:]):
        gap = [t for t in times if a.spots[-1].t < t < b.spots[0].t]
        ahead = {s.t: s for s in creep(a.spots, points, gap, aspect, tall, least)}
        back = {s.t: s for s in creep(b.spots[::-1], points, gap[::-1], aspect, tall, least)}
        out += [ahead.get(t) or back[t] for t in gap if (t in ahead or t in back)
                and not (t in ahead and t in back and hypot((ahead[t].x - back[t].x) * aspect, ahead[t].y - back[t].y) > 0.25 * tall(ahead[t].y))]
    return out


def zoom(video: Path, net: str, balls: list[Detection], people: list[Detection], aspect: float, rules, out: Path) -> None:
    """放大再找。先拿「本來就看得到的球」考一次（放大後模型還認不認得），再去補不見的那幾秒。"""
    import cv2
    import numpy as np
    import torch
    from infra.video.ball_net import BallNet, peaks, ready
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = BallNet().to(device).eval()
    model.load_state_dict(torch.load(net, map_location=device, weights_only=True)["slow"])
    slope, base = _heights(people)

    def tall(y: float) -> float:
        return max(0.02, slope * y + base)
    runs: list[Run] = []
    for d in balls:                                                  # 換回一段一段
        if not runs or runs[-1].no != d.track:
            runs.append(Run([]))
            runs[-1].no = d.track
        runs[-1].spots.append(Spot(d.t, d.x, d.y, d.w, d.h, d.conf))
    cap = cv2.VideoCapture(str(video))
    fps, total = cap.get(cv2.CAP_PROP_FPS) or 25, int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    stride = max(1, round(fps / load_tracking()[0].sample_fps))
    times = [round(i / fps, 2) for i in range(0, total, stride)]
    want: dict[float, list[tuple]] = {}                              # 哪一格要看哪裡：(考試？, x, y, 半徑)；單位是畫面高度
    for d in balls[::max(1, len(balls) // 150)]:
        want.setdefault(d.t, []).append((True, d.x, d.y, 0.06))
    for a, b in zip(runs, runs[1:]):
        p, q = a.spots[-1], b.spots[0]
        if not rules.miss_s < q.t - p.t <= rules.fill_s:
            continue
        for t in times:
            if p.t < t < q.t:
                k = (t - p.t) / (q.t - p.t)
                x, y = p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k
                reach = min(t - p.t, q.t - t) * rules.fastest * tall(y) + 0.03
                want.setdefault(t, []).append((False, x, y, min(reach, 0.15)))
    shots = []
    for i in range(0, total, round(8 * fps)):                        # 沒有人的球場：附近 15 格的中位數
        cap.set(cv2.CAP_PROP_POS_FRAMES, i)
        ok, img = cap.read()
        if ok:
            shots.append((i / fps, img))
    began = time.perf_counter()
    known, faint, last = {k: [0, 0] for k in (1, 2)}, {k: [] for k in (1, 2)}, []
    raw = out / f"{video.stem}.zoomraw.csv"
    if raw.is_file():                                                # 跑過了：直接用存好的點
        with raw.open(encoding="utf-8") as f:
            for k, t, x, y, c in csv.reader(f):
                faint[int(k)].append(Spot(float(t), float(x), float(y), 0.0, 0.0, float(c)))
    for i, img in read_ahead(str(video), stride) if not raw.is_file() else ():
        last = (last + [(round(i / fps, 2), img)])[-3:]
        if len(last) < 3 or last[1][0] not in want:
            continue
        t, H, W = last[1][0], *img.shape[:2]
        near = [f for _, f in sorted(shots, key=lambda s: abs(s[0] - t))[:15]]
        near = near[:(len(near) - 1) // 2 * 2 + 1]
        for exam, x, y, r in want[t]:
            r = int(np.ceil(r * H / 16) * 16)
            x0, y0 = int(np.clip(x * W - r, 0, W - 2 * r)), int(np.clip(y * H - r, 0, H - 2 * r))
            here = (slice(y0, y0 + 2 * r), slice(x0, x0 + 2 * r))
            cut = [f[here] for _, f in last] + [np.median([f[here] for f in near], 0).astype(np.uint8)]
            for k in known:
                big = [cv2.resize(c, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k > 1 else c for c in cut]
                with torch.inference_mode():
                    heat = model(ready(torch.from_numpy(np.concatenate([c.transpose(2, 0, 1) for c in big]))[None].to(device))).float().sigmoid()
                got = [Spot(t, (x0 + u / k) / W, (y0 + v / k) / H, 0.0, 0.0, round(c, 3)) for u, v, c in peaks(heat, FAINT)[0]]
                if exam:
                    known[k][0] += any(s.conf >= rules.sure and hypot((s.x - x) * aspect, s.y - y) < 0.01 for s in got)
                    known[k][1] += 1
                else:
                    faint[k] += got
    print(f"跑模型 {time.perf_counter() - began:.0f} 秒")
    rows = []
    with raw.open("w", encoding="utf-8", newline="") as f:      # 全部的點：之後改門檻不用再跑模型
        csv.writer(f).writerows((k, s.t, round(s.x, 6), round(s.y, 6), s.conf) for k in faint for s in faint[k])
    for k in known:
        seen_at = np.array([(s.x * aspect, s.y) for s in faint[k]]).reshape(-1, 2)      # 一直在同一個點上的：草地的字、亮點、備用球，不是滾著的球
        faint[k] = [s for s, at in zip(faint[k], seen_at) if (np.hypot(*(seen_at - at).T) < 0.25 * rules.size * tall(s.y)).sum() < 5]
        print(f"放大 {k} 倍　本來就看得到的球認得 {known[k][0]}/{known[k][1]}　會動的點 {len(faint[k])}/{len(seen_at)}")
        for least in (0.3, 0.2, rules.sure):
            way = both_ways(runs, faint[k], times, aspect, tall, rules, least)
            print(f"    信心 {least} 以上　兩頭追　補了 {len(way)} 格　看得到 {seen(sorted(balls + [Detection(s.t, 0, BALL, s.x, s.y, 0, 0, s.conf) for s in way], key=lambda d: d.t)) / (total / fps):.1%}")
            rows += [(k, -least, s.t, round(s.x, 5), round(s.y, 5), s.conf) for s in way]      # 負的信心 = 兩頭追的
            new = [s for r in _fill(runs, [s for s in faint[k] if s.conf >= least], times, aspect, tall, rules) if not hasattr(r, "no") for s in r.spots]
            both = balls + [Detection(s.t, 0, BALL, s.x, s.y, s.w, s.h, s.conf) for s in new]
            print(f"    信心 {least} 以上　補了 {len(new)} 格　看得到 {seen(sorted(both, key=lambda d: d.t)) / (total / fps):.1%}", flush=True)
            rows += [(k, least, s.t, round(s.x, 5), round(s.y, 5), s.conf) for s in new]
    with (out / f"{video.stem}.zoom.csv").open("w", encoding="utf-8", newline="") as f:
        csv.writer(f).writerows(rows)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--video", type=Path, required=True)
    ap.add_argument("--tracks", type=Path, required=True)
    ap.add_argument("--net", default="")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--truth", type=Path)
    ap.add_argument("--zoom", action="store_true")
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
    sure = rules.sure or load_ball_net()[1]
    if a.zoom:
        balls = [d for d in find_ball([s for s in spots if s.conf >= sure], people, aspect, rules) if d.kind == BALL]
        print(f"現在看得到 {seen(balls) / info.seconds:.1%}")
        return zoom(a.video, a.net or load_ball_net()[0], balls, people, aspect, replace(rules, sure=sure), a.out)
    for faint in TRY:
        began = time.perf_counter()
        balls = [d for d in find_ball([s for s in spots if s.conf >= (faint or sure)], people, aspect, replace(rules, sure=sure if faint else 0.0)) if d.kind == BALL]
        line = f"放寬到 {faint or '（沒有）'}　看得到 {seen(balls) / info.seconds:.1%}　挑球 {time.perf_counter() - began:.1f} 秒"
        if truth:
            right = sum(d.t in truth and hypot((d.x - truth[d.t][0]) * aspect, d.y - truth[d.t][1]) < 0.015 for d in balls)
            line += f"　找對 {right / len(truth):.1%}　認錯 {(sum(d.t in truth for d in balls) - right) / len(truth):.1%}"
        print(line, flush=True)
        if not faint:
            base = {d.t for d in balls}
        else:
            pictures(a.video, [d for d in balls if d.t not in base], a.out / f"{a.video.stem}.{faint}.jpg")


if __name__ == "__main__":
    main()
