"""訓練找球的小模型（v3.3，infra/video/ball_net.py）。要有 NVIDIA 顯示卡；只需要 torch、numpy、opencv-python。

資料：SoccerTrack v1 的廣角影片（Kaggle atomscott/soccertrack，LGPL 3.0，66 段 × 30 秒，6500×1000，球每一格都有標）。
不用帳號，只下載廣角的影片和標註（約 600 MB）。

    python -m analysis.train_ball get   --data D:/ball               # 下載
    python -m analysis.train_ball train --data D:/ball --hours 6     # 訓練；中斷後再跑同一行會接著練
    python -m analysis.train_ball test  --data D:/ball               # 期末考：沒看過的 8 段打分數

換球場就認錯（12-26）→ 別的球場的影片也要拿來練。不用人標：現在的找法（infra/video/ball.py）找到的很少，但幾乎都對，就當教材：

    python -m analysis.train_ball label --data D:/ball --video D:/clips/117093.mp4             # 自己標，存在 more/
    python -m analysis.train_ball label --data D:/ball --video D:/clips/118577.mp4 --exam      # 標好但不練，只拿來考

v3.4 專練腳邊、人堆、鞋子（12-29，Evan 同意）：球在人腳邊的那幾格多出幾倍的題目，考試也另外算這種的分數。
標別的球場時加 --net（上一版的模型＋從兩頭追），腳邊的球才標得到；原本的找法只標得到空曠地方的球。

    python -m analysis.train_ball label --data D:/ball --video D:/clips/117093.mp4 --net D:/ball/round2.pt

存在 --data 資料夾：ball_net.pt（沒看過的影片上分數最好的那一版）、last.pt（接著練用）、log.csv。不要放進 repo。
"""
import argparse
import csv
import io
import json
import math
import os
import random
import time
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

import cv2
import numpy as np
import torch
from torch.utils.data import DataLoader, IterableDataset, get_worker_info

from infra.video.ball_net import STRIDE, BallNet, background, peaks, ready, stack

SOURCE = "https://www.kaggle.com/api/v1/datasets/download/atomscott/soccertrack"
CROP = 256                       # 每次看多大一塊
SMALLEST = 3.5                   # 縮小以後球至少幾個像素，再小就只剩雜訊
SCALE = (0.4, 1.15)              # 原片 6500 寬、球的中位數 11 像素；我們的影片 4096 寬、5–12 像素 → 縮小看居多
KEYFRAME = 250                   # 這批影片每 250 格一個關鍵格
HARD_ALPHA, HARD_BETA = 2.0, 4.0


def at_feet(ball, feet) -> bool:
    """球在某個人腳邊：離他的腳不到 4 個球寬（大約半個人高）。"""
    return any(math.hypot(ball[0] - x, ball[1] - y) < 4 * ball[2] for x, y in feet)


# ---------- 下載：只從大壓縮檔裡拿需要的那幾個檔 ----------

class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def _bytes(url: str, a: int, b: int) -> tuple[bytes, int]:
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Range": f"bytes={a}-{b}"}), timeout=60) as r:
                return r.read(), int(r.headers["Content-Range"].split("/")[1])
        except (OSError, urllib.error.URLError):
            if k == 4:
                raise
            time.sleep(2 ** k)
    raise RuntimeError("unreachable")


class _Remote(io.RawIOBase):
    def __init__(self, url: str):
        self.url, self.at, self.size = url, 0, _bytes(url, 0, 0)[1]

    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.at

    def seek(self, o, whence=0):
        self.at = o if whence == 0 else self.at + o if whence == 1 else self.size + o
        return self.at

    def readinto(self, buf):
        if self.at >= self.size:
            return 0
        d, _ = _bytes(self.url, self.at, min(self.size, self.at + len(buf)) - 1)
        buf[:len(d)] = d
        self.at += len(d)
        return len(d)


