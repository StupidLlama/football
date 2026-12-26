"""v3.3 雲端機器跟 Google Drive 說話（Tools shell）：下載影片、把結果放回同一個資料夾。只用標準函式庫。

權杖是使用者在網站上按「允許」拿到的（drive.file：只碰得到這個網站放進去的檔案，約 1 小時有效）。
權杖不寫進任何檔案、紀錄或錯誤訊息。DriveProblem 的文字會直接給使用者看，所以要白話。
"""
import http.client
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://www.googleapis.com/drive/v3/files"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"
MAX_BYTES = 20 * 1024 ** 3        # 跟網站 lib/drive.ts 的 MAX_BYTES 一樣
EXTENSIONS = {".mp4", ".mov", ".m4v", ".mkv"}
CHUNK = 8 * 1024 * 1024
TRIES = 5


class DriveProblem(Exception):
    """給使用者看的原因。"""


def _open(req: urllib.request.Request, timeout: float = 60):
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise DriveProblem("Google Drive 的允許過期了，請在比賽頁再按一次開始分析。") from None
        if e.code == 404:
            raise DriveProblem("在你的 Google Drive 找不到這支影片，可能被刪掉了。") from None
        raise


def _get(token: str, url: str, headers: dict | None = None) -> urllib.request.Request:
    return urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"} | (headers or {}))


def safe_name(name: str) -> str:
    """Drive 的檔名什麼字都可以有；存到機器上之前只留檔名、拿掉危險的字。"""
    name = re.sub(r"[\x00-\x1f/\\:]", "_", name).lstrip(".").strip() or "video"
    stem, ext = Path(name).stem, Path(name).suffix.lower()
    return stem.encode()[:150].decode(errors="ignore") + ext


def _meta(token: str, file_id: str) -> dict:
    url = f"{API}/{urllib.parse.quote(file_id, safe='')}?fields=id,name,size,trashed,parents,appProperties"
    with _open(_get(token, url)) as r:
        return json.loads(r.read())


def echo(token: str, file_id: str, folder: Path) -> str:
    """測試連線：讀網站放的小文字檔，把同樣的字寫成一個新檔放在旁邊。回傳新檔的 id（網站讀完會把兩個都刪掉）。"""
    info = _meta(token, file_id)
    if int(info.get("size", 0)) > 1000:              # 只收測試檔，不會不小心把影片整支讀進來
        raise DriveProblem("這不是測試用的檔案。")
    with _open(_get(token, f"{API}/{urllib.parse.quote(info['id'], safe='')}?alt=media")) as r:
        word = r.read(1000)
    reply = folder / "cloud-reply.txt"
    reply.write_bytes(word)
    return upload(token, reply, info, kind="test")


def file_info(token: str, file_id: str) -> dict:
    info = _meta(token, file_id)
    if info.get("trashed"):
        raise DriveProblem("這支影片在你的 Google Drive 垃圾桶裡，請先還原。")
    if Path(info.get("name", "")).suffix.lower() not in EXTENSIONS or not 0 < int(info.get("size", 0)) <= MAX_BYTES:
        raise DriveProblem("這個檔案不能分析（要 mp4、mov、m4v 或 mkv，最大 20 GB）。")
    return info


def download(token: str, info: dict, folder: Path) -> Path:
    """下載到 folder。斷線就從斷掉的地方接著下載，連續 5 次沒有進度才放棄。"""
    path, total = folder / safe_name(info["name"]), int(info["size"])
    url = f"{API}/{urllib.parse.quote(info['id'], safe='')}?alt=media"
    failed = 0
    with path.open("wb") as f:
        while f.tell() < total:
            at = f.tell()
            try:
                with _open(_get(token, url, {"Range": f"bytes={at}-"} if at else {})) as r:
                    if at and r.status != 206:      # 沒有照範圍給：從頭寫，才不會接錯
                        f.seek(0)
                        f.truncate()
                    while chunk := r.read(CHUNK):
                        f.write(chunk)
            except (OSError, http.client.HTTPException):
                pass                                # 下面用「有沒有前進」決定要不要再試
            failed = 0 if f.tell() > at else failed + 1
            if failed >= TRIES:
                raise DriveProblem("從你的 Google Drive 下載影片一直失敗，請晚一點再試。")
            if f.tell() < total:
                time.sleep(2 ** failed)
        if f.tell() != total:
            raise DriveProblem("下載的影片大小不對，請再試一次。")
    return path


def upload(token: str, path: Path, video: dict, kind: str = "stitched", run: str = "") -> str:
    """把結果檔放到影片旁邊，標上是哪一場比賽、哪一支影片、哪一次分析（run）。回傳新檔案的 id。"""
    props = {k: v for k, v in (video.get("appProperties") or {}).items() if k == "potatoMatch"}
    meta = {"name": path.name, "appProperties": props | {"potatoVideo": video["id"], "potatoKind": kind} | ({"potatoRun": run} if run else {})}
    if video.get("parents"):
        meta["parents"] = video["parents"][:1]
    size, mime = path.stat().st_size, "text/csv" if path.suffix == ".csv" else "text/plain"
    start = urllib.request.Request(f"{UPLOAD}?uploadType=resumable&fields=id", data=json.dumps(meta).encode(), method="POST", headers={
        "Authorization": f"Bearer {token}", "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)})
    with _open(start) as r:
        session = r.headers["Location"]
    if urllib.parse.urlsplit(session)[:2] != urllib.parse.urlsplit(UPLOAD)[:2]:   # 權杖不會送去，但結果檔也只給 Google
        raise DriveProblem("Google Drive 不讓我們存結果。")
    with path.open("rb") as f:
        put = urllib.request.Request(session, data=f, method="PUT", headers={"Content-Length": str(size), "Content-Type": mime})
        with _open(put, timeout=600) as r:
            return json.loads(r.read())["id"]
