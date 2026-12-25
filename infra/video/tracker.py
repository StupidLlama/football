"""找球員＋編號（Tools shell，v3.1；v3.1.3 拆成兩步）。只負責「每一格有誰、在哪裡、穿什麼顏色」，
整理和分隊交給 domain/tracking.py。

1. find_boxes：YOLO 看影片，把每一格的框存成 <影片>.boxes.csv（使用者自己的 Drive）。慢、要 GPU。
   每 30 秒影片存一次；Colab 斷線的話，下次從斷掉的地方接著跑。跑完的檔下次直接用，不再跑 YOLO。
2. assign_ids：幫框編號（BoT-SORT）。只看框的位置，不看畫面，CPU 幾秒到幾分鐘；換追蹤器、調設定不用重跑第 1 步。

比喻：先把整場每一秒的站位拍下來，再坐下來慢慢連出每個人的跑動路線。

YOLO 用 Ultralytics（AGPL-3.0，跟 repo 一樣）；BoT-SORT 用 roboflow/trackers（Apache-2.0）。
2026-12-24 SoccerTrack 118577 用同一份框比：BoT-SORT 比 ByteTrack 準，也比 Deep-EIoU、Norfair 準（docs/V3_1_3_SETUP.md）。
"""
import csv
import json
from dataclasses import replace
from pathlib import Path
from typing import Callable, Iterator

import numpy as np

from domain.tracking import BALL, PLAYER, Detection
from infra.video.quality import probe

COCO_PERSON, COCO_BALL = 0, 32
CSV_FIELDS = ("t", "track", "kind", "x", "y", "w", "h", "conf", "r", "g", "b", "look", "emb")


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


LOOK_PARTS = ((0.10, 0.45), (0.45, 0.70), (0.70, 1.0))   # 框的高度比例：上衣、褲子、腿（襪子）


def look(img: np.ndarray, x: float, y: float, w: float, h: float) -> tuple[float, ...] | None:
    """長相（v3.1.1）：上衣、褲子、腿三塊各自的平均顏色（Lab，9 個數字），扣掉草地的綠色像素。
    比 shirt_color 多看褲子和襪子，用來分辨同隊的人和接回追丟的片段。img 是 BGR（OpenCV／Ultralytics 的原圖）。"""
    import cv2
    H, W = img.shape[:2]
    x0, x1 = int((x - w / 2) * W), int((x + w / 2) * W)
    y0, y1 = int((y - h / 2) * H), int((y + h / 2) * H)
    crop = img[max(0, y0):max(0, y1), max(0, x0):max(0, x1)]
    if crop.size == 0:
        return None
    crop = cv2.resize(crop, (16, 40), interpolation=cv2.INTER_AREA)[:, 3:13]     # 只看中間，少一點背景
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).astype(np.float32)
    keep = ~((hsv[..., 0] >= 30) & (hsv[..., 0] <= 90) & (hsv[..., 1] > 60))     # 不是草地
    out: list[float] = []
    for a, b in LOOK_PARTS:
        r0, r1 = int(a * 40), int(b * 40)
        m = keep[r0:r1]
        part = lab[r0:r1][m] if m.any() else lab[r0:r1].reshape(-1, 3)
        out.extend(round(float(v), 1) for v in part.mean(axis=0))
    return tuple(out)


CONFIG_DIR = Path(__file__).resolve().parents[2] / "config"
CHUNK_SECONDS = 30      # 每幾秒影片存一次檔


def sampling(video_fps: float, sample_fps: float) -> tuple[int, float]:
    """每幾格看一格、實際每秒看幾格（25 fps 要每秒 10 格 → 每 2 格看一格 = 每秒 12.5 格）。"""
    stride = max(1, round(video_fps / sample_fps)) if video_fps else 1
    return stride, (video_fps or sample_fps) / stride