def get(data: Path) -> None:
    try:
        urllib.request.build_opener(_NoRedirect).open(SOURCE, timeout=60)
        raise RuntimeError("Kaggle 沒有給下載網址")
    except urllib.error.HTTPError as e:
        url = e.headers["Location"]
    todo = [i for i in zipfile.ZipFile(io.BufferedReader(_Remote(url), 1 << 20)).infolist()
            if i.filename.startswith(("wide_view/videos/", "wide_view/annotations/")) and not i.is_dir()]

    def some(part):
        z = zipfile.ZipFile(io.BufferedReader(_Remote(url), 1 << 22))
        for i in part:
            to = data / Path(i.filename).parent.name / Path(i.filename).name
            if to.exists():
                continue
            to.parent.mkdir(parents=True, exist_ok=True)
            tmp = to.with_suffix(".part")
            tmp.write_bytes(z.read(i))
            tmp.replace(to)
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(some, [todo[k::6] for k in range(6)]))
    print(f"下載好了：{len(todo)} 個檔")


# ---------- 資料 ----------

# 自己標的影片（more/*.json）切成 30 秒一段，名字像「117093@750」= 第 750 格開始的那一段。其他名字是 SoccerTrack v1。
PART = 750
_MORE: dict[Path, dict] = {}


def _own(data: Path, name: str) -> tuple[dict, int] | None:
    """(這支影片的標註, 從第幾格開始)；不是自己標的就回 None。"""
    if "@" not in name:
        return None
    stem, at = name.rsplit("@", 1)
    file = data / "more" / f"{stem}.json"
    if file not in _MORE:
        d = json.loads(file.read_text(encoding="utf-8"))
        _MORE[file] = d | {"balls": {int(k): v for k, v in d["balls"].items()}, "feet": {int(k): v for k, v in d["feet"].items()}}
    return _MORE[file], int(at)


def video_of(data: Path, name: str) -> tuple[Path, int]:
    """(影片檔, 這一段從第幾格開始)"""
    own = _own(data, name)
    return (Path(own[0]["video"]), own[1]) if own else (data / "videos" / f"{name}.mp4", 0)


def notes(data: Path, name: str) -> tuple[list, list]:
    """(每一格球的中心和直徑，不知道是 None；每一格球員的腳)"""
    own = _own(data, name)
    if not own:
        path = data / "annotations" / f"{name}.csv"
        return balls(path), people(path)
    d, at = own
    n = min(PART, d["frames"] - at)
    return [d["balls"].get(at + i) for i in range(n)], [d["feet"].get(at + i, []) for i in range(n)]


def more(data: Path, exam: bool = False) -> list[str]:
    """自己標的影片：每一段至少要有 10 格知道球在哪。"""
    out = []
    for file in sorted((data / "more").glob("*.json")):
        d, _ = _own(data, f"{file.stem}@0")
        if d["exam"] == exam:
            out += [f"{file.stem}@{a}" for a in range(0, d["frames"], PART) if sum(a <= k < a + PART for k in d["balls"]) >= 10]
    return out


def label(data: Path, video: Path, exam: bool, model: str, net: Path | None = None) -> None:
    """用現在的找法標一支影片：只留它有把握、連成一段的球。固定的鏡頭才行。要有顯示卡（4 分鐘的影片約 4 分鐘）。"""
    from domain.ball import find_ball
    from domain.tracking import PLAYER
    from infra.config import load_ball, load_ball_net, load_tracking
    from infra.video.ball import BallFinder, NetBallFinder
    from infra.video.tracker import track
    _, rules, seeing = load_ball()
    trules, tools = load_tracking()
    finder = NetBallFinder(str(net), str(video), load_ball_net()[1]) if net else BallFinder(model, **seeing)
    rules = replace(rules, lane=0.0)                        # 沒把握的點不能當教材
    who = [d for d in track(str(video), trules.sample_fps, model, int(tools["imgsz"]), float(tools["conf"]), None, tracker="", watch=finder.look) if d.kind == PLAYER]
    cap = cv2.VideoCapture(str(video))
    W, H, fps, n = (cap.get(k) for k in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT, cv2.CAP_PROP_FPS, cv2.CAP_PROP_FRAME_COUNT))
    cap.release()
    found = [(round(b.t * fps), [round(b.x * W, 1), round(b.y * H, 1), round(max(3.0, b.w * W, b.h * H), 1)]) for b in find_ball(finder.done(), who, W / H, rules)]
    where = lessons(found)
    feet: dict[int, list] = {}
    for d in who:
        if d.conf >= 0.4:
            feet.setdefault(round(d.t * fps), []).append([round(d.x * W), round((d.y + d.h * 0.4) * H)])
    to = data / "more" / f"{video.stem}.json"
    to.parent.mkdir(parents=True, exist_ok=True)
    to.write_text(json.dumps({"video": str(video.resolve()), "exam": exam, "frames": int(n), "balls": where, "feet": feet}), encoding="utf-8")
    print(f"{video.stem}：{int(n)} 格裡標了 {len(where)} 格的球（{'只拿來考' if exam else '拿來練'}）")


