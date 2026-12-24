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
from infra.config import load_benchmark, load_tracking  # noqa: E402
from stats.benchmark import Benchmark, Standard, benchmark, interpolate, rank  # noqa: E402
from stats.tracking_eval import evaluate  # noqa: E402

# (名稱, 畫面寬, 每秒幾格, 信心分數, 追蹤器設定)
# 第一輪（2026-12-24，SoccerTrack 118577 前 60 秒）：畫面 2560＋放寬配對最好，偵測率 93.3%，但切換仍有每 10 分鐘 820 次。
# 第二輪：都用 2560，比 ByteTrack 和 BoT-SORT（加上「長相」比對），還有每秒格數。
CONFIGS = [
    ("Byte 放寬 10格", 2560, 10, 0.1, "bytetrack_potato.yaml"),
    ("Byte 放寬 25格", 2560, 25, 0.1, "bytetrack_potato.yaml"),
    ("BoT 長相 10格", 2560, 10, 0.1, "botsort_potato.yaml"),
    ("BoT 長相 5格", 2560, 5, 0.1, "botsort_potato.yaml"),
]


def ids_per_player(truth: dict, ours: dict) -> tuple[float, int]:
    """每個真正的球員，平均被我們分成幾個編號（球隊管理員要對應幾次）；還有我們總共開了幾個編號。"""
    from stats.tracking_eval import match_frame
    seen: dict[int, set[int]] = {}
    for f, boxes in truth.items():
        for t, o in match_frame(boxes, ours.get(f, {})).items():
            seen.setdefault(t, set()).add(o)
    all_ids = {o for boxes in ours.values() for o in boxes}
    return (sum(len(v) for v in seen.values()) / len(seen) if seen else 0.0), len(all_ids)


def print_table(results: list[Benchmark], switches: dict[str, float], std: Standard) -> None:
    """成績單：照名次排，第一名就是建議的設定。"""
    print(f"\n{'名次':<4}{'設定':<14}{'總分':>6}{'HOTA':>6}{'IDF1':>6}{'偵測率':>7}{'每場要修':>8}{'整場分鐘':>8}{'切換/10分':>9}  結果")
    for i, b in enumerate(rank(results, std), 1):
        fails = b.failures(std)
        verdict = "✅ 全部過關" if not fails else "❌ " + "、".join({"recall": "偵測率", "speed": "太慢", "fixes": "要修太多"}[f]
                                                                for f in fails)
        mins = f"{b.match_minutes:.0f}" if b.match_minutes is not None else "-"
        print(f"{i:<4}{b.name:<14}{b.score(std):>6.1f}{b.hota:>6.1%}{b.idf1:>6.1%}{b.recall:>7.1%}{b.fixes_per_match:>8.0f}{mins:>8}"
              f"{switches.get(b.name, 0):>9.1f}  {verdict}")
    print(f"\n標準：偵測率 ≥ {std.min_recall:.0%}、整場 ≤ {std.max_realtime * 90:.0f} 分鐘（T4）、每場要修 ≤ {std.max_fixes_per_match:g} 次；"
          f"過門檻的比總分（準確度 {std.w_accuracy:.0%}、要修幾次 {std.w_fixes:.0%}、速度 {std.w_speed:.0%}）。")
    print("HOTA 是 IoU 0.5 的簡化版；「每場要修」= 合併＋拆開的次數換算成 90 分鐘。（config/settings.toml 的 [benchmark]）")


def run(video: str, gt: str, seconds: float) -> None:
    from infra.video.quality import probe
    from infra.video.tracker import track

    info = probe(video)
    _, tools = load_tracking()
    std = load_benchmark()
    model = tools.get("model", "yolo11s.pt")
    truth_all = read_mot(gt)
    last_frame = int(seconds * info.fps)
    truth = {f: b for f, b in truth_all.items() if f <= last_frame}      # 每一格都比（我們的框先內插補格）
    print(f"{Path(video).name}：{info.width}×{info.height}，{info.fps:g} fps，只比前 {seconds:g} 秒\n")
    print(f"{'設定':<14}{'偵測率':>8}{'切換/10分':>10}{'每人幾個編號':>8}{'總編號':>7}{'秒數':>7}")
    results, switches = [], {}
    for name, imgsz, fps, conf, tracker in CONFIGS:
        stride = max(1, round(info.fps / fps))
        start = time.time()
        dets = list(track(video, fps, model, imgsz, conf, tracker=tracker, max_seconds=seconds))
        took = time.time() - start
        sampled = {f: b for f, b in truth.items() if (f - 1) % stride == 0}
        ours = ours_to_frames(dets, info.width, info.height, info.fps)
        score = evaluate(sampled, ours, info.fps)
        per, total = ids_per_player(sampled, ours)
        print(f"{name:<14}{score.detection_rate:>8.1%}{score.switches_per_10min:>10.1f}{per:>8.1f}{total:>7}{took:>7.0f}",
              flush=True)
        results.append(benchmark(name, truth, interpolate(ours, stride * 2), info.fps, took, std))
        switches[name] = score.switches_per_10min
    print_table(results, switches, std)


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    run(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) == 4 else 60.0)
