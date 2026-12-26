"""v3.3 正式的雲端分析（Tools shell，Modal）。步驟見 docs/V3_3_SETUP.md 第 3 節。

放上去（在專案資料夾）：
    py -m modal deploy infra/cloud/service.py
網站的伺服器（web/app/api/analyse/route.ts）用兩把 Modal 的 proxy token 呼叫 start；沒有的人會被 Modal 擋掉（401）。
網站先檢查「是不是球隊管理員」，這裡只檢查格式。一個人都沒在用的時候沒有機器開著，不用錢。
"""
import sys
import time
from pathlib import Path

import modal

ROOT = Path(__file__).resolve().parents[2] if modal.is_local() else Path("/app")
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from infra.cloud.job import analyse as run_analysis, check, collect, valid  # noqa: E402

KEEP_DAYS = 7
app = modal.App("football-potato")
results = modal.Volume.from_name("football-potato-results", create_if_missing=True)   # 只放結果的 CSV，不放影片
models = modal.Volume.from_name("football-potato-models", create_if_missing=True)     # 自己訓練的找球模型 ball_net.pt；沒放就用原本的找法

CODE = ("domain", "stats", "adapters", "infra", "config", "analysis")   # 只帶程式碼：不帶 data/、.env、.streamlit/


def with_code(image: modal.Image) -> modal.Image:
    for name in CODE:
        image = image.add_local_dir(ROOT / name, f"/app/{name}", ignore=["**/__pycache__/**", "**/*.pyc", "**/*.ipynb"])
    return image


# 版本寫死（跟測試時用的一樣）：套件的新版本要先試過才換，不會在 deploy 時偷偷換掉
gpu_image = with_code(
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install("ultralytics==8.4.254", "torch==2.16.0", "torchvision==0.29.2", "lap==0.5.14", "scipy==1.18.1", "pandas==3.1.2")
    .workdir("/app")
    .run_commands("python -c \"from ultralytics import YOLO; YOLO('yolo11s.pt')\"")
)
web_image = with_code(modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]==0.168.5", "pandas==3.1.2").workdir("/app"))


# gpu 是「先試前面的，排不到換後面的」。影片存在機器自己的硬碟，機器關掉就沒了。
# max_containers：全站同時最多 2 支，其他的排隊；retries=0：壞掉不要自己重跑花錢
@app.function(image=gpu_image, gpu=["A10", "T4"], cpu=4, memory=8 * 1024, timeout=150 * 60, retries=0,
              max_containers=2, scaledown_window=2, single_use_containers=True, volumes={"/results": results, "/models": models})
def analyse(job: dict) -> dict:
    def keep(video_id: str, csv: Path) -> None:
        Path(f"/results/{video_id}.csv").write_bytes(csv.read_bytes())
        results.commit()

    out = run_analysis(job, keep)
    print(out)
    return out


@app.function(image=web_image, cpu=0.25, memory=512, max_containers=2, timeout=120, volumes={"/results": results})
@modal.fastapi_endpoint(method="POST", requires_proxy_auth=True)
def start(job: dict) -> dict:
    if job.get("check") is True:         # 測試連線：在這台小機器上做完，不會開顯示卡
        return check(job)
    if job.get("collect") is True:       # 上次跑完放不回 Drive 的結果：現在放（也不開顯示卡）
        results.reload()
        out = collect(job, Path("/results"))
        results.commit()
        return out
    if not valid(job):
        return {"status": "invalid"}
    analyse.spawn({k: job[k] for k in ("token", "video_id", "file_id", "google")})
    return {"status": "ok"}


@app.function(image=web_image, cpu=0.25, memory=512, schedule=modal.Period(days=1), volumes={"/results": results})
def sweep() -> None:
    """每天一次：放超過 7 天、沒有人來拿的結果刪掉。"""
    old = [f for f in Path("/results").glob("*.csv") if time.time() - f.stat().st_mtime > KEEP_DAYS * 86400]
    for f in old:
        f.unlink()
    results.commit()
    print(f"deleted {len(old)}")
