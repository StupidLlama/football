"""v3.1 調整追蹤設定：同一段影片用幾組設定各跑一次，跟標準答案比，印成一張表。

用法（Colab，有 GPU，先跑過一般的分析讓 ultralytics 裝好）：
    !cd /content/football && python analysis/tune_tracking.py <影片> <標準答案 gt.txt> [只跑前幾秒，預設 60]

比喻：同一場練習賽換幾種陣型各踢 1 分鐘，看哪一種丟球最少，再把最好的寫進 config/settings.toml 的 [tracking]。
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from analysis.eval_tracking import ours_to_frames, read_mot  # noqa: E402
from infra.config import load_tracking  # noqa: E402
from stats.tracking_eval import evaluate  # noqa: E402

# (名稱, 畫面寬, 每秒幾格, 信心分數, ByteTrack 設定)
CONFIGS = [
    ("現在的設定", 1280, 5, 0.25, "bytetrack.yaml"),
    ("每秒 10 格", 1280, 10, 0.25, "bytetrack.yaml"),
    ("畫面 1920", 1920, 10, 0.25, "bytetrack.yaml"),
    ("畫面 2560", 2560, 10, 0.25, "bytetrack.yaml"),
    ("1920＋放寬配對", 1920, 10, 0.1, "bytetrack_potato.yaml"),
    ("2560＋放寬配對", 2560, 10, 0.1, "bytetrack_potato.yaml"),
    ("1920 每一格", 1920, 25, 0.25, "bytetrack.yaml"),
]


def run(video: str, gt: str, seconds: float) -> None:
    from infra.video.quality import probe
    from infra.video.tracker import track

    info = probe(video)
    _, tools = load_tracking()
    model = tools.get("model", "yolo11s.pt")
    truth_all = read_mot(gt)
    last_frame = int(seconds * info.fps)
    print(f"{Path(video).name}：{info.width}×{info.height}，{info.fps:g} fps，只比前 {seconds:g} 秒\n")
    print(f"{'設定':<14}{'偵測率':>8}{'切換/10分':>10}{'秒數':>7}")
    for name, imgsz, fps, conf, tracker in CONFIGS:
        stride = max(1, round(info.fps / fps))
        start = time.time()
        dets = list(track(video, fps, model, imgsz, conf, tracker=tracker, max_seconds=seconds))
        took = time.time() - start
        truth = {f: b for f, b in truth_all.items() if f <= last_frame and (f - 1) % stride == 0}
        score = evaluate(truth, ours_to_frames(dets, info.width, info.height, info.fps), info.fps)
        print(f"{name:<14}{score.detection_rate:>8.1%}{score.switches_per_10min:>10.1f}{took:>7.0f}", flush=True)
    print("\n目標：偵測率 ≥ 90%、每 10 分鐘切換 ≤ 5 次。「秒數」× (比賽分鐘數 ÷ 跑的分鐘數) ≈ 一整場要多久。")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    run(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) == 4 else 60.0)
