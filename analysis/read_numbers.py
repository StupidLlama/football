"""v3.4：以前分析好的結果補上球衣號碼，不用重新分析（不用 GPU，CPU 就行）。

用法：
    py analysis/read_numbers.py <影片> <影片.stitched.csv>
會在旁邊多一個 <影片>.numbers.stitched.csv，原本的不動。4 分鐘的 4K 影片大約 1～2 分鐘。
"""
import os
import sys
from dataclasses import replace
from pathlib import Path

# Windows 上 torch 和 OpenCV 的執行緒會打架、整個當掉（2026-12-29 遇到）；要在載入 torch 之前設
os.environ.update(OMP_NUM_THREADS="1", MKL_NUM_THREADS="1")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from domain.tracking import PLAYER  # noqa: E402


def read_numbers(video: str, stitched: str) -> Path:
    import cv2

    from infra.video.numbers import NumberReader
    from infra.video.tracker import read_csv, write_csv

    cv2.setNumThreads(0)
    dets, reader, cap = read_csv(stitched), NumberReader(), cv2.VideoCapture(video)
    fps, need = cap.get(cv2.CAP_PROP_FPS) or 25, {}
    for i, d in enumerate(dets):
        if d.kind == PLAYER:
            need.setdefault(round(d.t * fps), []).append(i)
    last, f = max(need, default=-1), 0
    while f <= last and cap.grab():
        if f in need:
            ok, img = cap.retrieve()
            if ok:
                for i, num in zip(need[f], reader.read(img, [(dets[i].x, dets[i].y, dets[i].w, dets[i].h) for i in need[f]])):
                    dets[i] = replace(dets[i], num=num)
        f += 1
    path = Path(stitched)
    return write_csv(path.with_name(path.name.removesuffix(".stitched.csv") + ".numbers.stitched.csv"), dets, slim=True)


if __name__ == "__main__":
    print(read_numbers(*sys.argv[1:3]))
