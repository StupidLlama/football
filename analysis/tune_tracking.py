"""v3.1.3 比追蹤器：同一份框，用不同追蹤器各編一次號，跟標準答案比，印成一張表。

用法（第一次要跑 YOLO，GPU 比較快；框存在 <影片>.boxes.csv，之後再比就不用 GPU、不到 1 分鐘）：
    python analysis/tune_tracking.py <影片> <標準答案 gt.txt>

換追蹤器的規則：設定先固定，在另外兩支影片上 HOTA 要變高、每場要修的次數要變少，兩支都過才換。
比喻：同一場比賽的錄影，請兩位記錄員各記一次誰是誰，再對答案。
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

from analysis.eval_tracking import ours_to_frames, read_mot  # noqa: E402
from domain.stitching import stitch  # noqa: E402
from infra.config import load_benchmark, load_stitching, load_tracking  # noqa: E402
from stats.benchmark import Benchmark, benchmark, interpolate  # noqa: E402

TRACKERS = (("ByteTrack（以前）", "bytetrack_potato.yaml"), ("BoT-SORT", "botsort"))


def compare(boxes, truth: dict, info) -> list[Benchmark]:
    from infra.video.tracker import assign_ids, sampling

    trules, tools = load_tracking()
    std, srules = load_benchmark(), load_stitching(aspect=info.width / info.height)
    stride, rate = sampling(info.fps, trules.sample_fps)
    out = []
    for name, tracker in TRACKERS:
        dets = assign_ids(boxes, rate, info.width, info.height, tracker, float(tools.get("start_conf", 0.4)),
                          float(tools.get("high_conf", 0.25)))
        for label, rows in ((name, dets), (name + "＋合併", stitch(dets, srules).detections)):
            ours = interpolate(ours_to_frames(rows, info.width, info.height, info.fps), stride * 2)
            out.append(benchmark(label, truth, ours, info.fps, None, std))
    return out


def main(video: str, gt: str) -> None:
    from infra.video.quality import probe
    from infra.video.tracker import find_boxes

    info = probe(video)
    trules, tools = load_tracking()
    start = time.time()
    boxes = find_boxes(video, trules.sample_fps, tools.get("model", "yolo11s.pt"), int(tools.get("imgsz", 1280)),
                       float(tools.get("conf", 0.25)),
                       lambda t: print(f"\r找球員 {t:.0f}／{info.seconds:.0f} 秒", end="", flush=True), reid_fps=float(tools.get("reid_fps", 0)),
                       reid_weights=str(tools.get("reid_weights", "")))
    print(f"\n{Path(video).name}：{len(boxes)} 個框（{time.time() - start:.0f} 秒）")
    print(f"{'總分':>6}{'HOTA':>7}{'IDF1':>7}{'偵測率':>7}{'合併':>6}{'拆開':>6}{'每場要修':>8}  追蹤器")
    std = load_benchmark()
    for b in compare(boxes, read_mot(gt), info):
        print(f"{b.score(std):>6.1f}{b.hota:>7.1%}{b.idf1:>7.1%}{b.recall:>7.1%}{b.merges:>6}{b.splits:>6}"
              f"{b.fixes_per_match:>8.0f}  {b.name}")
    print("總分沒算速度。合併 = 一個人被拆成幾段；拆開 = 一個編號跑到幾個人身上（都是多出來的）。")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
