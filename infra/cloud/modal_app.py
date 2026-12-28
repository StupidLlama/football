"""v3.3 試跑：把影片分析放到 Modal 的雲端 GPU 上（Tools shell）。步驟見 docs/V3_3_SETUP.md。

用法（在專案資料夾）：
    py -m modal run infra/cloud/modal_app.py --video 118577.mp4
做的事：影片傳到你自己的 Modal 空間 → 兩種顯示卡各跑前 60 秒比速度和價錢 → 用最便宜的跑完整支 →
結果存回影片旁邊 → 把雲端上的影片刪掉（中途出錯也會刪）。
"""
import sys
import uuid
from pathlib import Path

import modal

ROOT = Path(__file__).resolve().parents[2] if modal.is_local() else Path("/app")
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from infra.cloud.trial import CPU_CORES, GPU_PRICE, MEMORY_GIB, cheapest, find_players, number_players, price_per_second, table  # noqa: E402

app = modal.App("football-potato-trial")
videos = modal.Volume.from_name("football-potato-videos", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install("ultralytics", "lap", "scipy", "pandas")
    .workdir("/app")
    .run_commands("python -c \"from ultralytics import YOLO; YOLO('yolo11s.pt')\"")   # 模型先放進去，不用每次下載
)
# 只帶程式碼上去：不帶 data/、.env、.streamlit/（裡面有個資和金鑰）
for name in ("domain", "stats", "adapters", "infra", "config"):
    image = image.add_local_dir(ROOT / name, f"/app/{name}", ignore=["**/__pycache__/**", "**/*.pyc"])

WAIT_S = 240      # 等一張顯示卡最多幾秒：2026-12-26 試跑時 L4 排隊 15 分鐘以上都排不到
# timeout：跑太久自動停，不會一直燒錢；scaledown_window：跑完 2 秒就關機
SAFE = {"image": image, "cpu": CPU_CORES, "memory": MEMORY_GIB * 1024, "scaledown_window": 2, "max_containers": 1}


@app.function(gpu="T4", timeout=20 * 60, volumes={"/videos": videos}, **SAFE)
def find(name: str, seconds: float | None = None) -> dict:
    videos.reload()
    return find_players(f"/videos/{name}", seconds)


@app.function(timeout=10 * 60, **SAFE)
def number(csv: bytes, width: int, height: int) -> dict:
    return number_players(csv, width, height)


@app.local_entrypoint()
def main(video: str, gpus: str = "T4,A10", seconds: int = 60, size: str = "4096x1080"):
    path = Path(video)
    if not path.is_file():
        raise SystemExit(f"Cannot find {path}")
    names = [g.strip().upper() for g in gpus.split(",") if g.strip()]
    if not names or set(names) - set(GPU_PRICE):
        raise SystemExit(f"--gpus: choose from {', '.join(GPU_PRICE)}")
    width, height = (int(v) for v in size.lower().split("x"))
    remote = f"{uuid.uuid4().hex}{path.suffix.lower()}"          # 雲端上不用原本的檔名
    try:
        print(f"1/4 Uploading {path.name} ({path.stat().st_size / 1e6:.0f} MB)...")
        with videos.batch_upload() as batch:
            batch.put_file(str(path), f"/{remote}")
        print(f"2/4 Trying {', '.join(names)} on the first {seconds} seconds...")
        calls = {g: find.with_options(gpu=g).spawn(remote, float(seconds)) for g in names}
        results = {}
        for gpu, call in calls.items():
            try:
                results[gpu] = call.get(timeout=WAIT_S)
                print(f"    {gpu} done")
            except Exception as e:  # noqa: BLE001  一種卡失敗或排隊太久，其他的照樣比
                call.cancel()
                print(f"    {gpu} skipped: {type(e).__name__}: {str(e)[:200]}")
        if not results:
            raise SystemExit("All of them failed. Paste the lines above to Claude.")
        best = cheapest(results)
        print(f"3/4 Running the whole video on {best}...")
        full = find.with_options(gpu=best).remote(remote)
        done = number.remote(full["csv"], width, height)
    finally:
        try:
            videos.remove_file(f"/{remote}")
            print("4/4 Video deleted from Modal.")
        except Exception as e:  # noqa: BLE001
            print(f"4/4 COULD NOT delete the video from Modal ({type(e).__name__}). Delete the volume 'football-potato-videos' on modal.com.")
    path.with_name(f"{path.stem}.cloud.tracks.csv").write_bytes(full["csv"])
    path.with_name(f"{path.stem}.cloud.stitched.csv").write_bytes(done["csv"])
    cost = (full["load_s"] + full["run_s"]) * price_per_second(best)
    print("\n----- copy from here -----")
    print(table(results))
    print(f"Whole clip on {best}: {full['video_s']:.0f} s of video, load {full['load_s']:.0f} s, players {full['run_s']:.0f} s, "
          f"numbering {done['run_s']:.0f} s, about ${cost:.3f}, {done['numbers']} numbers to name")
    print("----- to here -----")
