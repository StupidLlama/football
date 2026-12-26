"""v3.3 一次雲端分析（Tools shell）：Drive 下載 → 品質檢查、找人、編號 → 回報網站 → 結果放回 Drive。

不 import modal，所以本機也能測；放到哪一家的 GPU 上跑，由 service.py 這類檔案決定。
影片只放在這台機器的暫存資料夾，跑完或出錯都會刪掉（機器關掉也會消失）。
"""
import re
import tempfile
import time
from pathlib import Path
from typing import Callable

from adapters.video import failed
from domain.video import VideoInfo
from infra.cloud import drive

FILE_ID = re.compile(r"[A-Za-z0-9_-]{10,200}")
JOB_TOKEN = re.compile(r"pv_[0-9a-f]{64}")
VIDEO_ID = re.compile(r"[0-9a-f-]{36}")
GOOGLE_TOKEN = re.compile(r"[\x21-\x7e]{20,4096}")


def budget_seconds(info: VideoInfo) -> float:
    """最多跑多久：最慢的卡（T4）大約是影片的 0.64 倍，給 1.5 倍的空間，再加 5 分鐘。"""
    return info.seconds * 0.64 * 1.5 + 300


def valid(job: dict) -> bool:
    """網站伺服器送來的四個值，格式都對才收。"""
    rules = {"token": JOB_TOKEN, "video_id": VIDEO_ID, "file_id": FILE_ID, "google": GOOGLE_TOKEN}
    return isinstance(job, dict) and all(isinstance(job.get(k), str) and rule.fullmatch(job[k]) for k, rule in rules.items())


def check(job: dict, send=None, store=drive) -> dict:
    """測試連線：不下載影片、不用顯示卡、不改網站上的任何資料。
    只有 {"check": true} = 問「鑰匙對不對」；再加 file_id、google = 連 Drive 的讀寫、回報網站都試一次。"""
    if "file_id" not in job:
        return {"status": "ok"}
    if not all(isinstance(job.get(k), str) and r.fullmatch(job[k]) for k, r in (("file_id", FILE_ID), ("google", GOOGLE_TOKEN))):
        return {"status": "invalid"}
    from analysis import run_job
    out = {"status": "ok", "drive": "", "reply": "", "site": False}
    try:
        with tempfile.TemporaryDirectory() as folder:
            out["reply"] = store.echo(job["google"], job["file_id"], Path(folder))
    except drive.DriveProblem as e:
        out["drive"] = str(e)
    except Exception as e:  # noqa: BLE001
        out["drive"] = f"連不到 Google Drive（{type(e).__name__}）"
    try:      # 用一組不存在的權杖回報：網站回「找不到」就代表連得到，而且什麼都不會改
        answer = (send or run_job.send)(run_job.parse_connection("pv_" + "0" * 64), {"p_status": "processing", "p_progress": 0})
        out["site"] = answer.get("status") == "not_found"
    except Exception as e:  # noqa: BLE001
        print(f"site not reached: {type(e).__name__}")
    return out


def collect(job: dict, kept: Path, store=drive) -> dict:
    """分析跑完時 Google 的允許已經過期，結果留在 kept：使用者回來了、給了新的允許，現在放進他的 Drive，這裡的就刪掉。"""
    rules = {"video_id": VIDEO_ID, "file_id": FILE_ID, "google": GOOGLE_TOKEN}
    if not all(isinstance(job.get(k), str) and rule.fullmatch(job[k]) for k, rule in rules.items()):
        return {"status": "invalid"}
    file = kept / f"{job['video_id']}.csv"
    if not file.is_file():
        return {"status": "ok", "saved": False}
    try:
        info = store.file_info(job["google"], job["file_id"])
        with tempfile.TemporaryDirectory() as folder:
            csv = (Path(folder) / drive.safe_name(info["name"])).with_suffix(".stitched.csv")
            csv.write_bytes(file.read_bytes())
            store.upload(job["google"], csv, info, run=job["video_id"])
    except Exception as e:  # noqa: BLE001
        print(f"kept result not saved: {type(e).__name__}")
        return {"status": "error"}
    file.unlink()
    return {"status": "ok", "saved": True}


def analyse(job: dict, keep: Callable[[str, Path], None], run=None, send=None, store=drive) -> dict:
    """跑一次分析。keep(video_id, 檔案)：結果放不回 Drive 時先留著。run、send、store 測試時可以換掉。"""
    from analysis import run_job
    run, send = run or run_job.run, send or run_job.send
    conn = run_job.parse_connection(job["token"])
    started = time.monotonic()

    # 先跟網站說開始了；排隊時就被取消的話，什麼都不下載
    if send(conn, {"p_status": "processing", "p_progress": 0}).get("status") != "ok":
        return {"result": "cancelled"}
    try:
        with tempfile.TemporaryDirectory() as folder:
            info = store.file_info(job["google"], job["file_id"])
            video = store.download(job["google"], info, Path(folder))
            got = time.monotonic()
            verdict = run(str(video), conn, tracking=True, budget=budget_seconds)
            done = time.monotonic()
            saved = "none"
            csv = video.with_suffix(".stitched.csv")
            if csv.is_file():
                try:
                    store.upload(job["google"], csv, info, run=job["video_id"])
                    saved = "drive"
                except Exception as e:  # noqa: BLE001  允許過期（1 小時）最常見：網站的結果已經好了，檔案先留著
                    print(f"result not saved to Drive: {type(e).__name__}")
                    keep(job["video_id"], csv)
                    saved = "kept"
        return {"result": verdict.grade, "saved": saved, "download_s": round(got - started), "run_s": round(done - got)}
    except SystemExit:                       # run() 發現網站上取消了
        return {"result": "cancelled"}
    except drive.DriveProblem as e:
        send(conn, failed(str(e)))
        return {"result": "failed", "why": "drive"}
    except run_job.TooSlow:
        send(conn, failed("分析跑太久，先停下來了。請告訴網站管理員。"))
        return {"result": "failed", "why": "too_slow"}
    except Exception as e:  # noqa: BLE001
        print(f"failed: {type(e).__name__}")    # 只記錯誤種類：訊息裡可能有檔名
        send(conn, failed("雲端分析出錯了，請再試一次。"))
        return {"result": "failed", "why": type(e).__name__}
