"""v3.0 影片分析（在 Colab 跑）：品質檢查 → 把進度和結果回報給網站。

Colab 筆記本 analysis/potato_v3.ipynb 只有一格，會呼叫 colab_main()：
    1. 貼上網站比賽頁的連線碼（pv_ 開頭）
    2. 從 Drive 裡的影片清單選一支（最新的在最上面）
    3. 開始品質檢查，網站比賽頁會自動顯示進度

在自己電腦也能跑：
    py analysis/run_job.py <影片路徑> <連線碼>

連線碼 = 分析權杖（pv_ 開頭），只能回報那一次分析，不能讀任何資料。
回報到哪個網站寫在 config/settings.toml 的 [colab]（公開的網址和 publishable key）。
舊版連線碼（JSON：{"url", "key", "token"}）也還能用。
"""
import json
import os
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Callable

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from adapters.video import failed, hints_payload, phase_progress, report, thumbs_payload, tracks_payload  # noqa: E402
from domain.ball import find_ball  # noqa: E402
from domain.roles import assign_roles  # noqa: E402
from domain.stitching import stitch, suggest  # noqa: E402
from domain.tracking import PLAYER, summarize  # noqa: E402
from domain.video import HARD, REJECT, Verdict, VideoInfo, check_info, judge  # noqa: E402
from infra.config import load_ball, load_ball_net, load_colab, load_follow, load_roles, load_stitching, load_tracking, load_video  # noqa: E402

VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".avi", ".m4v"}


def parse_connection(text: str) -> dict:
    """連線碼：pv_ 開頭的權杖（網站位置從設定檔來），或舊版的 JSON。"""
    text = (text or "").strip()
    if text.startswith("pv_"):
        c = load_colab() | {"token": text}
    else:
        try:
            c = json.loads(text)
        except ValueError:
            raise ValueError("連線碼不對：請從網站比賽頁按「複製連線碼」再貼一次") from None
    if not (str(c.get("url", "")).startswith("https://") and c.get("key") and str(c.get("token", "")).startswith("pv_")):
        raise ValueError("連線碼不完整：請從網站比賽頁重新複製")
    return c