def lessons(found: list[tuple[int, list[float]]]) -> dict[int, list[float]]:
    """找到的球 → 教材。只差 1、2 格的中間補直線；一直停在同一個地方的不要（被風吹的燈、旗子）。"""
    found = sorted(found)
    where: dict[int, list[float]] = {}
    for k, (i, b) in enumerate(found):
        near = [c for j, c in found[max(0, k - 25):k + 26] if abs(j - i) <= 25]
        if len(near) >= 5 and max(math.hypot(c[0] - b[0], c[1] - b[1]) for c in near) < 1.5 * b[2]:
            continue
        where[i] = b
    for i, j in zip(sorted(where), sorted(where)[1:]):
        for m in range(i + 1, j) if j - i <= 3 else ():
            f = (m - i) / (j - i)
            where[m] = [round(a + (b - a) * f, 1) for a, b in zip(where[i], where[j])]
    return dict(sorted(where.items()))


def balls(path: Path) -> list[tuple[float, float, float] | None]:
    """每一格球的中心和直徑（像素）；沒標的是 None。"""
    rows = list(csv.reader(path.open(encoding="utf-8")))
    if rows[0][-1] != "BALL":
        raise ValueError(path.name)
    out = []
    for r in rows[4:]:
        try:
            h, left, top, w = map(float, r[-4:])
            out.append((left + w / 2, top + h / 2, max(3.0, (w + h) / 2)))
        except ValueError:
            out.append(None)
    return out


def split(data: Path) -> tuple[list[str], list[str], list[str]]:
    """每一場照時間切：前面的拿來練，接著 2 段是小考（挑哪一版最好），最後 4 段是期末考（最後才看一次，分數才公平）。"""
    names = sorted(p.stem for p in (data / "videos").glob("*.mp4"))
    train, check, test = [], [], []
    for match in sorted({n[:10] for n in names}):
        own = [n for n in names if n[:10] == match]
        train += own[:-6]
        check += own[-6:-4]
        test += own[-4:]
    return train, check, test


def people(path: Path) -> list[list[tuple[float, float]]]:
    """每一格每個球員的腳在哪裡（像素）：最容易認錯的是白襪子、白鞋，所以多看球員旁邊。"""
    out = []
    for r in list(csv.reader(path.open(encoding="utf-8")))[4:]:
        v, own = r[1:-4], []
        for k in range(0, len(v) - 3, 4):
            if v[k] and v[k + 1] and v[k + 2] and v[k + 3]:
                h, left, top, w = map(float, v[k:k + 4])
                own.append((left + w / 2, top + h * 0.9))
        out.append(own)
    return out


def empty_pitch(data: Path, name: str) -> np.ndarray:
    """這一段的背景（沒有人的球場），第一次算好存起來。"""
    file = data / "empty" / f"{name}.png"
    if not file.exists():
        path, at = video_of(data, name)
        cap, some = cv2.VideoCapture(str(path)), []
        cap.set(cv2.CAP_PROP_POS_FRAMES, at)
        for i in range(PART):
            if not cap.grab():
                break
            if i % 50 == 25:
                some.append(cap.retrieve()[1])
        cap.release()
        file.parent.mkdir(parents=True, exist_ok=True)
        tmp = file.with_suffix(f".{os.getpid()}.png")
        cv2.imwrite(str(tmp), background(some))
        tmp.replace(file)
    return cv2.imread(str(file))


