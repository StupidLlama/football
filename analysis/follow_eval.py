"""v3.3 考試：現在的做法有沒有比 v3.2 好。同一支影片、同一個 YOLO，比「怎麼找、怎麼編號」。

用法：
    py analysis/follow_eval.py <影片 或 .boxes.csv> <標準答案 gt.txt> [寬x高，預設 4096x1080] [fps，預設 25]
給影片：先用 YOLO 找人（要 GPU），結果存成影片旁邊的 .boxes.csv；給 .boxes.csv：一分鐘內，不用 GPU。

最早的 = ByteTrack＋片段合併；v3.2 = 先過 ByteTrack，再重新編號；v3.3 每格 = 不過 ByteTrack；v3.3 = 再加上每 people_every 格才看一次（現在的設定）。
規則（先講好，不看成績改設定）：準確度 HOTA 要變高、每場要修的次數不能多一成以上。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # Windows 中文終端機

from analysis.eval_tracking import ours_to_frames, read_mot  # noqa: E402
from domain.stitching import stitch  # noqa: E402
from domain.tracking import PLAYER  # noqa: E402
from infra.config import load_benchmark, load_follow, load_stitching, load_tracking  # noqa: E402
from stats.benchmark import Benchmark, benchmark, interpolate  # noqa: E402


def bytetrack(dets: list, width: int, height: int) -> list:
    """把存好的框交給 ByteTrack 編號（跟 v3.2 分析時一樣：它接不起來的框會丟掉）。"""
    from dataclasses import replace

    import numpy as np
    from ultralytics.engine.results import Boxes
    from ultralytics.trackers.byte_tracker import BYTETracker
    from ultralytics.utils import YAML, IterableSimpleNamespace

    from infra.video.tracker import tracker_file
    tracker = BYTETracker(args=IterableSimpleNamespace(**YAML.load(tracker_file(load_tracking()[1]["tracker"]))))
    by_t: dict[float, list] = {}
    for d in dets:
        by_t.setdefault(d.t, []).append(d)
    out = []
    for t in sorted(by_t):
        ds = by_t[t]
        xyxy = [[(d.x - d.w / 2) * width, (d.y - d.h / 2) * height, (d.x + d.w / 2) * width, (d.y + d.h / 2) * height, d.conf, 0] for d in ds]
        for x0, y0, x1, y1, no, *_, i in tracker.update(Boxes(np.array(xyxy, np.float32), (height, width)), None).tolist():
            out.append(replace(ds[int(i)], track=int(no), x=(x0 + x1) / 2 / width, y=(y0 + y1) / 2 / height, w=(x1 - x0) / width, h=(y1 - y0) / height))
    return out


def compare(dets: list, truth: dict, width: int, height: int, fps: float) -> list[Benchmark]:
    """[ByteTrack＋片段合併, v3.2, v3.3 每格都看, v3.3 現在的設定]。dets：每一格 YOLO 找到的人，還沒編號。"""
    from dataclasses import replace

    from infra.video.follow import renumber

    trules, tools = load_tracking()
    std, srules, follow = load_benchmark(), load_stitching(aspect=width / height), load_follow()
    dets = [d for d in dets if d.kind == PLAYER]
    last = max((d.t for d in dets), default=0)
    truth = {f: b for f, b in truth.items() if (f - 1) / fps <= last}     # 只比我們有跑到的那一段
    step, every = max(1, round(fps / trules.sample_fps)), int(tools.get("people_every", 1))

    def score(name, ds, apart):
        return benchmark(name, truth, interpolate(ours_to_frames(ds, width, height, fps), apart * 2), fps, None, std)
    byte = bytetrack(dets, width, height)
    some = [d for d in dets if round(d.t * fps) % (step * every) == 0]
    return [score("最早的", stitch(byte, srules).detections, step), score("v3.2", renumber(byte, replace(follow, covered=1.0, min_conf=0.0), srules), step),
            score("v3.3 每格", renumber(dets, follow, srules), step), score("v3.3", renumber(some, follow, srules), step * every)]


def main() -> None:
    from infra.video.tracker import read_csv, track, write_csv

    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    width, height = (int(v) for v in (sys.argv[3] if len(sys.argv) > 3 else "4096x1080").lower().split("x"))
    fps = float(sys.argv[4]) if len(sys.argv) > 4 else 25.0
    saved = path if path.suffix == ".csv" else path.with_suffix(".boxes.csv")
    if not saved.is_file():
        from infra.video.quality import probe
        info, (trules, tools) = probe(str(path)), load_tracking()
        width, height, fps = info.width, info.height, info.fps
        print(f"{path.name}：YOLO 找人（要幾分鐘）")
        write_csv(saved, list(track(str(path), trules.sample_fps, tools["model"], int(tools["imgsz"]), float(tools["conf"]),
                                    tracker="")))
    first, old, full, new = compare(read_csv(saved), read_mot(sys.argv[2]), width, height, fps)
    print(f"\n{path.name}，比了 {old.minutes:.1f} 分鐘")
    print(f"{'':<8}{'HOTA':>7}{'IDF1':>7}{'偵測率':>7}{'每場要修':>8}")
    for b in (first, old, full, new):
        print(f"{b.name:<8}{b.hota:>7.1%}{b.idf1:>7.1%}{b.recall:>7.1%}{b.fixes_per_match:>8.0f}")
    for b in (full, new):
        won = b.hota > old.hota and b.fixes_per_match <= old.fixes_per_match * 1.1
        print(f"{b.name}：" + ("✅ 贏 v3.2" if won else "❌ 沒有贏 v3.2"))


if __name__ == "__main__":
    main()
