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
             "last_s": t.last_s, "seen_s": t.seen_s, "x": t.x, "y": t.y, "role": t.role} for t in tracks]


def hints_payload(hints: list, tracks: list[TrackSummary], limit: int = 200) -> list[dict]:
    """片段合併的提示（domain/stitching.py 的 Hint）→ report_video_job 的 p_hints。
    只送兩個編號都有列給球隊管理員的（太短的碎片網站上看不到，問了也沒辦法答）。"""
    shown = {t.track for t in tracks}
    ok = [h for h in hints if h.a in shown and h.b in shown and h.a != h.b]
    pairs: dict[float, int] = {}
    for h in ok:
        if h.kind == "crossing":
            pairs[h.t] = pairs.get(h.t, 0) + 1
    out, seen = [], set()
    for h in ok:
        kind = h.kind
        if kind == "crossing" and pairs[h.t] < 2:      # 另一半沒列出來：當成「可能是同一人」來問
            kind = "same"
        if (h.a, h.b) in seen:
            continue
        seen.add((h.a, h.b))
        out.append({"a_no": h.a, "b_no": h.b, "kind": kind, "t": round(h.t, 1), "score": round(h.score, 3)})
    return out[:limit]


def thumbs_payload(thumbs: list[dict], tracks: list[TrackSummary], limit: int = 300) -> list[dict]:
    """v3.1.2 小圖 → report_video_job 的 p_thumbs：只送有列出來的編號、每張最多 3 張、不合格的丟掉（0019 會整包退回）。"""
    shown = {t.track for t in tracks}
    out, seen = [], set()
    for th in thumbs:
        key = (th.get("track_no"), th.get("idx"))
        jpeg = th.get("jpeg") or ""
        if key[0] in shown and key[1] in (0, 1, 2) and key not in seen and 100 <= len(jpeg) <= 8000 and jpeg.startswith("/9j/"):
            seen.add(key)
            out.append({"track_no": key[0], "idx": key[1], "t": round(float(th.get("t", 0)), 1), "jpeg": jpeg})
    return out[:limit]