def hard_spots(data: Path) -> dict[str, list[list[float]]]:
    """考試時認錯的地方（襪子、鞋子、白線…）：{影片: [[第幾格, x, y], …]}，下一輪多看幾次。"""
    try:
        return json.loads((data / "hard.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


class Crops(IterableDataset):
    """一直從隨機的影片、隨機的時間拿連續 3 格，切成小塊（一半有球，一半沒有），打散後交出去。"""

    def __init__(self, data: Path, names: list[str], pool: int = 700):
        self.data, self.names, self.pool = data, [n for n in names if "@" not in n], pool
        self.own = [n for n in names if "@" in n]

    def __iter__(self):
        me = get_worker_info()
        seed = torch.initial_seed() % 2 ** 32 if me else 0
        rng, nrng = random.Random(seed), np.random.default_rng(seed)
        cv2.setNumThreads(1)
        pool = []
        while True:
            for item in self._clip(rng, nrng):
                if len(pool) < self.pool:
                    pool.append(item)
                    continue
                k = rng.randrange(len(pool))
                pool[k], item = item, pool[k]
                yield item

    def _clip(self, rng: random.Random, nrng):
        # 自己標的影片少，但球場不一樣：一半的題目從那裡出
        name = rng.choice(self.own if self.own and (not self.names or rng.random() < 0.5) else self.names)
        path, at = video_of(self.data, name)
        where, feet = notes(self.data, name)
        empty, hard = empty_pitch(self.data, name), hard_spots(self.data).get(name, [])
        # 每條自己只用 2 條執行緒解影片：不然 8 條 × 16 條搶同一顆 CPU，記憶體也會被吃光
        cap = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 2])
        first, odd = rng.choice((0, KEYFRAME, 2 * KEYFRAME)), rng.randrange(2)       # 從關鍵格開始讀：跳到中間要先解前面兩百多格
        if at and rng.random() < 0.5 or not any(where[first:first + KEYFRAME]):
            first = max(0, rng.choice([i for i, b in enumerate(where) if b]) - KEYFRAME // 2)     # 自己標的有很多格不知道球在哪：挑有標的附近
        cap.set(cv2.CAP_PROP_POS_FRAMES, at + first)
        gap, kept = rng.choice((1, 2, 2)), []                # 分析時每秒 12.5 格 = 隔 2 格
        for i in range(first, min(first + KEYFRAME, len(where))):
            ok, img = cap.read()
            if not ok:
                break
            kept = (kept + [img])[-(2 * gap + 1):]
            mid = i - gap
            if len(kept) < 2 * gap + 1 or i % 2 != odd:
                continue
            wrong = [(x, y) for i0, x, y in hard if abs(i0 - mid) <= 12]
            for want in (True, False) * (10 if where[mid] and at_feet(where[mid], feet[mid]) else 3):      # 腳邊、人堆裡的最常認錯，多練
                item = self._cut([kept[0], kept[gap], kept[-1], empty], where[mid], wrong if wrong and rng.random() < 0.4 else feet[mid], want, rng, nrng)
                if item:
                    yield item
        cap.release()

    def _cut(self, frames, ball, feet, want: bool, rng: random.Random, nrng):
        H, W = frames[1].shape[:2]
        wide = 6500 / W                                     # 別的影片沒那麼寬：縮放的範圍照寬度換算，球的大小才差不多
        if ball is None:                                    # 這一格沒標球：不知道有沒有，不能當「沒有球」教它
            return None
        s = math.exp(rng.uniform(math.log(SCALE[0] * wide), math.log(SCALE[1] * wide)))
        s = max(s, SMALLEST / ball[2])
        side = int(round(CROP / s))
        if side >= H:
            side, s = H, CROP / H
        if want:
            m = 0.06 * side
            x0, y0 = ball[0] - rng.uniform(m, side - m), ball[1] - rng.uniform(m, side - m)
        elif feet and rng.random() < 0.75:
            x, y = rng.choice(feet)
            x0, y0 = x - rng.uniform(0.1, 0.9) * side, y - rng.uniform(0.1, 0.9) * side
        else:
            x0, y0 = rng.uniform(0, W - side), rng.uniform(0.35 * H, H - side) if wide < 1.2 and 0.35 * H < H - side else rng.uniform(0, H - side)
        x0, y0 = int(min(max(0, x0), W - side)), int(min(max(0, y0), H - side))
        crop = [cv2.resize(f[y0:y0 + side, x0:x0 + side], (CROP, CROP), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR) for f in frames]
        if rng.random() < 0.1:
            crop[3] = crop[1]                               # 有時候沒有背景可用：不能只靠它
        x, y, d = (ball[0] - x0) * s, (ball[1] - y0) * s, ball[2] * s
        inside = 0 <= x < CROP and 0 <= y < CROP
        if rng.random() < 0.5:
            crop = [c[:, ::-1] for c in crop]
            x = CROP - 1 - x
        crop = self._light(crop, rng, nrng)
        return stack(crop), np.array([x, y, d, 1.0 if inside else 0.0], np.float32)

    @staticmethod
    def _light(crop, rng: random.Random, nrng):
        """亮度、對比、顏色、雜訊、壓縮：別的球場、別的天氣也要認得。三格用同一套，才不會變成「假的在動」。"""
        all_of = rng.uniform(0.65, 1.55)
        gain = np.array([all_of * rng.uniform(0.9, 1.1) for _ in range(3)])
        shift, power = rng.uniform(-18, 18), math.exp(rng.uniform(-0.35, 0.35))
        x = np.clip(np.arange(256)[:, None] / 255.0, 0, 1) ** power * 255.0 * gain + shift
        lut = np.clip(x, 0, 255).astype(np.uint8)[:, None]
        crop = [cv2.LUT(np.ascontiguousarray(c), lut) for c in crop]
        if rng.random() < 0.3:
            k = rng.uniform(0.3, 0.9)
            crop = [cv2.GaussianBlur(c, (3, 3), k) for c in crop]
        if rng.random() < 0.4:
            n = rng.uniform(1, 7)
            crop = [np.clip(c + nrng.normal(0, n, c.shape[:2] + (1,)), 0, 255).astype(np.uint8) for c in crop]
        if rng.random() < 0.4:
            q = [cv2.IMWRITE_JPEG_QUALITY, rng.randrange(45, 95)]
            crop = [cv2.imdecode(cv2.imencode(".jpg", c, q)[1], cv2.IMREAD_COLOR) for c in crop]
        return crop


def target(where: torch.Tensor, side: int) -> torch.Tensor:
    """答案圖：球的中心是 1，往外變淡（球越大圈越大）。"""
    n = side // STRIDE
    g = torch.arange(n, device=where.device, dtype=torch.float32) * STRIDE + 0.5
    x, y, d, has = where.T[:, :, None, None]
    s = (d * 0.35).clamp(min=2.0)
    return (torch.exp(-((g[None, None, :] - x) ** 2 + (g[None, :, None] - y) ** 2) / (2 * s ** 2)) * has)[:, None]


def loss_of(logit: torch.Tensor, want: torch.Tensor, has: torch.Tensor) -> torch.Tensor:
    """CenterNet 的 focal loss：球只佔幾個像素，大片草地不能把它淹掉；球旁邊畫亮一點不太罰。"""
    p = logit.float().sigmoid().clamp(1e-5, 1 - 1e-5)
    best = want.amax((2, 3), keepdim=True)
    hit = (want >= best * 0.98) & (want > 0.5)
    pos = -torch.log(p) * (1 - p) ** HARD_ALPHA * hit
    neg = -torch.log(1 - p) * p ** HARD_ALPHA * (1 - want) ** HARD_BETA * ~hit
    return (pos.sum() + neg.sum()) / has.sum().clamp(min=1)


# ---------- 考試：沒看過的影片，整張畫面 ----------

@torch.no_grad()
def score(model: BallNet, data: Path, names: list[str], device: str, every: int, width: int = 4096, mistakes: dict | None = None) -> dict[str, float]:
    """整張畫面縮到我們影片的寬度，每隔 every 格考一題。

    found：信心最高的點就是球；close：同樣，但只算球在人腳邊的那幾題；shown：信心 ≥ 0.3 的點裡有球；wrong：每張圖有幾個信心 ≥ 0.3、但不是球的點。
    """
    model.eval()
    n = found = shown = wrong = hard = close = 0
    for name in names:
        empty = empty_pitch(data, name)
        path, at = video_of(data, name)
        (where, feet), cap = notes(data, name), cv2.VideoCapture(str(path))
        cap.set(cv2.CAP_PROP_POS_FRAMES, at)
        kept: list[np.ndarray] = []
        for i in range(len(where)):
            need = any((i + k) % every == 0 for k in range(-4, 5))
            if not (cap.read() if need else (cap.grab(), None))[0]:
                break
            if not need:
                kept = []
                continue
            img = cap.retrieve()[1]
            s = width / img.shape[1]
            kept = (kept + [img if s == 1 else cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)])[-5:]
            ball = where[i - 2] if i >= 4 else None
            if len(kept) < 5 or (i - 2) % every or ball is None:
                continue
            H, W = (v // 16 * 16 for v in kept[0].shape[:2])
            x = torch.from_numpy(stack([kept[0], kept[2], kept[4], cv2.resize(empty, kept[0].shape[1::-1], interpolation=cv2.INTER_AREA)])[None, :, :H, :W]).to(device)
            with torch.autocast(device, enabled=device == "cuda"):
                heat = model(ready(x)).float().sigmoid()
            got = peaks(heat, 0.1)[0]
            near = [math.hypot(px - ball[0] * s, py - ball[1] * s) <= max(6.0, ball[2] * s) for px, py, _ in got]
            n += 1
            found += bool(near and near[0])
            if at_feet(ball, feet[i - 2]):
                hard += 1
                close += bool(near and near[0])
            shown += any(ok and c >= 0.3 for ok, (_, _, c) in zip(near, got))
            if mistakes is not None:
                mistakes.setdefault(name, []).extend([i - 2, px / s, py / s] for ok, (px, py, c) in zip(near, got) if not ok and c >= 0.15)
            wrong += sum(not ok and c >= 0.3 for ok, (_, _, c) in zip(near, got))
        cap.release()
    model.train()
    n = max(1, n)
    return {"n": n, "found": found / n, "shown": shown / n, "wrong": wrong / n, "hard": hard, "close": close / max(1, hard)}


# ---------- 訓練 ----------

def _stay_awake() -> None:
    """Windows：訓練的時候不要睡著（只在這個程式跑的時候有效，不改設定）。"""
    if os.name == "nt":
        import ctypes
        ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001)


