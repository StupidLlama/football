"""YOLO 辨識＋ByteTrack 追蹤（Tools shell，v3.1）。只負責「每一格有誰、在哪裡、穿什麼顏色」，
整理和分隊交給 domain/tracking.py。

用 Ultralytics（AGPL-3.0，跟 repo 一樣）。Colab 免費 GPU（T4）一場 90 分鐘、每秒 5 格大約 15–30 分鐘；
沒有 GPU 也能跑，只是慢很多（筆電上一場要好幾個小時）。
每一格的結果另外存成 CSV（放在影片旁邊、也就是使用者自己的 Drive），v3.2 算跑動距離會再用到。
"""
import csv
from pathlib import Path
from typing import Callable, Iterator

import numpy as np

from domain.tracking import BALL, PLAYER, Detection
from infra.video.quality import probe

COCO_PERSON, COCO_BALL = 0, 32
CSV_FIELDS = ("t", "track", "kind", "x", "y", "w", "h", "conf", "r", "g", "b")


def shirt_color(img: np.ndarray, x: float, y: float, w: float, h: float) -> tuple[int, int, int] | None:
    """框的上半身中間那一塊的顏色中位數（RGB）。x, y, w, h 是畫面比例、框的中心點。"""
    H, W = img.shape[:2]
    x0, x1 = int((x - w / 4) * W), int((x + w / 4) * W)
    y0, y1 = int((y - h / 2 + h * 0.15) * H), int((y - h / 2 + h * 0.5) * H)
    crop = img[max(0, y0):max(0, y1), max(0, x0):max(0, x1)]
    if crop.size == 0:
        return None
    b, g, r = (int(v) for v in np.median(crop.reshape(-1, 3), axis=0))
    return (r, g, b)


CONFIG_DIR = Path(__file__).resolve().parents[2] / "config"


def tracker_file(name: str) -> str:
    """config/ 裡有這個檔就用它（我們調過的 ByteTrack 設定），沒有就交給 Ultralytics 用內建的（bytetrack.yaml）。"""
    mine = CONFIG_DIR / name
    return str(mine) if mine.is_file() else name


def track(path: str, sample_fps: float, model: str = "yolo11s.pt", imgsz: int = 1280, conf: float = 0.25,
          on_progress: Callable[[float], None] | None = None, tracker: str = "bytetrack.yaml",
          max_seconds: float | None = None) -> Iterator[Detection]:
    """跑整支影片（或只跑前 max_seconds 秒），一個一個吐出框。on_progress(看到第幾秒)。"""
    from ultralytics import YOLO   # 很大的套件：只有真的要追蹤才 import

    info = probe(path)
    stride = max(1, round(info.fps / sample_fps)) if info.fps else 1
    results = YOLO(model).track(source=path, stream=True, persist=True, tracker=tracker_file(tracker), imgsz=imgsz,
                                conf=conf, classes=[COCO_PERSON, COCO_BALL], vid_stride=stride, verbose=False)
    for i, r in enumerate(results):
        t = round(i * stride / info.fps, 2) if info.fps else float(i)
        if max_seconds is not None and t > max_seconds:
            break
        boxes = r.boxes
        if boxes is not None and len(boxes):
            xywhn = boxes.xywhn.tolist()
            classes = boxes.cls.tolist()
            confs = boxes.conf.tolist()
            ids = boxes.id.tolist() if boxes.id is not None else [-1] * len(xywhn)
            for (x, y, w, h), c, p, tid in zip(xywhn, classes, confs, ids):
                kind = BALL if int(c) == COCO_BALL else PLAYER
                color = shirt_color(r.orig_img, x, y, w, h) if kind == PLAYER else None
                yield Detection(t, int(tid), kind, round(x, 4), round(y, 4), round(w, 4), round(h, 4), round(p, 3), color)
        if on_progress:
            on_progress(t)


def write_csv(path: str | Path, detections: list[Detection]) -> Path:
    path = Path(path)
    with path.open("w", newline="", encoding="utf-8") as f:
        out = csv.writer(f)
        out.writerow(CSV_FIELDS)
        for d in detections:
            r, g, b = d.color or ("", "", "")
            out.writerow((d.t, d.track, d.kind, d.x, d.y, d.w, d.h, d.conf, r, g, b))
    return path


def read_csv(path: str | Path) -> list[Detection]:
    rows = []
    with Path(path).open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            color = (int(row["r"]), int(row["g"]), int(row["b"])) if row["r"] else None
            rows.append(Detection(float(row["t"]), int(row["track"]), row["kind"], float(row["x"]), float(row["y"]),
                                  float(row["w"]), float(row["h"]), float(row["conf"]), color))
    return rows
