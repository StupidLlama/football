"""v3.1.1：舊的 .tracks.csv（v3.1 跑的，沒有「長相」）補上長相，不用重跑 YOLO（不用 GPU，CPU 就行）。

用法：
    py analysis/add_looks.py <影片> <影片.tracks.csv>
    （Colab：!cd /content/football && python analysis/add_looks.py "/content/drive/MyDrive/比賽影片/118577.mp4" "/content/drive/MyDrive/比賽影片/118577.tracks.csv"）
會覆蓋原本的 .tracks.csv（多一欄 look）。4 分鐘的 4K 影片大約 1 分鐘。
"""
import sys
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from domain.tracking import PLAYER  # noqa: E402


def add_looks(video: str, tracks_csv: str) -> int:
    import cv2

    from infra.video.tracker import look, read_csv, write_csv

    dets = read_csv(tracks_csv)
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    need: dict[int, list[int]] = {}
    for i, d in enumerate(dets):
        if d.kind == PLAYER:
            need.setdefault(round(d.t * fps), []).append(i)
    last, f, done = max(need, default=-1), 0, 0
    while f <= last and cap.grab():
        if f in need:
            _, img = cap.retrieve()
            for i in need[f]:
                d = dets[i]
                dets[i] = replace(d, look=look(img, d.x, d.y, d.w, d.h))
                done += 1
        f += 1
    write_csv(tracks_csv, dets)
    return done


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    print(f"補上 {add_looks(*sys.argv[1:3])} 個框的長相")
