"""v3.1.1 片段合併打分數：同一份 .tracks.csv，合併前 vs 合併後，用標準成績單（stats/benchmark.py）比。

不用 GPU、不用重跑 YOLO，幾秒就跑完，調 config/settings.toml 的 [stitching] 用。
用法：
    py analysis/stitch_eval.py <影片.tracks.csv> <標準答案 gt.txt> [寬x高，預設 4096x1080] [fps，預設 25]
    （Colab：!cd /content/football && python analysis/stitch_eval.py "/content/drive/MyDrive/比賽影片/118577.tracks.csv" /content/gt/mot/118577.txt）
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from analysis.eval_tracking import ours_to_frames, read_mot  # noqa: E402
from domain.stitching import stitch  # noqa: E402
from infra.config import load_benchmark, load_stitching, load_tracking  # noqa: E402
from stats.benchmark import benchmark, interpolate  # noqa: E402


def compare(tracks_csv: str, gt: str, width: int = 4096, height: int = 1080, fps: float = 25.0, rules=None):
    from infra.video.tracker import read_csv

    dets = read_csv(tracks_csv)
    truth = read_mot(gt)
    last = max(d.t for d in dets) if dets else 0
    truth = {f: b for f, b in truth.items() if (f - 1) / fps <= last}          # 只比我們有跑到的那一段
    trules, _ = load_tracking()
    stride = max(1, round(fps / trules.sample_fps))
    std = load_benchmark()
    glued = stitch(dets, rules or load_stitching(aspect=width / height))
    before = benchmark("合併前", truth, interpolate(ours_to_frames(dets, width, height, fps), stride * 2), fps, None, std)
    after = benchmark("合併後", truth, interpolate(ours_to_frames(glued.detections, width, height, fps), stride * 2),
                      fps, None, std)
    return before, after, glued


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    w, h = (int(v) for v in (sys.argv[3] if len(sys.argv) > 3 else "4096x1080").lower().split("x"))
    fps = float(sys.argv[4]) if len(sys.argv) > 4 else 25.0
    before, after, glued = compare(sys.argv[1], sys.argv[2], w, h, fps)
    print(f"比了 {before.minutes:.1f} 分鐘；切成 {glued.pieces} 段 → 合併成 {glued.people} 個編號，"
          f"{len(glued.undecided)} 組交叉分不出來\n")
    print(f"{'':<8}{'HOTA':>7}{'IDF1':>7}{'偵測率':>7}{'合併':>6}{'拆開':>6}{'每場要修':>8}")
    for b in (before, after):
        print(f"{b.name:<8}{b.hota:>7.1%}{b.idf1:>7.1%}{b.recall:>7.1%}{b.merges:>6}{b.splits:>6}{b.fixes_per_match:>8.0f}")
    print("\n合併 = 一個人被拆成幾段（多出來的）；拆開 = 一個編號跑到幾個人身上（多出來的）。目標每場 ≤ 30。")


if __name__ == "__main__":
    main()