def train(data: Path, hours: float, batch: int, workers: int, steps: int, check: int, start: Path | None = None) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    _stay_awake()
    names, unseen, _ = split(data)
    own = more(data)
    quiz, own = own[::6], [n for k, n in enumerate(own) if k % 6]          # 自己標的：每 6 段留 1 段當小考
    names, speed = names + own, 6e-4 if start else 1.5e-3                  # 接著上一版練：步伐小一點，才不會把會的忘掉
    torch.backends.cudnn.benchmark = True
    model = BallNet().to(device)
    slow = BallNet().to(device)                              # 最近幾千步的平均，比較穩；存這一個
    opt = torch.optim.AdamW(model.parameters(), lr=speed, weight_decay=1e-4)
    scaler = torch.amp.GradScaler(device, enabled=device == "cuda")
    step, best, used = 0, -1.0, 0.0
    if (data / "last.pt").exists():
        d = torch.load(data / "last.pt", map_location=device, weights_only=True)
        model.load_state_dict(d["model"]); slow.load_state_dict(d["slow"]); opt.load_state_dict(d["opt"]); scaler.load_state_dict(d["scaler"])
        step, best, used = d["step"], d["best"], d["used"]
        print(f"接著第 {step} 步練")
    else:
        if start:
            model.load_state_dict(torch.load(start, map_location=device, weights_only=True)["slow"])
        slow.load_state_dict(model.state_dict())
    torch.manual_seed(step + 1)
    for name in names + unseen + quiz:                              # 背景先一段一段算好，才開很多條一起讀影片（一起算會把記憶體吃光）
        empty_pitch(data, name)
    loading = {"num_workers": workers, "persistent_workers": True, "prefetch_factor": 4} if workers else {}
    load = iter(DataLoader(Crops(data, names), batch_size=batch, pin_memory=device == "cuda", **loading))
    print(f"{device}：練 {len(names)} 段（其中自己標的 {len(own)} 段）、小考 {len(unseen) + len(quiz)} 段，最多 {hours} 小時", flush=True)
    began, last, total, since = time.time(), time.time(), 0.0, 0
    while True:
        spent = used + time.time() - began
        part = max(spent / (hours * 3600), step / steps if steps else 0)      # 練到幾成了：學習的步伐越來越小
        done = part >= 1
        if since >= check or (done and since):
            r = score(slow, data, unseen, device, every=20)
            if quiz:                                        # 兩邊的平均：只會一個球場的不算好
                q = score(slow, data, quiz, device, every=8)
                r = {"n": r["n"] + q["n"]} | {k: (r[k] + q[k]) / 2 for k in ("found", "shown", "wrong", "close")}
            good = (r["found"] + r["close"]) / 2 - 0.05 * min(r["wrong"], 4)
            missed = hard_spots(data)                       # 拿幾段練習題也考一次，認錯的地方下一輪多練
            fresh: dict[str, list[list[float]]] = {}
            again = random.Random(step).sample(names[:len(names) - len(own)], min(4 if own else 8, len(names) - len(own)))
            score(slow, data, again, device, every=25, mistakes=fresh)
            score(slow, data, random.Random(step).sample(own, min(6, len(own))), device, every=12, mistakes=fresh)
            (data / "hard.json").write_text(json.dumps(missed | fresh), encoding="utf-8")
            line = [step, round(spent / 60, 1), round(total / since, 4), round(since * batch / (time.time() - last), 1), *(round(r[k], 4) for k in ("found", "shown", "wrong", "close"))]
            print("步 {}　{} 分　loss {}　每秒 {} 塊　找到 {}　看得到 {}　認錯 {}　腳邊找到 {}".format(*line), flush=True)
            with (data / "log.csv").open("a", encoding="utf-8") as f:
                f.write(",".join(map(str, line)) + "\n")
            if good > best:
                best = good
                torch.save({"slow": slow.state_dict(), "step": step, "score": r}, data / "ball_net.pt")
            tmp = data / "last.tmp"
            torch.save({"model": model.state_dict(), "slow": slow.state_dict(), "opt": opt.state_dict(), "scaler": scaler.state_dict(),
                        "step": step, "best": best, "used": used + time.time() - began}, tmp)
            tmp.replace(data / "last.pt")
            total, since, last = 0.0, 0, time.time()
        if done:
            break
        for g in opt.param_groups:
            g["lr"] = speed * min(1.0, (step + 1) / 500) * (0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * min(1.0, part))))
        img, where = (t.to(device, non_blocking=True) for t in next(load))
        with torch.autocast(device, enabled=device == "cuda"):
            out = model(ready(img))
        loss = loss_of(out, target(where, img.shape[-1]), where[:, 3])
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward()
        scaler.unscale_(opt)
        torch.nn.utils.clip_grad_norm_(model.parameters(), 5.0)
        scaler.step(opt)
        scaler.update()
        with torch.no_grad():
            k = min(0.999, (step + 1) / (step + 50))
            for a, b in zip(slow.state_dict().values(), model.state_dict().values()):
                a.lerp_(b, 1 - k) if a.dtype.is_floating_point else a.copy_(b)
        step += 1
        since += 1
        total += float(loss.detach())


