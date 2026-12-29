"""在自己的電腦跑一次完整分析，不連網站：結果都存在影片旁邊（拿沒看過的影片考試用）。

    python -m analysis.local_run D:/exam/128057.mp4 --net D:/ball_net.pt

只改了編號或分隊的規則、不用重新找人的時候（不看影片、不用顯示卡，直接讀 .tracks.csv；球照舊）：
    python -m analysis.local_run D:/exam/128057.mp4 --again

除了平常的 .tracks.csv、.stitched.csv，另外存 <影片>.web.json（網站會收到的編號清單）和 <影片>.first.jpg（第一格，點場地用）。
接著用 node web/scripts/squad_check.ts 算球場圖上的數字。
"""
import argparse
import json
import time
from pathlib import Path

from analysis import run_job


def web_tracks(rows: list[dict]) -> list[dict]:
    """report_video_job 的 p_tracks → 網站從資料庫讀到的樣子。"""
    return [{"id": str(r["track_no"]), "video_id": "local", "team_side": r["team"], "player_id": None, "split_from": None, "split_at": None}
            | {k: v for k, v in r.items() if k != "team"} for r in rows]


def again(video: Path) -> None:
    """從 .tracks.csv 重新編號、分隊、分角色，寫 .stitched.csv 和 .web.json。"""
    from adapters.video import tracks_payload
    from domain.roles import assign_roles
    from domain.stitching import suggest
    from domain.tracking import summarize
    from infra.config import load_follow, load_roles, load_stitching, load_tracking
    from infra.video.follow import renumber
    from infra.video.tracker import read_csv, write_csv
    srules = load_stitching(aspect=4096 / 1080)      # SoccerTrack 的考試影片都是這個比例
    glued = suggest(renumber(read_csv(video.with_suffix(".tracks.csv")), load_follow(), srules), srules)
    tracks = assign_roles(glued.detections, summarize(glued.detections, load_tracking()[0]), load_roles(), srules)
    write_csv(video.with_suffix(".stitched.csv"), glued.detections, slim=True)
    video.with_suffix(".web.json").write_text(json.dumps(web_tracks(tracks_payload(tracks)), ensure_ascii=False), encoding="utf-8")
    print(f"{glued.people} 個編號；列出 {len(tracks)} 個")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video", type=Path)
    ap.add_argument("--net", default="", help="自己訓練的找球模型（沒寫 = 設定檔的）")
    ap.add_argument("--again", action="store_true", help="不重新找人，直接讀上次的 .tracks.csv")
    a = ap.parse_args()
    if a.again:
        return again(a.video)
    if a.net:
        conf = run_job.load_ball_net()[1]
        run_job.load_ball_net = lambda *_: (a.net, conf)
    got: dict = {}

    def keep(_conn: dict, payload: dict) -> dict:
        got.update(payload)
        return {"status": "ok"}
    run_job.send = keep          # 不連網站

    import cv2
    cap = cv2.VideoCapture(str(a.video))
    ok, img = cap.read()
    cap.release()
    if ok:
        a.video.with_suffix(".first.jpg").write_bytes(cv2.imencode(".jpg", img)[1].tobytes())      # imwrite 在 Windows 不認得中文路徑
    began = time.perf_counter()
    run_job.run(str(a.video), {}, tracking=True)
    a.video.with_suffix(".web.json").write_text(json.dumps(web_tracks(got.get("p_tracks", [])), ensure_ascii=False), encoding="utf-8")
    print(f"整場跑了 {time.perf_counter() - began:.0f} 秒")


if __name__ == "__main__":
    main()
