"""v3.3 自己標的影片當教材：不動的燈不要、只補很短的空格、考試的影片不會被拿去練。沒有 torch 的環境跳過。"""
import json

import pytest

pytest.importorskip("torch")
pytest.importorskip("cv2")

from analysis import train_ball  # noqa: E402
from analysis.train_ball import lessons, more, notes  # noqa: E402


def test_a_swaying_lamp_is_not_a_lesson_but_a_rolling_ball_is():
    lamp = [(1000 + 4 * k, [85.0 + k % 2, 563.0, 8.0]) for k in range(9)]
    ball = [(2 * k, [100.0 + 6 * k, 300.0, 9.0]) for k in range(20)]
    where = lessons(lamp + ball)
    assert not any(i >= 1000 for i in where) and set(range(39)) == set(where)
    assert where[1] == [103.0, 300.0, 9.0]                      # 中間那一格補直線


def test_long_gaps_stay_unknown():
    assert set(lessons([(0, [0.0, 0.0, 8.0]), (10, [90.0, 0.0, 8.0])])) == {0, 10}


def test_exam_videos_are_never_used_for_training(tmp_path):
    train_ball._MORE.clear()
    (tmp_path / "more").mkdir()
    for name, exam in (("a", False), ("b", True)):
        d = {"video": f"{name}.mp4", "exam": exam, "frames": 1600, "balls": {str(i): [1, 2, 8] for i in range(800, 830)}, "feet": {"800": [[5, 6]]}}
        (tmp_path / "more" / f"{name}.json").write_text(json.dumps(d))
    assert more(tmp_path) == ["a@750"] and more(tmp_path, exam=True) == ["b@750"]
    where, feet = notes(tmp_path, "a@750")
    assert len(where) == 750 and where[50] == [1, 2, 8] and where[0] is None and feet[50] == [[5, 6]]


def test_ball_at_someones_feet():
    assert train_ball.at_feet([100, 100, 10], [[130, 110]]) and not train_ball.at_feet([100, 100, 10], [[150, 100]]) and not train_ball.at_feet([100, 100, 10], [])
