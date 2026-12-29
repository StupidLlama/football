"""YOLO 辨識＋ByteTrack 追蹤（Tools shell，v3.1）。只負責「每一格有誰、在哪裡、穿什麼顏色」，
整理和分隊交給 domain/tracking.py。

用 Ultralytics（AGPL-3.0，跟 repo 一樣）。Colab 免費 GPU（T4）一場 90 分鐘、每秒 5 格大約 15–30 分鐘；
沒有 GPU 也能跑，只是慢很多（筆電上一場要好幾個小時）。
每一格的結果另外存成 CSV（放在影片旁邊、也就是使用者自己的 Drive），v3.2 算跑動距離會再用到。
"""
import csv
from pathlib import Path
from queue import Full, Queue
from threading import Event, Thread
from typing import Callable, Iterator

import numpy as np

from domain.tracking import BALL, PLAYER, Detection
from infra.video.quality import probe

COCO_PERSON, COCO_BALL = 0, 32
CSV_FIELDS = ("t", "track", "kind", "x", "y", "w", "h", "conf", "r", "g", "b", "look", "emb", "num")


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


def tracker_file(name: str) -> str:
    """config/ 裡有這個檔就用它（我們調過的 ByteTrack 設定），沒有就交給 Ultralytics 用內建的（bytetrack.yaml）。"""
    mine = CONFIG_DIR / name
    return str(mine) if mine.is_file() else name


def read_ahead(path: str, stride: int, keep: int = 6) -> Iterator[tuple[int, np.ndarray]]:
    """每 stride 格拿一格：(第幾格, 畫面)。另一條執行緒先把後面幾格解開放著，顯示卡就不用等影片（v3.3，省雲端的錢）。"""
    import cv2
    ready: Queue = Queue(maxsize=keep)
    stop = Event()

    def put(item) -> None:
        while not stop.is_set():
            try:
                return ready.put(item, timeout=0.5)
            except Full:
                pass

    def work() -> None:
        cap = cv2.VideoCapture(path)
        try:
            i = 0
            while not stop.is_set() and cap.grab():
                if i % stride == 0:
                    ok, img = cap.retrieve()
                    if ok and img is not None:
                        put((i, img))
                i += 1
            put(None)
        except Exception as e:  # noqa: BLE001            # 錯誤要傳回主程式，不然它會一直等
            put(e)
        finally:
            cap.release()

    thread = Thread(target=work, daemon=True)
    thread.start()
    try:
        while (item := ready.get()) is not None:
            if isinstance(item, Exception):
                raise item
            yield item
    finally:
        stop.set()                                        # 提早結束（取消、時間到）：叫那條執行緒停下來
        thread.join(timeout=5)


