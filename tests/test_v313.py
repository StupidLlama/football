"""v3.1.3：先找人（YOLO，存檔、斷線可以接著跑）、再編號（ByteTrack）。YOLO 用假的。"""
from pathlib import Path

import pytest

from domain.tracking import BALL, PLAYER, Detection

pytest.importorskip("cv2")
import infra.video.tracker as tr  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
RED = (200, 30, 30)
YOLO = (10, "yolo11s.pt", 2560, 0.1)


class Cut(Exception):
    """假裝 Colab 斷線。"""


@pytest.fixture()
def video(tmp_path, monkeypatch):
    """100 秒的假影片，每秒一格、每格兩個人。seen 記下 YOLO 真的看過哪幾秒。"""
    path = tmp_path / "比賽.mp4"
    path.write_bytes(b"12345")
    seen: list[float] = []

    def fake_detect(p, sample_fps, model, imgsz, conf, reid_fps, reid_weights, start_s=0.0):
        for i in range(100):
            if i >= start_s:
                seen.append(i)
                yield float(i), [Detection(float(i), -1, PLAYER, .2, .5, .02, .06, .9, RED),
                                 Detection(float(i), -1, PLAYER, .8, .5, .02, .06, .9, RED)]
    monkeypatch.setattr(tr, "detect", fake_detect)
    return path, seen


def _cut_at(second):
    def on_progress(t):
        if t >= second:
            raise Cut
    return on_progress


def test_finished_boxes_are_reused(video):
    path, seen = video
    assert not tr.boxes_done(path, *YOLO)
    first = tr.find_boxes(str(path), *YOLO)
    assert len(first) == 200 and len(seen) == 100 and tr.boxes_done(path, *YOLO)
    assert tr.find_boxes(str(path), *YOLO) == first and len(seen) == 100      # 沒有再跑 YOLO


def test_cut_off_run_continues(video):
    path, seen = video
    whole = tr.find_boxes(str(path), *YOLO)
    tr.boxes_path(path).unlink()
    seen.clear()
    with pytest.raises(Cut):
        tr.find_boxes(str(path), *YOLO, _cut_at(75))
    assert not tr.boxes_done(path, *YOLO)
    with tr.boxes_path(path).open("a", encoding="utf-8") as f:
        f.write("60.0,-1,play")                        # 寫到一半斷線
    seen.clear()
    assert tr.find_boxes(str(path), *YOLO) == whole      # 跟一次跑完一樣，沒有少、沒有重複
    assert 50 <= seen[0] <= 60                            # 從斷掉前最後一次存檔接著跑
    assert tr.read_csv(tr.boxes_path(path)) == whole


def test_new_settings_or_new_video_start_over(video):
    path, seen = video
    tr.find_boxes(str(path), *YOLO)
    assert not tr.boxes_done(path, 10, "yolo11s.pt", 1280, 0.1)
    path.write_bytes(b"another video")                    # 同檔名、不同影片
    assert not tr.boxes_done(path, *YOLO)
    seen.clear()
    assert len(tr.find_boxes(str(path), *YOLO)) == 200 and len(seen) == 100


def test_full_drive_does_not_stop_the_run(video, monkeypatch, capsys):
    path, _ = video

    def full(*a, **k):
        raise OSError("no space")
    monkeypatch.setattr(tr, "write_csv", full)
    assert len(tr.find_boxes(str(path), *YOLO)) == 200
    assert capsys.readouterr().out.count("存不了") == 1 and not tr.boxes_done(path, *YOLO)


def test_sampling():
    assert tr.sampling(25, 10) == (2, 12.5) and tr.sampling(30, 10) == (3, 10.0) and tr.sampling(5, 10) == (1, 5.0)


@pytest.mark.parametrize("tracker, package", [("bytetrack_potato.yaml", "ultralytics"), ("botsort", "trackers")])
def test_two_players_keep_their_numbers(tracker, package):
    """兩個人各走各的，中間斷 1 秒：編號不變；球不編號；信心太低的雜訊不會有編號。"""
    pytest.importorskip(package)
    boxes = []
    for i in range(100):
        t = round(i / 10, 2)
        if not 40 <= i < 50:
            boxes.append(Detection(t, -1, PLAYER, round(.2 + i * .001, 4), .5, .02, .08, .9, RED))
        boxes.append(Detection(t, -1, PLAYER, round(.8 - i * .001, 4), .5, .02, .08, .8, RED))
        boxes.append(Detection(t, -1, BALL, .5, .5, .005, .01, .5))
        if i == 20:
            boxes.append(Detection(t, -1, PLAYER, .5, .1, .02, .08, .15, RED))
    out = tr.assign_ids(boxes, 10, 1920, 1080, tracker)
    people = [d for d in out if d.kind == PLAYER]
    left, right = ({d.track for d in people if side(d.x)} for side in (lambda x: x < .4, lambda x: x > .6))
    assert len(left) == len(right) == 1 and left != right and min(left | right) >= 0
    assert not [d for d in people if d.conf < .2] and len(people) >= 185
    assert len([d for d in out if d.kind == BALL]) == 100 and [d.t for d in out] == sorted(d.t for d in out)
    assert tr.assign_ids([], 10, 1920, 1080, tracker) == []


def test_boxes_stay_out_of_git():
    text = (ROOT / ".gitignore").read_text(encoding="utf-8")
    assert "*.boxes.csv" in text and "*.boxes.json" in text


def test_empty_answer_file_scores_zero():
    """答案檔是空的（0 分鐘）：不能變成「一次都不用修」還拿到分數。"""
    from stats.benchmark import Standard, benchmark
    b = benchmark("空的", {}, {}, 25, None, Standard())
    assert b.fixes_per_match == float("inf") and "fixes" in b.failures(Standard()) and b.score(Standard()) == 0
