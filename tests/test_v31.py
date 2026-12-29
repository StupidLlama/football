"""v3.1 球員追蹤：Core 規則（整理、分隊）、準確度計算、翻譯、0017 權限、Colab 流程（YOLO 用假的）。"""
import re
from pathlib import Path

import pytest

from adapters.video import hex_color, phase_progress, tracks_payload
from domain.tracking import BALL, PLAYER, Detection, TrackingRules, screen_area, split_teams, summarize
from domain.video import VideoInfo
from stats.tracking_eval import evaluate, iou, match_frame, passes

ROOT = Path(__file__).resolve().parent.parent
MIG17 = (ROOT / "supabase" / "migrations" / "0017_tracks.sql").read_text(encoding="utf-8")
RED, BLUE = (200, 30, 30), (30, 30, 200)
RULES = TrackingRules(sample_fps=1, min_track_seconds=3, max_tracks=10)


def _dets(track: int, n: int, color, x=0.5, y=0.5, start=0.0) -> list[Detection]:
    return [Detection(start + i, track, PLAYER, x, y, 0.02, 0.06, 0.9, color) for i in range(n)]


def test_summarize_drops_short_tracks_and_ball():
    dets = _dets(1, 10, RED) + _dets(2, 2, BLUE) + [Detection(1, 5, BALL, .5, .5, .01, .01, .8)] + _dets(3, 5, BLUE, start=20)
    rows = summarize(dets, RULES)
    assert [r.track for r in rows] == [1, 3]           # 看得最久的在前面；2 太短；球不算
    assert rows[0].seen_s == 10 and rows[1].first_s == 20 and rows[1].last_s == 24


def test_teams_split_by_shirt_color():
    near_red, near_blue = (190, 40, 35), (40, 35, 190)
    assert split_teams([RED, BLUE, near_red, near_blue, RED]) == ["A", "B", "A", "B", "A"]   # 人多的叫 A
    assert split_teams([RED, None]) == [None, None]
    assert split_teams([RED, RED]) == ["A", "A"]


def test_max_tracks_limit():
    dets = [d for k in range(20) for d in _dets(k, 5 + k, RED)]
    assert len(summarize(dets, RULES)) == 10


def test_screen_area():
    assert screen_area(0.1, 0.1) == "左上" and screen_area(0.5, 0.5) == "中間"
    assert screen_area(0.9, 0.5) == "右邊" and screen_area(0.5, 0.9) == "中下"


def test_iou_and_matching():
    assert iou((0, 0, 10, 10), (0, 0, 10, 10)) == 1
    assert iou((0, 0, 10, 10), (20, 20, 5, 5)) == 0
    pairs = match_frame({1: (0, 0, 10, 10), 2: (50, 50, 10, 10)}, {9: (1, 1, 10, 10), 8: (100, 100, 5, 5)})
    assert pairs == {1: 9}


def test_evaluate_detection_rate_and_id_switches():
    box = (0, 0, 10, 10)
    truth = {f: {1: box} for f in range(1, 11)}
    ours = {f: {7 if f <= 5 else 8: box} for f in range(1, 10)}   # 第 6 格換號，第 10 格沒框到
    s = evaluate(truth, ours, fps=1)
    assert s.truth_boxes == 10 and s.matched == 9 and s.id_switches == 1
    assert abs(s.detection_rate - 0.9) < 1e-9
    assert passes(s, 0.9, 100) and not passes(s, 0.95, 100)


def test_payload_and_progress():
    rows = summarize(_dets(4, 5, (255, 0, 16)), RULES)
    p = tracks_payload(rows)[0]
    assert p["track_no"] == 4 and p["color"] == "#ff0010" and set(p) == {
        "track_no", "team", "color", "first_s", "last_s", "seen_s", "x", "y", "role"}   # role：v3.1.2（0020）
    assert hex_color(None) is None
    info = VideoInfo(1920, 1080, 25, 100)
    assert phase_progress(0, info, 30, 99) == 30 and phase_progress(100, info, 30, 99) == 99
    assert phase_progress(50, info, 0, 29) == 14


def test_payload_keys_match_database():
    cols = re.search(r"as r\((.*?)\);", MIG17, re.S).group(1)
    names = {c.strip().split()[0] for c in cols.split(",")}
    assert names == {"track_no", "team", "color", "first_s", "last_s", "seen_s", "x", "y"}


def test_0017_permissions():
    assert "alter table public.video_tracks enable row level security" in MIG17
    assert "create trigger video_tracks_season_guard" in MIG17
    assert not re.search(r"grant [^;]*(insert|update|delete)[^;]* on public\.video_tracks", MIG17)
    for fn in re.findall(r"create or replace function public\.(\w+)\(", MIG17):
        head = MIG17[MIG17.index(f"function public.{fn}("):]
        assert "set search_path = public" in head[:head.index("$$")], fn
    revoked = re.search(r"revoke all on function(.*?)from public, anon;", MIG17, re.S).group(1)
    assert "public.assign_video_track(" in revoked and "public.report_video_job(" in revoked
    assert re.search(r"grant execute on function public\.assign_video_track\(uuid, uuid\) to authenticated;", MIG17)


def test_architecture_core_has_no_tools():
    for f in ("domain/tracking.py", "stats/tracking_eval.py"):
        text = (ROOT / f).read_text(encoding="utf-8")
        assert "import cv2" not in text and "ultralytics" not in text and "numpy" not in text, f


