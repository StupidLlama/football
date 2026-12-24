"""追蹤編號的小圖（Tools shell，v3.1.2）：照 domain/snapshots.py 挑好的格子，切出整個人、縮成 64×106 的 JPEG。

小圖用 report_video_job 送到網站（只有球隊管理員看得到、30 天後刪掉）；故意做得很小：
看得出球衣、身材、姿勢，臉看不清楚（使用者 2026-12-24 決定）。
"""
import base64
from pathlib import Path

import numpy as np

from domain.tracking import Detection

THUMB_W, THUMB_H = 64, 106          # 跟網站的 <img> 一樣大；改的話 0019 的大小上限也要看一下
MAX_B64 = 8000                      # 0019 video_track_thumbs.jpeg 的上限


def crop_person(frame: np.ndarray, d: Detection, size: tuple[int, int] = (THUMB_W, THUMB_H)) -> np.ndarray:
    """以框為中心切出整個人（上下多留一點），縮成 size（寬、高）。frame 是 BGR。"""
    import cv2
    H, W = frame.shape[:2]
    cx, cy, h = d.x * W, d.y * H, d.h * H
    half_h = h * 0.8
    half_w = half_h * size[0] / size[1]
    x0, x1 = int(max(0, cx - half_w)), int(min(W, cx + half_w))
    y0, y1 = int(max(0, cy - half_h)), int(min(H, cy + half_h))
    crop = frame[y0:y1, x0:x1]
    if crop.size == 0:
        return np.zeros((size[1], size[0], 3), np.uint8)
    return cv2.resize(crop, size, interpolation=cv2.INTER_AREA)


def encode_jpeg(img: np.ndarray) -> str | None:
    """JPEG → base64 文字；太大就降畫質，還是太大就不要。"""
    import cv2
    for q in (80, 65, 50):
        ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, q])
        if ok:
            s = base64.b64encode(buf.tobytes()).decode("ascii")
            if len(s) <= MAX_B64:
                return s
    return None


def read_frames(video: str | Path, times: list[float]) -> dict[float, np.ndarray]:
    """照時間順序只讀需要的那幾格（BGR）。"""
    import cv2
    cap = cv2.VideoCapture(str(video))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    out: dict[float, np.ndarray] = {}
    try:
        for t in sorted(set(times)):
            cap.set(cv2.CAP_PROP_POS_FRAMES, round(t * fps))
            ok, frame = cap.read()
            if ok:
                out[t] = frame
    finally:
        cap.release()
    return out


def make_thumbs(video: str | Path, shots: dict[int, list[Detection]]) -> list[dict]:
    """每個編號的小圖 → [{track_no, idx, t, jpeg}]（idx = 第幾張，時間先後）。"""
    frames = read_frames(video, [d.t for ds in shots.values() for d in ds])
    out: list[dict] = []
    for no in sorted(shots):
        for i, d in enumerate(shots[no]):
            img = frames.get(d.t)
            if img is None:
                continue
            jpeg = encode_jpeg(crop_person(img, d))
            if jpeg:
                out.append({"track_no": no, "idx": i, "t": round(d.t, 1), "jpeg": jpeg})
    return out
