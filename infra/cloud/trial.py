"""v3.3 試跑：在雲端 GPU 上跑一段影片，量要幾秒、多少錢（Tools shell）。不連網站、不碰資料庫。

不 import modal，所以本機也能測；放到哪一家的 GPU 上跑，由 modal_app.py 這類檔案決定。
"""
import tempfile
import time
from pathlib import Path

CPU_CORES = 4          # 解壓縮 4K 影片要用 CPU
MEMORY_GIB = 8
# 美元／秒，2026-12-25 查 https://modal.com/pricing
GPU_PRICE = {"T4": 0.000150, "L4": 0.000206, "A10": 0.000275}
CPU_PRICE = 0.0000131  # 每顆核心
MEMORY_PRICE = 0.00000222  # 每 GiB


def price_per_second(gpu: str) -> float:
    """這台機器開一秒多少錢：顯示卡＋CPU＋記憶體。"""
    return GPU_PRICE[gpu] + CPU_CORES * CPU_PRICE + MEMORY_GIB * MEMORY_PRICE


def find_players(video: str, seconds: float | None = None) -> dict:
    """跑找人（YOLO）。seconds = 只跑前幾秒。回傳花的時間和每一格的結果（CSV 內容）。"""
    from infra.config import load_tracking
    from infra.video.tracker import track, write_csv

    rules, tools = load_tracking()
    start = time.perf_counter()
    first: list[float] = []        # 第一格跑完的時間：模型載好了，之後才是真的速度
    seen = [0.0]

    def on_progress(t: float) -> None:
        if not first:
            first.append(time.perf_counter())
        seen[0] = t

    dets = list(track(video, rules.sample_fps, tools["model"], int(tools["imgsz"]), float(tools["conf"]), on_progress,
                      tracker=str(tools["tracker"]), max_seconds=seconds))
    end = time.perf_counter()
    if not first or seen[0] <= 0:
        raise ValueError("這支影片讀不到畫面")
    with tempfile.TemporaryDirectory() as d:
        csv = write_csv(Path(d) / "a.tracks.csv", dets).read_bytes()
    return {"video_s": seen[0], "load_s": round(first[0] - start, 1), "run_s": round(end - first[0], 1), "csv": csv}


def number_players(csv: bytes, width: int, height: int) -> dict:
    """重新編號（不用 GPU）。回傳花的時間、列給球隊管理員的編號數、.stitched.csv 內容。"""
    from domain.stitching import suggest
    from domain.tracking import summarize
    from infra.config import load_follow, load_stitching, load_tracking
    from infra.video.follow import renumber
    from infra.video.tracker import read_csv, write_csv

    start = time.perf_counter()
    rules = load_stitching(aspect=width / height)
    with tempfile.TemporaryDirectory() as d:
        raw = Path(d) / "a.tracks.csv"
        raw.write_bytes(csv)
        done = suggest(renumber(read_csv(raw), load_follow(), rules), rules)
        out = write_csv(Path(d) / "a.stitched.csv", done.detections).read_bytes()
    return {"run_s": round(time.perf_counter() - start, 1), "numbers": len(summarize(done.detections, load_tracking()[0])), "csv": out}


def table(results: dict[str, dict], match_minutes: int = 90) -> str:
    """每種顯示卡一行：速度、4 分鐘片段和整場要多久、多少錢。最便宜的打星號。"""
    rows = []
    for gpu, r in results.items():
        slow = r["run_s"] / r["video_s"]                          # 跑 1 秒的影片要幾秒
        match_s = slow * match_minutes * 60 + r["load_s"]
        rows.append((match_s * price_per_second(gpu), gpu, slow, match_s))
    rows.sort()
    lines = [f"{'GPU':<6}{'x video':>9}{'4-min clip':>12}{'match':>10}{'match cost':>12}"]
    for i, (cost, gpu, slow, match_s) in enumerate(rows):
        lines.append(f"{gpu:<6}{slow:>9.2f}{slow * 4:>8.1f} min{match_s / 60:>6.0f} min{cost:>11.2f}${' *' if i == 0 else ''}")
    return "\n".join(lines)


def cheapest(results: dict[str, dict]) -> str:
    return min(results, key=lambda g: results[g]["run_s"] / results[g]["video_s"] * price_per_second(g))
