"""v3.2 考試：新的編號方法（infra/video/follow.py）有沒有比舊的好。同一批框，只比編號。

用法：
    py analysis/follow_eval.py <影片 或 .tracks.csv> <標準答案 gt.txt> [寬x高，預設 4096x1080] [fps，預設 25]
給影片：先用 YOLO 找人（要 GPU），結果存成影片旁邊的 .tracks.csv；給 .tracks.csv：幾十秒就好，不用 GPU。

規則（先講好，不看成績改設定）：準確度 HOTA 要變高、每場要修的次數要變少，兩個都贏才算贏。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows 中文終端機

from analysis.eval_tracking import ours_to_frames, read_mot  # noqa: E402
from domain.stitching import stitch  # noqa: E402
from infra.config import load_benchmark, load_follow, load_stitching, load_tracking  # noqa: E402
from stats.benchmark import Benchmark, benchmark, interpolate  # noqa: E402


def compare(dets: list, truth: dict, width: int, height: int, fps: float) -> list[Benchmark]:
    """[ByteTrack＋片段合併, v3.2 的編號, v3.3 被擋住時少相信框]"""
    from dataclasses import replace

    from infra.video.follow import renumber

    trules, _ = load_tracking()
    std, srules = load_benchmark(), load_stitching(aspect=width / height)
    last = max((d.t for d in dets), default=0)
    truth = {f: b for f, b in truth.items() if (f - 1) / fps <= last}     # 只比我們有跑到的那一段
    gap = max(1, round(fps / trules.sample_fps)) * 2

    def score(name, ds):
        return benchmark(name, truth, interpolate(ours_to_frames(ds, width, height, fps), gap), fps, None, std)
    follow = load_follow()
    return [score("最早的", stitch(dets, srules).detections), score("v3.2", renumber(dets, replace(follow, covered=1.0), srules)),
            score("v3.3", renumber(dets, follow, srules))]


def main() -> None:
    from infra.video.tracker import read_csv, track, write_csv

    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    width, height = (int(v) for v in (sys.argv[3] if len(sys.argv) > 3 else "4096x1080").lower().split("x"))
    fps = float(sys.argv[4]) if len(sys.argv) > 4 else 25.0
    saved = path if path.suffix == ".csv" else path.with_suffix(".tracks.csv")
    if not saved.is_file():
        from infra.video.quality import probe
        info, (trules, tools) = probe(str(path)), load_tracking()
        width, height, fps = info.width, info.height, info.fps
        print(f"{path.name}：YOLO 找人（要幾分鐘）")
        write_csv(saved, list(track(str(path), trules.sample_fps, tools["model"], int(tools["imgsz"]), float(tools["conf"]),
                                    tracker=str(tools["tracker"]))))
    first, old, new = compare(read_csv(saved), read_mot(sys.argv[2]), width, height, fps)
    print(f"\n{path.name}，比了 {old.minutes:.1f} 分鐘")
    print(f"{'':<8}{'HOTA':>7}{'IDF1':>7}{'偵測率':>7}{'每場要修':>8}")
    for b in (first, old, new):
        print(f"{b.name:<8}{b.hota:>7.1%}{b.idf1:>7.1%}{b.recall:>7.1%}{b.fixes_per_match:>8.0f}")
    won = new.hota > old.hota and new.fixes_per_match < old.fixes_per_match
    print("結果：" + ("✅ v3.3 贏 v3.2" if won else "❌ v3.3 沒有兩個都贏"))


if __name__ == "__main__":
    main()
