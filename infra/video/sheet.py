"""球員對照圖（Tools shell，v3.1.2）：每個追蹤編號截幾張小圖，拼成一張 JPG 存在影片旁邊（使用者自己的 Drive）。

圖不送到網站、不進資料庫：球隊管理員打開這張圖，對照網站上的編號分球員。
挑哪幾格在 domain/snapshots.py。
"""
from pathlib import Path

import numpy as np

from domain.tracking import Detection

CELL_W, CELL_H, LABEL_H, COLS = 96, 160, 26, 4       # 一張小圖的大小；一列放幾個編號


def _clock(t: float) -> str:
    s = int(t)
    return f"{s // 60}:{s % 60:02d}"


def _crop(frame: np.ndarray, d: Detection) -> np.ndarray:
    import cv2
    H, W = frame.shape[:2]
    cx, cy, h = d.x * W, d.y * H, d.h * H
    half_h, half_w = h * 0.8, h * 0.48                   # 留一點邊，跟小圖一樣 3:5
    x0, x1 = int(max(0, cx - half_w)), int(min(W, cx + half_w))
    y0, y1 = int(max(0, cy - half_h)), int(min(H, cy + half_h))
    crop = frame[y0:y1, x0:x1]
    if crop.size == 0:
        return np.zeros((CELL_H, CELL_W, 3), np.uint8)
    return cv2.resize(crop, (CELL_W, CELL_H), interpolation=cv2.INTER_CUBIC)


def read_frames(video: str | Path, times: list[float]) -> dict[float, np.ndarray]:
    """照時間順序讀需要的那幾格（BGR）。"""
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


def make_sheet(video: str | Path, shots: dict[int, list[Detection]], out: str | Path) -> Path | None:
    """拼成一張對照圖：每格是一個編號（左上寫編號，下面寫每張小圖的時間），編號小的在前面。"""
    import cv2
    if not shots:
        return None
    frames = read_frames(video, [d.t for ds in shots.values() for d in ds])
    per = max(len(ds) for ds in shots.values())
    block_w, block_h = per * CELL_W + 12, CELL_H + LABEL_H + 12
    nos = sorted(shots)
    rows = (len(nos) + COLS - 1) // COLS
    sheet = np.full((rows * block_h + 8, COLS * block_w + 8, 3), (32, 18, 11), np.uint8)   # 網站的深藍底 #0B1220
    for i, no in enumerate(nos):
        ox, oy = 8 + (i % COLS) * block_w, 8 + (i // COLS) * block_h
        for j, d in enumerate(shots[no]):
            img = frames.get(d.t)
            cell = _crop(img, d) if img is not None else np.zeros((CELL_H, CELL_W, 3), np.uint8)
            sheet[oy:oy + CELL_H, ox + j * CELL_W:ox + (j + 1) * CELL_W] = cell
            cv2.putText(sheet, _clock(d.t), (ox + j * CELL_W + 4, oy + CELL_H + 18), cv2.FONT_HERSHEY_SIMPLEX,
                        0.5, (220, 220, 220), 1, cv2.LINE_AA)
        cv2.rectangle(sheet, (ox, oy), (ox + 46, oy + 22), (32, 18, 11), -1)
        cv2.putText(sheet, f"#{no}", (ox + 4, oy + 17), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (250, 165, 96), 2, cv2.LINE_AA)
    path = Path(out)
    cv2.imwrite(str(path), sheet, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return path