def track(path: str, sample_fps: float, model: str = "yolo11s.pt", imgsz: int = 1280, conf: float = 0.25,
          on_progress: Callable[[float], None] | None = None, tracker: str = "bytetrack.yaml",
          max_seconds: float | None = None, reid_fps: float = 0, reid_weights: str = "",
          watch: Callable[[float, np.ndarray, list], None] | None = None, people_every: int = 1,
          fix: Callable[[np.ndarray], np.ndarray] | None = None, numbers: bool = False) -> Iterator[Detection]:
    """跑整支影片（或只跑前 max_seconds 秒），一個一個吐出框。on_progress(看到第幾秒)。
    v3.1.2：reid_fps > 0 時，每秒 reid_fps 格幫每個球員算 re-ID 指紋（infra/video/reid.py）；模型載不起來就不算，照常追蹤。
    v3.3：watch(第幾秒, 原始畫面, 這一格的人) 每一格叫一次，給 infra/video/ball.py 找球用，影片不用再讀一次。
    people_every：每幾格才找一次人（球飛得快，每格都要看；人跑得慢，隔一格就夠）。沒找人的那幾格，watch 拿到空的名單。
    fix：每一格先改過再看（v3.4：很暗的影片先調亮，quality.bright）。
    numbers：順便讀近的人的球衣號碼（infra/video/numbers.py）；讀不了就不讀，照常追蹤。
    tracker = ""：只找人、不編號（track 都是 -1），編號交給 infra/video/follow.py。"""
    from ultralytics import YOLO   # 很大的套件：只有真的要追蹤才 import

    info = probe(path)
    stride = max(1, round(info.fps / sample_fps)) if info.fps else 1
    reid, every = None, 0
    if reid_fps > 0:
        try:
            from infra.video.reid import DEFAULT_WEIGHTS, Reid, quantize
            reid = Reid(reid_weights or DEFAULT_WEIGHTS)
            every = max(1, round(sample_fps / people_every / reid_fps))
        except Exception as e:  # noqa: BLE001
            print(f"（re-ID 模型載不起來：{type(e).__name__} {e}；這次只用顏色接）")
    reader = None
    if numbers:
        try:
            from infra.video.numbers import NumberReader
            reader = NumberReader()
        except Exception as e:  # noqa: BLE001
            print(f"（球衣號碼讀不了：{type(e).__name__}，不影響追蹤）")
    yolo, how = YOLO(model), {"imgsz": imgsz, "conf": conf, "classes": [COCO_PERSON, COCO_BALL], "verbose": False}
    find = (lambda img: yolo.track(img, persist=True, tracker=tracker_file(tracker), **how)[0]) if tracker else (lambda img: yolo.predict(img, **how)[0])
    for i, (frame, img) in enumerate(read_ahead(path, stride)):
        t = round(frame / info.fps, 2) if info.fps else float(frame)
        if max_seconds is not None and t > max_seconds:
            break
        if fix:
            img = fix(img)
        if i % people_every:
            if watch:
                watch(t, img, [])
            continue
        r = find(img)
        boxes = r.boxes
        if watch:
            found = zip(boxes.cls.tolist(), boxes.conf.tolist(), boxes.xywhn.tolist()) if boxes is not None else ()
            watch(t, r.orig_img, [b for c, p, b in found if int(c) == COCO_PERSON and p >= 0.4])
        if boxes is not None and len(boxes):
            xywhn = boxes.xywhn.tolist()
            classes = boxes.cls.tolist()
            confs = boxes.conf.tolist()
            ids = boxes.id.tolist() if boxes.id is not None else [-1] * len(xywhn)
            embs: list = [None] * len(xywhn)
            if reid is not None and i // people_every % every == 0:
                people = [k for k, c in enumerate(classes) if int(c) != COCO_BALL]
                for k, v in zip(people, reid.embed(r.orig_img, [tuple(xywhn[k]) for k in people])):
                    embs[k] = quantize(v) if v is not None else None
            nums = [""] * len(xywhn)
            if reader:
                people = [k for k, c in enumerate(classes) if int(c) != COCO_BALL]
                for k, v in zip(people, reader.read(r.orig_img, [tuple(xywhn[k]) for k in people])):
                    nums[k] = v
            for (x, y, w, h), c, p, tid, emb, num in zip(xywhn, classes, confs, ids, embs, nums):
                kind = BALL if int(c) == COCO_BALL else PLAYER
                color = shirt_color(r.orig_img, x, y, w, h) if kind == PLAYER else None
                shape = look(r.orig_img, x, y, w, h) if kind == PLAYER else None
                yield Detection(t, int(tid), kind, round(x, 4), round(y, 4), round(w, 4), round(h, 4), round(p, 3), color,
                                shape, emb, num)
        if on_progress:
            on_progress(t)


def write_csv(path: str | Path, detections: list[Detection], slim: bool = False) -> Path:
    """slim：只留網站用得到的（上衣的顏色、不要指紋）。整場 90 分鐘從大約 280 MB 變 110 MB，上傳、下載、打開都快很多。"""
    from infra.video.reid import pack
    path = Path(path)
    with path.open("w", newline="", encoding="utf-8") as f:
        out = csv.writer(f)
        out.writerow(CSV_FIELDS)
        for d in detections:
            r, g, b = d.color or ("", "", "")
            out.writerow((d.t, d.track, d.kind, d.x, d.y, d.w, d.h, d.conf, r, g, b, " ".join(map(str, (d.look or ())[:3 if slim else None])),
                          "" if slim else pack(d.emb), d.num))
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
                                  unpack(row.get("emb") or ""), row.get("num") or ""))   # v3.1.1 以前的檔沒有指紋
    return rows