@pytest.mark.parametrize("light, fixed", [(120, None), (30, "bright")])      # v3.4：只有很暗的影片先調亮
def test_run_reports_tracks(monkeypatch, tmp_path, light, fixed):
    pytest.importorskip("scipy")     # v3.2 重新編號要用
    """Colab 流程：品質檢查 → 追蹤（YOLO 用假的）→ 完成時一起回報追蹤編號，每一格存 CSV。"""
    pytest.importorskip("cv2")
    import analysis.run_job as rj
    import infra.video.quality as q
    import infra.video.tracker as tr
    from domain.video import FrameSample

    info = VideoInfo(1920, 1080, 25, 120)
    good = FrameSample(sharpness=500, brightness=light, shake=2, has_lines=True)
    monkeypatch.setattr(q, "probe", lambda path: info)
    monkeypatch.setattr(q, "scan", lambda path, every, cb: (cb(0), cb(60), (info, [good] * 5))[-1])

    def fake_track(path, sample_fps, model, imgsz, conf, cb, tracker="bytetrack.yaml", reid_fps=0, reid_weights="", watch=None, people_every=1, fix=None, numbers=False):
        assert getattr(fix, "__name__", None) == fixed
        for i in range(200):
            cb(i / 5 * 3)
            yield Detection(i / 5, 3, PLAYER, .2, .8, .02, .06, .9, RED)
            yield Detection(i / 5, 4, PLAYER, .8, .2, .02, .06, .9, BLUE)
    monkeypatch.setattr(tr, "track", fake_track)
    sent = []
    monkeypatch.setattr(rj, "send", lambda conn, payload: sent.append(payload) or {"status": "ok"})
    video = tmp_path / "比賽.mp4"
    video.write_bytes(b"")
    rj.run(str(video), {}, tracking=True)
    done = sent[-1]
    assert done["p_status"] == "done" and {t["track_no"] for t in done["p_tracks"]} == {1, 2}   # v3.1.1 合併後重新編號
    assert all(p["p_progress"] <= 99 for p in sent[:-1]) and max(p["p_progress"] for p in sent[:-1]) >= 90
    assert (tmp_path / "比賽.tracks.csv").exists()
    assert len(tr.read_csv(tmp_path / "比賽.tracks.csv")) == 400
    assert len(tr.read_csv(tmp_path / "比賽.stitched.csv")) == 400      # v3.1.1 合併後的


def test_bright_lifts_dark_frames_only():
    np = pytest.importorskip("numpy")
    pytest.importorskip("cv2")
    from infra.video.quality import bright
    dim, day = np.full((64, 64, 3), 30, np.uint8), np.full((64, 64, 3), 130, np.uint8)
    assert 60 < bright(dim).mean() <= 116 and (bright(day) == day).all()


def test_eval_reads_mot(tmp_path):
    from analysis.eval_tracking import ours_to_frames, read_mot
    gt = tmp_path / "gt.txt"
    gt.write_text("1,1,10,10,20,40,1,1,1\n1,2,100,100,20,40,1,1,1\n2,1,12,10,20,40,1,1,1\n")
    frames = read_mot(gt)
    assert frames[1][2] == (100, 100, 20, 40) and len(frames[2]) == 1
    ours = ours_to_frames([Detection(0, 5, PLAYER, 0.5, 0.5, 0.1, 0.2, .9)], 200, 100, 25)
    assert ours == {1: {5: (90.0, 40.0, 20.0, 20.0)}}


def test_notebook_installs_tracker_and_uses_gpu():
    import json
    nb = json.loads((ROOT / "analysis" / "potato_v3.ipynb").read_text(encoding="utf-8"))
    code = "".join(nb["cells"][1]["source"])
    assert "pip -q install ultralytics" in code and nb["metadata"].get("accelerator") == "GPU"


def test_tracker_settings_file():
    """config/ 裡的 ByteTrack 設定欄位要跟 Ultralytics 內建的一樣；沒有的檔名交給 Ultralytics。"""
    from infra.video.tracker import tracker_file
    keys = {"tracker_type", "track_high_thresh", "track_low_thresh", "new_track_thresh", "track_buffer",
            "match_thresh", "fuse_score"}
    text = (ROOT / "config" / "bytetrack_potato.yaml").read_text(encoding="utf-8")
    found = {line.split(":")[0].strip() for line in text.splitlines() if line.strip() and not line.startswith("#")}
    assert found == keys
    assert tracker_file("bytetrack_potato.yaml").endswith("config/bytetrack_potato.yaml".replace("/", __import__("os").sep))
    assert tracker_file("bytetrack.yaml") == "bytetrack.yaml"
    bot = (ROOT / "config" / "botsort_potato.yaml").read_text(encoding="utf-8")
    bot_keys = {line.split(":")[0].strip() for line in bot.splitlines() if line.strip() and not line.startswith("#")}
    assert bot_keys == keys | {"gmc_method", "proximity_thresh", "appearance_thresh", "with_reid", "model"}


def test_ids_per_player():
    from analysis.tune_tracking import ids_per_player
    truth = {1: {7: (0, 0, 10, 10)}, 2: {7: (1, 0, 10, 10)}, 3: {7: (2, 0, 10, 10)}}
    ours = {1: {100: (0, 0, 10, 10)}, 2: {100: (1, 0, 10, 10)}, 3: {101: (2, 0, 10, 10)}}
    assert ids_per_player(truth, ours) == (2.0, 2)
