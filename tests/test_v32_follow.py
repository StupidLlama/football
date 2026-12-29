"""v3.2 重新編號（infra/video/follow.py）：換一種方法決定「這一格的誰是上一格的誰」。"""
import random
from dataclasses import replace

import pytest

from domain.stitching import suggest
from domain.tracking import BALL, PLAYER, Detection
from infra.config import load_follow, load_stitching

pytest.importorskip("scipy")
pytest.importorskip("numpy")
from infra.video.follow import renumber  # noqa: E402

W, H = 4096, 1080
RED, WHITE = (150, 170, 150), (200, 128, 128)       # Lab


def _box(t, no, x, y, shirt, h=90.0, cls=PLAYER):
    """x、y 是腳的位置（像素），h 是身高（像素）。"""
    return Detection(t=t, track=no, kind=cls, conf=0.9, x=x / W, y=(y - h / 2) / H, w=h * 0.4 / W, h=h / H,
                     color=shirt, look=(*shirt, 90, 128, 128, 90, 128, 128))


def _who(dets, shirt):
    return [d.track for d in sorted(dets, key=lambda d: d.t) if d.kind == PLAYER and d.color == shirt]


def _run(dets):
    return renumber(dets, load_follow(), load_stitching(aspect=W / H))


def test_switched_on_after_winning_on_two_more_clips():
    assert load_follow().on is True      # 117093、128058 的 HOTA 和要修的次數都贏（2026-12-25）


def test_two_players_crossing_keep_their_own_number():
    # 兩個人對跑、擦身而過；原本的編號（ByteTrack）在交會時互換了
    rng, dets = random.Random(1), []
    for i in range(60):
        t, swap = i / 10, i >= 30
        dets.append(_box(t, 2 if swap else 1, 1000 + 12 * i + rng.uniform(-2, 2), 600, RED))
        dets.append(_box(t, 1 if swap else 2, 1720 - 12 * i + rng.uniform(-2, 2), 606, WHITE))
    out = _run(dets)
    red, white = set(_who(out, RED)), set(_who(out, WHITE))
    assert len(red) == len(white) == 1 and red != white


def test_the_same_number_never_mixes_two_shirts():
    # 紅色的人不見 1 秒，白色的人正好從同一個地方出現
    dets = [_box(i / 10, 1, 1000 + 5 * i, 600, RED) for i in range(30)]
    dets += [_box(4 + i / 10, 1, 1200 + 5 * i, 600, WHITE) for i in range(30)]
    dets += [_box(i / 10, 7, 2500, 600, RED) for i in range(70)] + [_box(i / 10, 8, 2900, 600, WHITE) for i in range(70)]
    out = _run(dets)
    assert not set(_who(out, RED)) & set(_who(out, WHITE))


def test_same_person_after_a_short_gap_and_the_ball_is_kept():
    dets = [_box(i / 10, 1 if i < 30 else 5, 1000 + 8 * i, 600, RED) for i in range(70) if not 30 <= i < 38]
    ball = _box(1.0, 99, 1500, 700, WHITE, h=12, cls=BALL)
    out = _run([*dets, ball])
    assert len(set(_who(out, RED))) == 1
    assert [d for d in out if d.kind == BALL] == [ball]


def test_two_boxes_in_one_frame_never_share_a_number():
    rng = random.Random(3)
    dets = [_box(i / 10, n, 1000 + 60 * n + rng.uniform(-15, 15), 600 + 10 * n, RED if n % 2 else WHITE) for i in range(40) for n in range(8)]
    seen = [(d.t, d.track) for d in _run(dets)]
    assert len(seen) == len(set(seen)) == len(dets)


def test_suggest_only_asks_and_never_joins():
    dets = [_box(i / 10, 1, 1000 + 5 * i, 600, RED) for i in range(30)] + [_box(4 + i / 10, 2, 1210 + 5 * i, 600, RED) for i in range(30)]
    out = suggest(dets, load_stitching(aspect=W / H))
    assert [(d.t, d.track) for d in out.detections] == [(d.t, d.track) for d in dets]


def test_boxes_we_are_not_sure_about_are_left_out():
    # v3.3：人不見以後，同一個地方剩下沒把握的框（信心 0.15）→ 不能接著用他的編號；球的信心再低也留著
    dets = [_box(i / 10, 1, 1000 + 8 * i, 600, RED) for i in range(20)]
    weak = [replace(_box(i / 10, 1, 1000 + 8 * i, 600, RED), conf=0.15) for i in range(20, 40)]
    ball = replace(_box(1.0, 99, 1500, 700, WHITE, h=12, cls=BALL), conf=0.05)
    out = _run([*dets, *weak, ball])
    assert len(_who(out, RED)) == 20 and ball in out
    assert _run([*weak, ball]) == [ball]


def test_a_shirt_seen_while_overlapping_is_not_learned():
    # 兩個人疊在一起 4 秒：那時兩個框裡看到的都是白衣服。分開後紅的還是紅的那個編號
    def swaps(mixed):
        n = 0
        for seed in range(6):
            rng, dets = random.Random(seed), []
            for i in range(90):
                apart = max(0, 60 - 3 * i, 16 * (i - 60))
                seen = WHITE if apart < 15 else RED
                dets.append(replace(_box(i / 10, 1, 2000 - apart + rng.uniform(-4, 4), 600, RED), look=_box(0, 0, 0, 0, seen).look))
                dets.append(_box(i / 10, 2, 2000 + apart + rng.uniform(-4, 4), 600, WHITE))
            out = renumber(dets, replace(load_follow(), mixed=mixed), load_stitching(aspect=W / H))
            n += {d.color: d.track for d in out if d.t < 1} != {d.color: d.track for d in out if d.t > 8}
        return n
    assert swaps(0.05) == 0 < swaps(1.0)