def send(conn: dict, payload: dict) -> dict:
    """呼叫 report_video_job；網路斷掉重試 3 次。"""
    body = json.dumps({"p_token": conn["token"], **payload}).encode()
    req = urllib.request.Request(f"{conn['url'].rstrip('/')}/rest/v1/rpc/report_video_job", data=body, method="POST",
                                 headers={"apikey": conn["key"], "Content-Type": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
    return {}


def can_track() -> bool:
    try:
        import ultralytics  # noqa: F401
        return True
    except ImportError:
        return False


class TooSlow(Exception):
    """跑得比預期久很多：停下來，不要一直用雲端的額度。"""


def _ball_finder(tools: dict, video: str, fix=None):
    """找球的工具；[ball] on = false 或載不起來就照舊（只有 YOLO＋ByteTrack 找到的）。look 出錯不能讓整場分析停下來。"""
    on, rules, seeing = load_ball()
    if not on:
        return None, rules, None
    from infra.video.ball import BallFinder, NetBallFinder
    net, conf = load_ball_net()
    finder = None
    if net and Path(net).is_file():
        try:
            finder = NetBallFinder(net, video, conf, fix=fix)
        except Exception as e:  # noqa: BLE001
            print(f"（找球的模型載不起來：{type(e).__name__}，用原本的找法）")
    finder = finder or BallFinder(tools.get("model", "yolo11s.pt"), **seeing)
    broken: list[str] = []

    def look(t: float, img, people: list) -> None:
        if broken:
            return
        try:
            finder.look(t, img, people)
        except Exception as e:  # noqa: BLE001
            broken.append(type(e).__name__)
            print(f"\n（找球停下來了：{broken[0]}，不影響球員）")
    return finder, rules, look


def run(video: str, conn: dict, tracking: bool = False, budget: Callable[[VideoInfo], float] | None = None) -> Verdict:
    """品質檢查（v3.0）；tracking=True 再做 YOLO＋ByteTrack 追蹤（v3.1），把追蹤編號一起回報。
    budget（v3.3 雲端用）：這支影片最多可以跑幾秒，超過就丟出 TooSlow。"""
    from infra.video.quality import bright, probe, scan   # 只有真的跑影片才需要 OpenCV

    rules, every = load_video()
    name = {"p_file_name": Path(video).name[:200]}   # 只送檔名，不送資料夾路徑
    try:
        info = probe(video)
        if not (info.width and info.height and info.fps and info.seconds):
            raise ValueError("unreadable")
    except ValueError:
        verdict = Verdict(REJECT, ("unreadable",))
        send(conn, report(VideoInfo(0, 0, 0, 0), verdict) | {"p_width": None, "p_height": None} | name)
        return verdict

    # 解析度、幀率、長度不合格就直接拒絕，不用把整場掃完
    early = check_info(info, rules)
    if HARD & set(early):
        verdict = Verdict(REJECT, early)
        r = send(conn, report(info, verdict) | name)
        print(f"結果：{verdict.grade} {list(verdict.reasons)}（網站回應 {r.get('status')}）")
        return verdict

    last = [-1]
    stop_at = time.monotonic() + budget(info) if budget else float("inf")

    def reporter(start: int, end: int, label: str):
        def on_progress(t: float) -> None:
            if time.monotonic() > stop_at:
                raise TooSlow
            p = phase_progress(t, info, start, end)
            if p >= last[0] + 2:   # 每 2% 回報一次
                first = last[0] < 0
                last[0] = p
                r = send(conn, {"p_status": "processing", "p_progress": p, "p_width": info.width, "p_height": info.height,
                                "p_fps": info.fps, "p_seconds": info.seconds} | (name if first else {}))
                if r.get("status") != "ok":   # 網站上取消了、權杖過期
                    raise SystemExit(f"\n網站回應 {r.get('status')}：這次分析已經取消或連線碼失效，停止。")
                print(f"\r{label} {p}%", end="", flush=True)
        return on_progress

    quality_end = 29 if tracking else 99
    on_quality = reporter(0, quality_end, "品質檢查")
    on_quality(0)
    _, samples = scan(video, every, on_quality)
    verdict = judge(info, samples, rules)
    extra: dict = {}

    if tracking and verdict.grade != REJECT:
        from infra.video.tracker import read_csv, track, write_csv
        trules, tools = load_tracking()
        follow = load_follow()
        # 新的編號方法自己會編，不用 ByteTrack 先過一次（它會丟掉一些框，每秒格數少的時候丟更多）
        tracker, people_every = ("", int(tools.get("people_every", 1))) if follow.on else (str(tools.get("tracker", "bytetrack.yaml")), 1)
        old_csv = Path(video).with_suffix(".tracks.csv")
        if old_csv.is_file() and not _has_gpu():
            # v3.1.2：沒有 GPU（Colab 用量到上限）但上次跑過 → 直接用上次的每格結果，重新合併、分角色、截小圖（幾分鐘）
            print(f"\n品質：{verdict.grade} {list(verdict.reasons)}；沒有 GPU，用上次的追蹤結果 {old_csv.name}（不重跑 YOLO）")
            dets = read_csv(old_csv)
        else:
            print(f"\n品質：{verdict.grade} {list(verdict.reasons)}；開始找球員和球")
            fix = bright if "dark" in verdict.reasons else None   # v3.4：只有很暗的影片先調亮；正常的調了反而少看到球
            finder, brules, look = _ball_finder(tools, video, fix)
            dets = list(track(video, trules.sample_fps, tools.get("model", "yolo11s.pt"), int(tools.get("imgsz", 1280)),
                              float(tools.get("conf", 0.25)), reporter(30, 99, "追蹤球員"),
                              tracker=tracker, people_every=people_every,
                              reid_fps=float(tools.get("reid_fps", 0)), reid_weights=str(tools.get("reid_weights", "")), watch=look, fix=fix,
                              numbers=bool(tools.get("numbers", False))))
            if finder:   # v3.3 比賽用的那顆球：換掉 YOLO＋ByteTrack 找的（大多是場邊的備用球）
                balls = find_ball(finder.done(), [d for d in dets if d.kind == PLAYER], info.width / info.height, brules)
                dets = sorted([d for d in dets if d.kind == PLAYER] + balls, key=lambda d: d.t)
                print(f"\n球：看得到 {len({d.t for d in balls}) / max(1, len({d.t for d in dets})):.0%} 的時間")
        srules = load_stitching(aspect=info.width / info.height if info.height else None)
        if follow.on:   # v3.2 重新編號：同一批框，看跑動方向＋長相，全部的人一起配（不用 GPU）
            from infra.video.follow import renumber
            glued = suggest(renumber(dets, follow, srules), srules)
        else:
            glued = stitch(dets, srules)
        # v3.1.2：重新分隊（只看色調）＋猜誰是裁判、門將、場邊的人（網站分開列）
        tracks = assign_roles(glued.detections, summarize(glued.detections, trules), load_roles(), srules)
        extra = {"p_tracks": tracks_payload(tracks), "p_hints": hints_payload(glued.hints, tracks)}
        try:   # v3.1.2 每個編號 3 張小圖（只有球隊管理員看得到、30 天後刪掉）；失敗不影響其他結果
            from domain.snapshots import pick_shots
            from infra.video.thumbs import make_thumbs
            from domain.stitching import team_labels
            labels = team_labels([d for d in glued.detections if d.kind == "player" and d.track >= 0], srules)
            shots = pick_shots(glued.detections, [t.track for t in tracks],
                               aspect=info.width / info.height if info.height else 1.0,
                               team_of=lambda d: labels.get(id(d)))   # 混了兩隊的編號，只從主要隊伍挑
            extra["p_thumbs"] = thumbs_payload(make_thumbs(video, shots), tracks)
            print(f"\n小圖：{len(extra['p_thumbs'])} 張")
        except Exception as e:  # noqa: BLE001
            print(f"\n（小圖做不出來：{type(e).__name__}，不影響追蹤結果）")
        print(f"\n片段合併：{glued.pieces} 段 → {glued.people} 個編號；列出 {len(tracks)} 個，"
              f"{len(extra['p_hints'])} 題留給球隊管理員")
        try:   # 每一格的結果存在影片旁邊（使用者自己的 Drive），v3.2 算跑動距離會用到；不送到網站
            write_csv(Path(video).with_suffix(".tracks.csv"), dets)                        # 原始（調整合併規則用）
            write_csv(Path(video).with_suffix(".stitched.csv"), glued.detections, slim=True)          # 合併後（網站用這個）
            print("\n每一格的追蹤結果存在影片旁邊：.tracks.csv（合併後的是 .stitched.csv）")   # 不印檔名：雲端的紀錄會留下來
        except OSError as e:
            print(f"\n（追蹤結果存不了檔：{type(e).__name__}，不影響網站結果）")
        print(f"找到 {len(tracks)} 個追蹤編號（看得到 {trules.min_track_seconds:g} 秒以上的）")

    r = send(conn, report(info, verdict) | extra)
    print(f"\n結果：{verdict.grade} {list(verdict.reasons)}（網站回應 {r.get('status')}）")
    return verdict


def find_videos(root: str, max_depth: int = 4) -> list[Path]:
    """Drive 裡的影片，最新的在前面。只往下找幾層，避免 Drive 很大時找太久。"""
    found = []
    base = Path(root)
    for folder, dirs, files in os.walk(base):
        depth = len(Path(folder).relative_to(base).parts)
        if depth >= max_depth:
            dirs[:] = []
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        found += [Path(folder) / f for f in files if Path(f).suffix.lower() in VIDEO_EXTS]
    return sorted(found, key=lambda p: p.stat().st_mtime, reverse=True)


def choose(videos: list[Path], answer: str) -> Path:
    """選單的回答：直接 Enter = 第 1 支；數字 = 第幾支；也可以直接貼完整路徑。"""
    answer = answer.strip().strip("'\"")
    if not answer:
        return videos[0]
    if answer.isdigit() and 1 <= int(answer) <= len(videos):
        return videos[int(answer) - 1]
    if Path(answer).exists():
        return Path(answer)
    raise ValueError("沒有這個選項：請輸入清單上的數字")


def _has_gpu() -> bool:
    try:
        import torch
        return bool(torch.cuda.is_available())
    except Exception:  # noqa: BLE001
        return False


def colab_main(root: str = "/content/drive/MyDrive", show: int = 15) -> None:
    from getpass import getpass

    conn = parse_connection(getpass("① 貼上網站的連線碼（打的字不會顯示），按 Enter："))
    videos = find_videos(root)
    if not videos:
        raise SystemExit("在你的 Google Drive 找不到影片（mp4、mov…）。先把比賽影片放進 Drive 再執行一次。")
    print("\n② 你 Drive 裡的影片（最新的在最上面）：")
    for i, v in enumerate(videos[:show], 1):
        st = v.stat()
        print(f"  {i:>2}. {v.name}  ({st.st_size / 1e9:.1f} GB，{datetime.fromtimestamp(st.st_mtime):%m/%d %H:%M})")
    video = choose(videos, input("選第幾支？（直接按 Enter = 第 1 支）："))
    tracking = can_track()
    if not tracking:
        print("（沒有裝 ultralytics：這次只做品質檢查，不追蹤球員）")
    print(f"\n③ 開始：{video.name}（網站比賽頁會自動顯示進度，這個分頁不要關）")
    try:
        run(str(video), conn, tracking=tracking)
    except Exception as e:
        send(conn, failed(type(e).__name__))   # 只回報錯誤種類，不送檔案路徑
        raise


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    conn = parse_connection(sys.argv[2])
    try:
        run(sys.argv[1], conn)
    except Exception as e:
        send(conn, failed(type(e).__name__))
        raise


if __name__ == "__main__":
    main()
