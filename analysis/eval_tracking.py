"""v3.1 驗收：我們的追蹤結果 vs 標準答案（MOTChallenge 格式，例如 SoccerTrack v2 的 mot/ 標記）。

用法（Colab，跑完分析之後）：
    py analysis/eval_tracking.py <影片> <影片旁邊的 .tracks.csv> <標準答案 gt.txt>

會印出：球員偵測率（目標 ≥ 90%）、每 10 分鐘編號切換幾次（目標 ≤ 5），門檻在 config/settings.toml 的 [tracking]。
MOT 格式每行：格號(從 1 開始), 編號, 左上x, 左上y, 寬, 高, ...（像素）
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from domain.tracking import PLAYER  # noqa: E402
from infra.config import load_benchmark, load_tracking  # noqa: E402
from stats.benchmark import Benchmark, benchmark, interpolate  # noqa: E402
from stats.tracking_eval import Frame, TrackingScore, evaluate, passes  # noqa: E402


def read_mot(path: str | Path) -> dict[int, Frame]:
    """MOT 格式 → 格號（從 1 開始）→ 框。SoccerTrack v2 的格號從 0 開始（MOTChallenge 從 1），
    有 0 就整份 +1，不然我們的框會跟晚 1 格（0.04 秒）的答案比，小球員常常因此配不到。"""
    rows = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        parts = line.strip().split(",")
        if len(parts) < 6:
            continue
        rows.append((int(float(parts[0])), int(float(parts[1])), tuple(float(v) for v in parts[2:6])))
    shift = 1 if rows and min(r[0] for r in rows) == 0 else 0
    frames: dict[int, Frame] = {}
    for f, tid, box in rows:
        frames.setdefault(f + shift, {})[tid] = box   # type: ignore[assignment]
    return frames


def ours_to_frames(detections, width: int, height: int, fps: float) -> dict[int, Frame]:
    """我們的框（畫面比例、中心點、秒數）→ MOT 的格號和像素框。"""
    frames: dict[int, Frame] = {}
    for d in detections:
        if d.kind != PLAYER or d.track < 0:
            continue
        f = round(d.t * fps) + 1
        frames.setdefault(f, {})[d.track] = ((d.x - d.w / 2) * width, (d.y - d.h / 2) * height, d.w * width, d.h * height)
    return frames


def score_files(video: str, tracks_csv: str, gt: str) -> TrackingScore:
    from infra.video.quality import probe
    from infra.video.tracker import read_csv

    info = probe(video)
    rules, _ = load_tracking()
    stride = max(1, round(info.fps / rules.sample_fps))
    truth = {f: boxes for f, boxes in read_mot(gt).items() if (f - 1) % stride == 0}   # 只比我們有看的格
    ours = ours_to_frames(read_csv(tracks_csv), info.width, info.height, info.fps)
    return evaluate(truth, ours, info.fps)


def bench_files(video: str, tracks_csv: str, gt: str) -> Benchmark:
    """同一份結果，用標準成績單打分數（每一格都比，我們跳過的格先內插補上）。速度這裡量不到。"""
    from infra.video.quality import probe
    from infra.video.tracker import read_csv

    info = probe(video)
    rules, _ = load_tracking()
    stride = max(1, round(info.fps / rules.sample_fps))
    ours = ours_to_frames(read_csv(tracks_csv), info.width, info.height, info.fps)
    return benchmark(Path(tracks_csv).name, read_mot(gt), interpolate(ours, stride * 2), info.fps, None, load_benchmark())


def main() -> None:
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    score = score_files(*sys.argv[1:4])
    _, tools = load_tracking()
    lo, hi = float(tools.get("min_detection", 0.9)), float(tools.get("max_switches_per_10min", 5))
    print(f"比了 {score.frames} 格（{score.minutes:.1f} 分鐘），答案裡有 {score.truth_boxes} 個框")
    print(f"球員偵測率：{score.detection_rate:.1%}（目標 ≥ {lo:.0%}）")
    print(f"編號切換：{score.id_switches} 次 = 每 10 分鐘 {score.switches_per_10min:.1f} 次（目標 ≤ {hi:g}）")
    print("✅ 通過" if passes(score, lo, hi) else "❌ 還沒達標")
    b = bench_files(*sys.argv[1:4])
    std = load_benchmark()
    print(f"\n標準成績單（stats/benchmark.py）：HOTA {b.hota:.1%}、IDF1 {b.idf1:.1%}、"
          f"每場要修 {b.fixes_per_match:.0f} 次（合併 {b.merges}＋拆開 {b.splits}，目標 ≤ {std.max_fixes_per_match:g}）")


if __name__ == "__main__":
    main()