def detect(path: str, sample_fps: float, model: str = "yolo11s.pt", imgsz: int = 1280, conf: float = 0.25,
           reid_fps: float = 0, reid_weights: str = "", start_s: float = 0.0) -> Iterator[tuple[float, list[Detection]]]:
    """YOLO 一格一格找人和球（還沒編號，track = -1）。回傳 (第幾秒, 那一格的框)；start_s = 從第幾秒之後開始看。
    reid_fps > 0 時，每秒 reid_fps 格幫每個人算 re-ID 指紋（infra/video/reid.py）；模型載不起來就不算。"""
    import cv2
    from ultralytics import YOLO   # 很大的套件：只有真的要找人才 import

    info = probe(path)
    stride, rate = sampling(info.fps, sample_fps)
    reid, every = None, 0
    if reid_fps > 0:
        try:
            from infra.video.reid import DEFAULT_WEIGHTS, Reid, quantize
            reid = Reid(reid_weights or DEFAULT_WEIGHTS)
            every = max(1, round(rate / reid_fps))
        except Exception as e:  # noqa: BLE001
            print(f"（re-ID 模型載不起來：{type(e).__name__} {e}；這次只用顏色接）")
    yolo = YOLO(model)
    cap = cv2.VideoCapture(str(path))
    frame = -1
    try:
        while cap.grab():
            frame += 1
            t = round(frame / info.fps, 2) if info.fps else float(frame)
            if frame % stride or t < start_s:
                continue
            ok, img = cap.retrieve()
            if not ok:
                continue
            boxes = yolo.predict(img, imgsz=imgsz, conf=conf, classes=[COCO_PERSON, COCO_BALL], verbose=False)[0].boxes
            found = list(zip(boxes.xywhn.tolist(), boxes.cls.tolist(), boxes.conf.tolist()))
            embs: list = [None] * len(found)
            if reid is not None and (frame // stride) % every == 0:
                people = [k for k, (_, c, _) in enumerate(found) if int(c) != COCO_BALL]
                for k, v in zip(people, reid.embed(img, [tuple(found[k][0]) for k in people])):
                    embs[k] = quantize(v) if v is not None else None
            out = []
            for ((x, y, w, h), c, p), emb in zip(found, embs):
                person = int(c) != COCO_BALL
                out.append(Detection(t, -1, PLAYER if person else BALL, round(x, 4), round(y, 4), round(w, 4), round(h, 4),
                                     round(p, 3), shirt_color(img, x, y, w, h) if person else None,
                                     look(img, x, y, w, h) if person else None, emb))
            yield t, out
    finally:
        cap.release()


def boxes_path(video: str | Path) -> Path:
    return Path(video).with_suffix(".boxes.csv")


def _settings(video: str | Path, sample_fps: float, model: str, imgsz: int, conf: float) -> dict:
    """這份框是用哪支影片、哪些設定跑的；有一個不一樣就不能沿用。"""
    return {"size": Path(video).stat().st_size, "sample_fps": sample_fps, "model": model, "imgsz": imgsz, "conf": conf}


def _meta(video: str | Path) -> dict:
    try:
        return json.loads(boxes_path(video).with_suffix(".json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def boxes_done(video: str | Path, sample_fps: float, model: str, imgsz: int, conf: float) -> bool:
    """上次已經用同樣的設定把整支影片跑完了（可以直接用，不用 GPU）。"""
    meta = _meta(video)
    return (boxes_path(video).is_file() and meta.get("done") is True
            and meta.get("settings") == _settings(video, sample_fps, model, imgsz, conf))


def _unfinished(path: Path) -> list[Detection]:
    """上次沒跑完的檔：最後一行可能只寫一半、最後一格可能少幾個人，都丟掉。"""
    text = path.read_text(encoding="utf-8")
    path.write_text(text[:text.rfind("\n") + 1], encoding="utf-8", newline="")
    rows = read_csv(path)
    last = max((d.t for d in rows), default=0)
    return [d for d in rows if d.t < last]


def find_boxes(video: str, sample_fps: float, model: str = "yolo11s.pt", imgsz: int = 1280, conf: float = 0.25,
               on_progress: Callable[[float], None] | None = None, reid_fps: float = 0, reid_weights: str = "") -> list[Detection]:
    """整支影片每一格的框。邊跑邊存；跑完過就直接讀檔，跑到一半斷掉就接著跑。"""
    path, mark = boxes_path(video), boxes_path(video).with_suffix(".json")
    settings = _settings(video, sample_fps, model, imgsz, conf)
    if boxes_done(video, sample_fps, model, imgsz, conf):
        return read_csv(path)
    rows: list[Detection] = []
    if path.is_file() and _meta(video).get("settings") == settings:
        rows = _unfinished(path)
    start = max((d.t for d in rows), default=-1.0)
    if rows:
        print(f"\n上次跑到第 {start:.0f} 秒，接著跑")
    can_save = True

    def save(more: list[Detection], done: bool, append: bool = True) -> None:
        """存檔失敗（例如 Drive 滿了）只提醒一次，分析繼續，只是斷線就不能接著跑。"""
        nonlocal can_save
        if not can_save:
            return
        try:
            write_csv(path, more, append=append)
            mark.write_text(json.dumps({"settings": settings, "done": done}), encoding="utf-8")
        except OSError as e:
            can_save = False
            print(f"\n（{path.name} 存不了：{type(e).__name__}，分析繼續；斷線的話要從頭跑）")

    save(rows, False, append=False)
    new: list[Detection] = []
    saved = start
    for t, found in detect(video, sample_fps, model, imgsz, conf, reid_fps, reid_weights, start_s=start + 0.005):
        new += found
        if t - saved >= CHUNK_SECONDS:
            save(new, False)
            rows, new, saved = rows + new, [], t
        if on_progress:
            on_progress(t)
    save(new, True)
    return rows + new


def assign_ids(boxes: list[Detection], rate: float, width: int, height: int, tracker: str = "botsort",
               start_conf: float = 0.4, high_conf: float = 0.25) -> list[Detection]:
    """幫每個人的框編號，回傳有編號的人（沒編到的 = 沒把握，丟掉）和全部的球。rate = 實際每秒看幾格（sampling）。
    tracker："botsort"，或 config/ 裡的 ByteTrack 設定檔（bytetrack_potato.yaml，比較用）。"""
    frames: dict[int, list[Detection]] = {}
    for d in boxes:
        if d.kind == PLAYER:
            frames.setdefault(round(d.t * rate), []).append(d)
    step = _botsort(rate, start_conf, high_conf) if tracker == "botsort" else _bytetrack(tracker, width, height)
    out = [d for d in boxes if d.kind != PLAYER]
    for f in range(max(frames, default=-1) + 1):      # 沒有人的格也要走一步，追蹤器才知道時間過去了
        here = frames.get(f, [])
        xyxy = np.array([((d.x - d.w / 2) * width, (d.y - d.h / 2) * height, (d.x + d.w / 2) * width, (d.y + d.h / 2) * height)
                         for d in here], dtype=np.float32).reshape(-1, 4)
        for i, tid in step(xyxy, np.array([d.conf for d in here], dtype=np.float32)):
            out.append(replace(here[i], track=tid))
    return sorted(out, key=lambda d: d.t)


def _botsort(rate: float, start_conf: float, high_conf: float):
    """roboflow/trackers 的 BoT-SORT。攝影機固定，不用算鏡頭移動（enable_cmc=False）。"""
    import supervision as sv
    from trackers import BoTSORTTracker
    bot = BoTSORTTracker(frame_rate=rate, enable_cmc=False, track_activation_threshold=start_conf,
                         high_conf_det_threshold=high_conf)

    def step(xyxy, conf):
        n = len(xyxy)
        got = bot.update(sv.Detections(xyxy=xyxy, confidence=conf, class_id=np.zeros(n, dtype=int), data={"i": np.arange(n)}))
        return [(int(i), int(t)) for i, t in zip(got.data.get("i", []), got.tracker_id if len(got) else []) if t >= 0]
    return step


def _bytetrack(name: str, width: int, height: int):
    """Ultralytics 的 ByteTrack（v3.1–v3.1.2 用的），留著當比較的基準。"""
    from types import SimpleNamespace

    import yaml
    from ultralytics.engine.results import Boxes
    from ultralytics.trackers.byte_tracker import BYTETracker
    byte = BYTETracker(SimpleNamespace(**yaml.safe_load((CONFIG_DIR / name).read_text(encoding="utf-8"))))

    def step(xyxy, conf):
        rows = np.concatenate([xyxy, conf[:, None], np.zeros((len(conf), 1), dtype=np.float32)], axis=1)
        return [(int(r[7]), int(r[4])) for r in byte.update(Boxes(rows, (height, width)), None)]
    return step


def write_csv(path: str | Path, detections: list[Detection], append: bool = False) -> Path:
    from infra.video.reid import pack
    path = Path(path)
    with path.open("a" if append else "w", newline="", encoding="utf-8") as f:
        out = csv.writer(f)
        if not append:
            out.writerow(CSV_FIELDS)
        for d in detections:
            r, g, b = d.color or ("", "", "")
            out.writerow((d.t, d.track, d.kind, d.x, d.y, d.w, d.h, d.conf, r, g, b, " ".join(map(str, d.look or ())),
                          pack(d.emb)))
    return path


def read_csv(path: str | Path) -> list[Detection]:
    from infra.video.reid import unpack
    rows = []
    with Path(path).open(encoding="utf-8") as f:
        for row in csv.DictReader(f):
            color = (int(row["r"]), int(row["g"]), int(row["b"])) if row["r"] else None
            shape = tuple(float(v) for v in row["look"].split()) if row.get("look") else None   # v3.1 的檔沒有這欄
            rows.append(Detection(float(row["t"]), int(row["track"]), row["kind"], float(row["x"]), float(row["y"]),
                                  float(row["w"]), float(row["h"]), float(row["conf"]), color, shape,
                                  unpack(row.get("emb") or "")))   # v3.1.1 以前的檔沒有指紋
    return rows
