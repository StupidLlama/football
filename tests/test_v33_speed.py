"""v3.3 省時間、省記憶體：先把影片讀好放著、小圖一格一格做、給網站的檔案瘦身。結果要跟原本一模一樣。"""
from dataclasses import replace

import pytest

from domain.tracking import PLAYER, Detection

cv2 = pytest.importorskip("cv2")
np = pytest.importorskip("numpy")


@pytest.fixture()
def film(tmp_path):
    """30 格的小影片，每一格亮度不同，看得出拿到的是第幾格。"""
    path = tmp_path / "a.avi"
    out = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 10, (64, 48))
    for i in range(30):
        out.write(np.full((48, 64, 3), i * 8, np.uint8))
    out.release()
    return str(path)


def test_read_ahead_gives_every_other_frame_in_order(film):
    from infra.video.tracker import read_ahead
    got = list(read_ahead(film, 2))
    assert [i for i, _ in got] == list(range(0, 30, 2))
    assert all(abs(float(img.mean()) - i * 8) < 3 for i, img in got)


def test_read_ahead_stops_when_we_stop(film):
    """取消、時間到：讀影片的那條執行緒也要跟著停，不能一直卡著。"""
    import threading

    from infra.video.tracker import read_ahead
    before = threading.active_count()
    frames = read_ahead(film, 1, keep=2)
    next(frames)
    frames.close()
    assert threading.active_count() == before


def test_thumbs_are_made_one_frame_at_a_time(film, monkeypatch):
    from infra.video import thumbs
    alive = []
    real = thumbs.read_frames

    def watched(video, times):
        for t, img in real(video, times):
            alive.append(t)
            yield t, img
    monkeypatch.setattr(thumbs, "read_frames", watched)
    d = Detection(0.5, 1, PLAYER, 0.5, 0.5, 0.2, 0.6, 0.9)
    out = thumbs.make_thumbs(film, {2: [d, replace(d, t=2.0)], 1: [replace(d, t=1.0), replace(d, t=2.0)]})
    assert [(s["track_no"], s["idx"], s["t"]) for s in out] == [(1, 0, 1.0), (1, 1, 2.0), (2, 0, 0.5), (2, 1, 2.0)]
    assert alive == [0.5, 1.0, 2.0]                        # 同一格只讀一次


def test_slim_csv_keeps_what_the_website_needs(tmp_path):
    from infra.video.tracker import read_csv, write_csv
    d = Detection(1.0, 7, PLAYER, 0.4, 0.5, 0.01, 0.05, 0.9, (10, 20, 30), tuple(float(i) for i in range(9)), bytes(range(8)))
    full, slim = write_csv(tmp_path / "a.csv", [d]), write_csv(tmp_path / "b.csv", [d], slim=True)
    assert slim.stat().st_size < full.stat().st_size
    back = read_csv(slim)[0]
    assert back == replace(d, look=(0.0, 1.0, 2.0), emb=None)   # 位置、編號、球衣顏色都在；指紋、褲子襪子不留


def test_seen_seconds_follow_the_real_frame_times():
    """設定寫每秒 10 格，25 格的影片其實每秒 12.5 格：看得到幾秒要照實際的時間算。"""
    from domain.tracking import TrackingRules, summarize
    dets = [Detection(round(i * 0.08, 2), 1, PLAYER, 0.5, 0.5, 0.01, 0.05, 0.9) for i in range(500)]
    assert summarize(dets, TrackingRules(sample_fps=10, min_track_seconds=20, max_tracks=100))[0].seen_s == 40.0


def test_ball_knows_where_people_are_between_looks():
    """人隔一格才找一次：沒找的那一格，前後都站在那裡的人也要算在。"""
    from domain.ball import _around
    a, b = Detection(1.0, -1, PLAYER, 0.5, 0.5, 0.01, 0.05, 0.9), Detection(1.16, -1, PLAYER, 0.6, 0.5, 0.01, 0.05, 0.9)
    there = {1.0: [a], 1.16: [b]}
    assert _around(there, [1.0, 1.16], 1.0) == [a] and _around(there, [1.0, 1.16], 1.08) == [a, b]
    assert _around(there, [1.0, 1.16], 2.0) == [] and _around({}, [], 1.0) == []


def test_people_every_other_picture(film, monkeypatch):
    """people_every = 2：找人的模型只看一半的格子，找球的每一格都看得到。"""
    import sys
    import types

    from infra.video import tracker

    class Boxes:
        xywhn, cls, conf = np.array([[0.5, 0.5, 0.1, 0.4]]), np.array([0.0]), np.array([0.9])
        id = None

        def __len__(self): return 1

    looked, watched = [], []

    class FakeYolo:
        def __init__(self, name): pass

        def predict(self, img, **how):
            looked.append(float(img.mean()))
            return [types.SimpleNamespace(boxes=Boxes(), orig_img=img)]
    monkeypatch.setitem(sys.modules, "ultralytics", types.SimpleNamespace(YOLO=FakeYolo))
    got = list(tracker.track(film, 10, tracker="", people_every=2, watch=lambda t, img, people: watched.append((t, len(people)))))
    assert len(looked) == 15 and len(watched) == 30
    assert [d.t for d in got[:3]] == [0.0, 0.2, 0.4] and {d.track for d in got} == {-1}
    assert [n for _, n in watched[:4]] == [1, 0, 1, 0]
