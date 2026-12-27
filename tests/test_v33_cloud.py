"""v3.3 雲端 GPU 試跑（infra/cloud）：算價錢、比哪張卡便宜；影片一定會刪、不帶個資上去。"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from analysis import run_job
from domain.video import Verdict, VideoInfo
from infra.cloud import drive, job
from infra.cloud.trial import cheapest, price_per_second, table

ROOT = Path(__file__).resolve().parent.parent


def test_cheapest_is_about_the_match_not_the_hourly_price():
    # A10 一秒比較貴，但快很多 → 整場反而便宜
    fast = {"T4": {"video_s": 60, "run_s": 60, "load_s": 5}, "A10": {"video_s": 60, "run_s": 20, "load_s": 5}}
    assert price_per_second("A10") > price_per_second("T4")
    assert cheapest(fast) == "A10"
    assert table(fast).splitlines()[1].startswith("A10") and table(fast).splitlines()[1].endswith("*")
    # T4 跟影片一樣快：90 分鐘約 5400 秒 ×（顯示卡＋4 核心＋8 GiB）≈ 1.19 美元
    assert price_per_second("T4") * 5405 == pytest.approx(1.19, abs=0.01)


def test_only_code_goes_to_the_cloud_and_the_video_is_always_deleted():
    code = (ROOT / "infra/cloud/modal_app.py").read_text(encoding="utf-8")
    assert 'for name in ("domain", "stats", "adapters", "infra", "config")' in code       # data/、.env、.streamlit/ 不帶上去
    assert code.index("finally:") < code.index("videos.remove_file(")
    assert "timeout=" in code


def test_drive_permission_stays_small_and_in_memory():
    drive = (ROOT / "web/lib/drive.ts").read_text(encoding="utf-8")
    client = (ROOT / "web/lib/drive-client.ts").read_text(encoding="utf-8")
    assert drive.count("googleapis.com/auth/") == 1 and "auth/drive.file" in drive      # 只要看得到自己放的檔案
    for store in ("localStorage.", "sessionStorage.", "document.cookie", "/api/"):       # 權杖不存、不送到我們的伺服器
        assert store not in client
    callback = (ROOT / "web/app/drive-callback/page.tsx").read_text(encoding="utf-8")
    assert "replaceState" in callback                                                    # 網址裡的權杖馬上清掉
    assert "detectSessionInUrl: !drive" in (ROOT / "web/lib/supabase.ts").read_text(encoding="utf-8")
    config = (ROOT / "web/next.config.mjs").read_text(encoding="utf-8")
    assert '? " https://www.googleapis.com" : ""' in config                              # 沒設定就不開放連線


# ---------- 第 3 步：正式的雲端分析 ----------


class FakeDrive(BaseHTTPRequestHandler):
    """假的 Google Drive：下載到一半斷線一次、記下存回去的檔案。"""
    data = b"\0\0\0\x20ftypisom" + bytes(range(256)) * 4000
    drops = 1
    code = 200
    saved: dict = {}

    def log_message(self, *a):
        pass

    def _send(self, code, body=b"", **headers):
        self.send_response(code)
        for k, v in headers.items():
            self.send_header(k.replace("_", "-"), v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        cls = type(self)
        if cls.code != 200:
            return self._send(cls.code)
        if "alt=media" not in self.path:
            return self._send(200, json.dumps({"id": "file-123456", "name": "a/b.mp4", "size": str(len(cls.data)), "parents": ["folder1"],
                                               "appProperties": {"potatoMatch": "m1", "x": "y"}}).encode())
        at = int((self.headers.get("Range") or "bytes=0-")[6:-1])
        body = cls.data[at:]
        self.send_response(206 if at else 200)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if cls.drops:
            cls.drops -= 1
            self.wfile.write(body[: len(body) // 2])
            self.close_connection = True
            return None
        self.wfile.write(body)

    def do_POST(self):
        cls = type(self)
        cls.saved["meta"] = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self._send(200, b"{}", Location=f"http://127.0.0.1:{self.server.server_port}/upload/session")

    def do_PUT(self):
        cls = type(self)
        cls.saved["body"] = self.rfile.read(int(self.headers["Content-Length"]))
        self._send(200, b'{"id": "new-file"}')


@pytest.fixture
def google(monkeypatch):
    handler = type("Handler", (FakeDrive,), {"saved": {}})
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setattr(drive, "API", f"{base}/files")
    monkeypatch.setattr(drive, "UPLOAD", f"{base}/upload")
    monkeypatch.setattr(drive.time, "sleep", lambda s: None)
    yield handler
    server.shutdown()
    server.server_close()


def test_download_resumes_after_a_dropped_connection_and_result_goes_next_to_the_video(google, tmp_path):
    info = drive.file_info("tok", "file-123456")
    video = drive.download("tok", info, tmp_path)
    assert video.name == "a_b.mp4" and video.parent == tmp_path and video.read_bytes() == google.data
    csv = tmp_path / "a_b.stitched.csv"
    csv.write_bytes(b"t,x\n1,2\n")
    assert drive.upload("tok", csv, info) == "new-file"
    assert google.saved["body"] == b"t,x\n1,2\n"
    assert google.saved["meta"] == {"name": "a_b.stitched.csv", "parents": ["folder1"],
                                    "appProperties": {"potatoMatch": "m1", "potatoVideo": "file-123456", "potatoKind": "stitched"}}


def test_expired_permission_is_explained_in_plain_words(google):
    google.code = 401
    with pytest.raises(drive.DriveProblem, match="再按一次") as e:
        drive.file_info("secret-token", "file-123456")
    assert "secret-token" not in str(e.value)


def test_drive_names_cannot_escape_the_folder():
    assert drive.safe_name("../../etc/passwd.mp4") == "_.._etc_passwd.mp4"
    assert drive.safe_name("..") == "video"
    assert len(drive.safe_name("比賽" * 200 + ".MP4").encode()) < 200


JOB = {"token": "pv_" + "a" * 64, "video_id": "77bad98a-19fc-46e5-954b-96629acb8584", "file_id": "1AbC_def-2345", "google": "ya29." + "x" * 30}


class Store:
    def __init__(self, upload_fails=False):
        self.upload_fails, self.folder, self.uploaded = upload_fails, None, False

    def file_info(self, token, file_id):
        return {"id": file_id, "name": "m.mp4", "size": "3"}

    def download(self, token, info, folder):
        self.folder = folder
        (folder / "m.mp4").write_bytes(b"abc")
        return folder / "m.mp4"

    def upload(self, token, path, video, run=""):
        if self.upload_fails:
            raise drive.DriveProblem("過期")
        self.uploaded = True
        self.saved = (path.name, path.read_text(), run)


def play(store, answer="ok", error=None):
    sent, kept = [], []

    def send(conn, payload):
        sent.append(payload)
        return {"status": answer}

    def run(video, conn, tracking, budget):
        assert tracking and budget(VideoInfo(1920, 1080, 30, 5400)) < 150 * 60      # 比 Modal 的時間上限早停，才來得及告訴網站
        if error:
            raise error
        Path(video).with_suffix(".stitched.csv").write_text("t\n")
        return Verdict("ok", ())

    out = job.analyse(JOB, lambda vid, p: kept.append((vid, p.read_text())), run=run, send=send, store=store)
    return out, sent, kept


def test_job_saves_to_drive_and_never_leaves_the_video_behind():
    store = Store()
    out, sent, kept = play(store)
    assert out["result"] == "ok" and out["saved"] == "drive" and store.uploaded and not kept
    assert sent == [{"p_status": "processing", "p_progress": 0}] and not store.folder.exists()


def test_result_is_kept_when_the_google_permission_has_expired():
    out, _, kept = play(Store(upload_fails=True))
    assert out["saved"] == "kept" and kept == [(JOB["video_id"], "t\n")]


def test_kept_result_is_collected_later(tmp_path):
    """分析跑完時允許過期 → 結果留在雲端；使用者回來按「打開」時放進 Drive，雲端那份就刪掉。"""
    kept, ask = tmp_path / f"{JOB['video_id']}.csv", {"collect": True} | {k: JOB[k] for k in ("video_id", "file_id", "google")}
    assert job.collect(ask, tmp_path, store=Store()) == {"status": "ok", "saved": False}
    kept.write_text("t\n1\n")
    assert job.collect(ask, tmp_path, store=Store(upload_fails=True))["status"] == "error" and kept.exists()      # 沒放成功就留著
    assert job.collect(ask | {"video_id": "../../../../../../../etc/passwd/aaaa"}, tmp_path) == {"status": "invalid"}
    store = Store()
    assert job.collect(ask, tmp_path, store=store) == {"status": "ok", "saved": True} and not kept.exists()
    assert store.saved == ("m.stitched.csv", "t\n1\n", JOB["video_id"])


def test_drive_video_player_keeps_the_token_out_of_sight():
    """影片播放器（service worker）：只管 /drive-video/、只連 Google、權杖不存。"""
    sw = (ROOT / "web/public/drive-video-sw.js").read_text(encoding="utf-8")
    # 範圍只寫 /t/ 的話，從首頁點進來的分頁接不上（2026-12-28 Evan 測到）
    assert '{ scope: "/" }' in (ROOT / "web/lib/drive-video.ts").read_text(encoding="utf-8")
    assert 'startsWith("/drive-video/")' in sw and sw.count("https://") == 1 and "https://www.googleapis.com/drive/v3/files/" in sw
    for store in ("caches", "indexedDB", "localStorage", "console."):
        assert store not in sw


def test_cancelled_while_waiting_downloads_nothing():
    store = Store()
    out, _, _ = play(store, answer="not_found")
    assert out == {"result": "cancelled"} and store.folder is None


@pytest.mark.parametrize("error,why", [(run_job.TooSlow(), "too_slow"), (ValueError("/tmp/secret name.mp4"), "ValueError")])
def test_failures_tell_the_website_without_file_names(error, why):
    store = Store()
    out, sent, _ = play(store, error=error)
    assert out["why"] == why and sent[-1]["p_status"] == "failed" and "secret" not in str(sent) and not store.folder.exists()


def test_connection_check_never_touches_the_video_or_the_website_data(google):
    """測試連線：讀小檔、原樣寫回去、用不存在的權杖問網站一次。沒有下載影片、沒有開顯示卡。"""
    google.data = b"potato 123"
    google.drops = 0
    asked = []

    def send(conn, payload):
        asked.append(conn["token"])
        return {"status": "not_found"}

    ask = {"check": True, "file_id": JOB["file_id"], "google": JOB["google"]}
    assert job.check(ask, send=send) == {"status": "ok", "drive": "", "reply": "new-file", "site": True}
    assert google.saved["body"] == b"potato 123" and google.saved["meta"]["appProperties"]["potatoKind"] == "test"
    assert asked == ["pv_" + "0" * 64]                                  # 不是真的權杖：什麼都改不到
    assert job.check({"check": True}) == {"status": "ok"}               # 只問鑰匙：不碰 Drive、不碰網站
    assert job.check(ask | {"file_id": "../x"}) == {"status": "invalid"}
    google.data = b"x" * 5000
    assert "不是測試用" in job.check(ask, send=send)["drive"]             # 不會不小心讀整支影片
    google.code = 401
    assert "過期" in job.check(ask, send=send)["drive"]
    service = (ROOT / "infra/cloud/service.py").read_text(encoding="utf-8")
    assert service.index('job.get("check") is True') < service.index("analyse.spawn(")


def test_only_well_formed_jobs_start():
    assert job.valid(JOB)
    for bad in ({}, JOB | {"file_id": "../x"}, JOB | {"token": "pv_1"}, JOB | {"google": "a b" * 20}, JOB | {"video_id": 5}, []):
        assert not job.valid(bad)


def test_cloud_keys_stay_on_the_server_and_only_code_is_sent():
    service = (ROOT / "infra/cloud/service.py").read_text(encoding="utf-8")
    assert "requires_proxy_auth=True" in service and "retries=0" in service
    assert 'CODE = ("domain", "stats", "adapters", "infra", "config", "analysis")' in service
    for f in (ROOT / "web").rglob("*.ts*"):
        if "node_modules" in f.parts or ".next" in f.parts:
            continue
        text = f.read_text(encoding="utf-8")
        assert "NEXT_PUBLIC_MODAL" not in text
        if "process.env.MODAL" in text or "cloudConfig(process.env)" in text:
            assert f.as_posix().endswith("app/api/analyse/route.ts")
