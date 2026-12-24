"""v3.1.2：舊的 .tracks.csv 補上 re-ID 長相指紋，不用重跑 YOLO、不用 GPU（筆電 CPU 就行）。

框的位置用 CSV 裡的，只把那幾格畫面讀出來、切出每個人、算指紋（OSNet x0.25，很小，CPU 也快）。
補完就能用 analysis/stitch_eval.py --reid 試 re-ID 的比重。

用法（筆電）：
    py -m pip install torch gdown opencv-python
    py analysis/add_reid.py <影片> <影片.tracks.csv> [權重.pth]
第一次會自動下載權重（約 3 MB，存在 ~/.cache/potato/）；下載不了可以自己下載後把路徑放第三個參數。
會覆蓋原本的 .tracks.csv（多一欄 emb）；每秒幾格照 config/settings.toml 的 [tracking] reid_fps。
"""
import sys
import time
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows 中文終端機印不出「≤」這類符號

from domain.tracking import PLAYER  # noqa: E402
from infra.config import load_tracking  # noqa: E402


def add_reid(video: str, tracks_csv: str, weights: str = "") -> int:
    import cv2

    from infra.video.reid import DEFAULT_WEIGHTS, Reid, quantize
    from infra.video.tracker import read_csv, write_csv

    trules, tools = load_tracking()
    reid_fps = float(tools.get("reid_fps", 1)) or 1.0
    model = Reid(weights or str(tools.get("reid_weights", "")) or DEFAULT_WEIGHTS)
    dets = read_csv(tracks_csv)
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    step = max(1, round(trules.sample_fps / reid_fps))          # 追蹤每秒 10 格 → re-ID 每 10 格算一次
    need: dict[int, list[int]] = {}
    for i, d in enumerate(dets):
        if d.kind == PLAYER and round(d.t * trules.sample_fps) % step == 0:
            need.setdefault(round(d.t * fps), []).append(i)
    last, f, done, t0 = max(need, default=-1), 0, 0, time.time()
    while f <= last and cap.grab():
        if f in need:
            _, img = cap.retrieve()
            idx = need[f]
            for i, v in zip(idx, model.embed(img, [(dets[i].x, dets[i].y, dets[i].w, dets[i].h) for i in idx])):
                if v is not None:
                    dets[i] = replace(dets[i], emb=quantize(v))
                    done += 1
            if len(need) and f % (fps * 30) < 1:
                print(f"  {f / fps:.0f} 秒…（{time.time() - t0:.0f} 秒）", flush=True)
        f += 1
    write_csv(tracks_csv, dets)
    return done


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    print(f"補上 {add_reid(*sys.argv[1:4])} 個框的 re-ID 指紋")
