"""v3.3 被前面的人擋住時不要跟著飄、分開後不要換人（infra/video/follow.py）。"""
from dataclasses import replace

import numpy as np
import pytest

pytest.importorskip("scipy")

from domain.tracking import PLAYER, Detection
from infra.config import load_follow, load_stitching
from infra.video.follow import _covered, renumber

W, H, RED = 4096, 1080, (90.0, 170.0, 150.0)


def _box(t, x, foot, h=80.0):
    return Detection(t=t, track=1, kind=PLAYER, conf=0.9, x=x / W, y=(foot - h / 2) / H, w=h * 0.4 / W, h=h / H, color=RED, look=(*RED, 90, 128, 128, 90, 128, 128))


def test_covered_counts_only_people_standing_in_front():
    x, h = np.array([100.0, 108.0, 400.0]), np.array([80.0, 80.0, 80.0])
    got = _covered(x, np.array([500.0, 520.0, 500.0]) - h, np.full(3, 32.0), h)[0]
    assert got[0] == pytest.approx(0.75 * 0.75) and got[1] == got[2] == 0      # 站在前面的人不算被擋住


def test_far_player_keeps_his_number_when_his_box_slides_onto_the_near_one():
    # 同隊兩個人對跑：遠的（腳在 600）被近的（610）擋住的那幾格，框滑到近的人旁邊
    dets, far = [], {}
    for i in range(80):
        t, a, b = i / 10, 1000 + 9 * i, 1720 - 9 * i
        seen = a + (b - a) * 0.8 if abs(a - b) < 26 else a
        dets += [_box(t, seen, 600), _box(t, b, 612)]
        far[t] = seen
    out = renumber(dets, replace(load_follow(), covered=0.2), load_stitching(aspect=W / H))
    one = {d.track for d in out if d.y < 0.525 and (d.t < 3 or d.t > 5)}
    assert len(one) == 1 and len({d.track for d in out}) == 2


def test_can_be_switched_off():
    assert load_follow().covered == 1.0            # 先關著：三場平均沒有比較好（docs/PROGRESS.md）