def test(data: Path) -> None:
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = BallNet().to(device)
    model.load_state_dict(torch.load(data / "ball_net.pt", map_location=device, weights_only=True)["slow"])
    for what, names, every in (("同一個球場、沒練過的", split(data)[2], 10), ("別的球場、只拿來考的", more(data, exam=True), 2)):
        if names:
            r = score(model, data, names, device, every=every)
            print(f"{what} {r['n']} 張：最亮的點就是球 {r['found']:.1%}，看得到球 {r['shown']:.1%}，每張認錯 {r['wrong']:.2f} 個；球在腳邊的 {r['hard']} 張找到 {r['close']:.1%}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=("get", "label", "train", "test"))
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--hours", type=float, default=6.0)
    ap.add_argument("--batch", type=int, default=48)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--steps", type=int, default=0, help="最多練幾步（0 = 只看時間）")
    ap.add_argument("--check", type=int, default=2000, help="每幾步考一次試")
    ap.add_argument("--video", type=Path, help="label：要標哪一支影片")
    ap.add_argument("--exam", action="store_true", help="label：這支不拿來練，只拿來考")
    ap.add_argument("--yolo", default="yolo11s.pt", help="label：YOLO 的權重檔")
    ap.add_argument("--net", type=Path, help="label：用上一版的 ball_net.pt 標（腳邊的球也標得到）")
    ap.add_argument("--start", type=Path, help="train：從這個 ball_net.pt 接著練")
    a = ap.parse_args()
    if a.what == "get":
        get(a.data)
    elif a.what == "label":
        label(a.data, a.video, a.exam, a.yolo, a.net)
    elif a.what == "train":
        train(a.data, a.hours, a.batch, a.workers, a.steps, a.check, a.start)
    else:
        test(a.data)
