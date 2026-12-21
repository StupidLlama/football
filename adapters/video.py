"""影片品質結果的翻譯（Translate shell，v3.0）：Core 的 Verdict → 回報給資料庫 report_video_job 的參數。"""
from domain.tracking import TrackSummary
from domain.video import Verdict, VideoInfo


def progress(seconds_done: float, info: VideoInfo) -> int:
    """進度 = 看到第幾秒 ÷ 影片總長，0–99（100 留給「完成」）。"""
    if info.seconds <= 0:
        return 0
    return max(0, min(99, int(seconds_done / info.seconds * 100)))


def report(info: VideoInfo, verdict: Verdict) -> dict:
    return {"p_status": "done", "p_progress": 100, "p_grade": verdict.grade, "p_reasons": list(verdict.reasons),
            "p_width": info.width, "p_height": info.height, "p_fps": info.fps, "p_seconds": info.seconds}


def failed(error: str) -> dict:
    """失敗：只回報一句短的原因（不要把整段錯誤訊息、檔案路徑送出去）。"""
    return {"p_status": "failed", "p_error": error[:200]}




# ---------- v3.1 追蹤 ----------


def phase_progress(seconds_done: float, info: VideoInfo, start: int, end: int) -> int:
    """分段的進度：品質檢查佔 start–end 的一段，追蹤佔另一段（例如 0–29、30–99）。"""
    if info.seconds <= 0:
        return start
    frac = max(0.0, min(1.0, seconds_done / info.seconds))
    return max(0, min(99, start + int(frac * (end - start))))


def hex_color(color: tuple[int, int, int] | None) -> str | None:
    return None if color is None else "#{:02x}{:02x}{:02x}".format(*color)


def tracks_payload(tracks: list[TrackSummary]) -> list[dict]:
    """追蹤摘要 → report_video_job 的 p_tracks（每個編號一行，沒有畫面、沒有名字）。"""
    return [{"track_no": t.track, "team": t.team, "color": hex_color(t.color), "first_s": t.first_s,
             "last_s": t.last_s, "seen_s": t.seen_s, "x": t.x, "y": t.y} for t in tracks]
