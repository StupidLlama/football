"""v3.3 找比賽用的那顆球：假的畫面，知道答案。"""
import math
import random
from dataclasses import replace

import pytest

from domain.ball import BallRules, Spot, find_ball
from domain.tracking import BALL, PLAYER, Detection
from infra.config import load_ball, load_ball_net

ASPECT, H = 4096 / 1080, 0.08          # 人高 0.08 個畫面 → 球直徑 0.01
STEP = 0.08


def _people(seconds):
    return [Detection(round(i * STEP, 2), n, PLAYER, 0.1 * n, 0.5, 0.012, H, 0.9)
            for i in range(int(seconds / STEP)) for n in range(1, 9)]


def _ball(t, x, y, conf=0.0):
    return Spot(round(t, 2), x, y, 0.01 / ASPECT, 0.01, conf)


def _pass(t0, seconds, x0, x1, y0, y1, seen=4):
    """一次傳球：每 seen 格 YOLO 認出來一次，其他格只有亮點。"""
    n = int(seconds / STEP)
    return [_ball(t0 + i * STEP, x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, 0.4 if i % seen == 0 else 0.0) for i in range(n)]


def test_finds_the_flying_ball_not_the_spare_ball_or_glitter():
    rnd = random.Random(1)
    spare = [_ball(i * STEP, 0.9, 0.95, 0.5) for i in range(125)]                          # 場邊的備用球：YOLO 每格都認得
    noise = [_ball(i * STEP, rnd.random(), 0.3 + rnd.random() * 0.5) for i in range(125) for _ in range(8)]   # 亂閃的反光
    flag = [_ball(i * STEP, 0.33, 0.61 + 0.001 * (i % 3)) for i in range(125)]
    real = _pass(0.96, 1.6, 0.15, 0.45, 0.6, 0.7) + _pass(3.04, 1.6, 0.46, 0.75, 0.7, 0.42)
    out = find_ball(spare + noise + flag + real, _people(10), ASPECT)
    truth = {s.t: s for s in real}
    hit = [d for d in out if d.t in truth and abs(d.x - truth[d.t].x) < 0.004 and abs(d.y - truth[d.t].y) < 0.01]
    assert {d.kind for d in out} == {BALL}
    assert len(hit) >= 0.85 * len(real) and len(hit) >= 0.9 * len(out)


def test_a_sock_running_with_the_player_is_not_a_ball():
    people = [Detection(round(i * STEP, 2), 1, PLAYER, 0.2 + 0.002 * i, 0.5, 0.012, H, 0.9) for i in range(60)]
    sock = [_ball(i * STEP, 0.201 + 0.002 * i, 0.53) for i in range(60)]
    assert find_ball(sock, people, ASPECT) == []


def test_only_one_ball_at_a_time_and_nothing_in_nothing_out():
    out = find_ball(_pass(1, 1.6, 0.1, 0.4, 0.5, 0.5, seen=2) + _pass(1, 1.6, 0.6, 0.9, 0.7, 0.7), _people(4), ASPECT)
    assert out and len({d.t for d in out}) == len(out) and all(d.x < 0.5 for d in out)      # 兩顆同時飛：留 YOLO 比較有把握的
    assert find_ball([], [], ASPECT) == [] and find_ball([_ball(0, .5, .5)], [], ASPECT) == []


def test_a_mark_that_never_moves_only_counts_next_to_a_moving_ball():
    glint = [_ball(20 + v * 6 + i * STEP, 0.7, 0.4, 0.6) for v in range(4) for i in range(8)]      # 草地亮點：每隔幾秒閃一下，模型以為是球
    waiting = [_ball(0.96 + i * STEP, 0.15, 0.6, 0.6) for i in range(12)]                          # 自由球：先停著，再踢出去
    kick = _pass(1.92, 1.6, 0.15, 0.45, 0.6, 0.7)
    out = find_ball(glint + waiting + kick, _people(45), ASPECT)
    assert not [d for d in out if d.t >= 20]
    assert len([d for d in out if d.t < 1.9]) >= 10 and len([d for d in out if 1.9 < d.t < 4]) >= 15


def test_settings_match_the_rules():
    on, rules, seeing = load_ball()
    assert on and isinstance(rules, BallRules) and set(seeing) == {"every_s", "conf", "brighter"}
    assert load_ball_net()[1] <= rules.lane < rules.sure          # 模型要留下沒把握的點，第 8 步才有得看


def test_eyes_see_a_small_white_dot_that_moves():
    np, cv2 = pytest.importorskip("numpy"), pytest.importorskip("cv2")
    from infra.video.ball import BallFinder
    finder = BallFinder()
    finder._detect = lambda t, img: None                    # YOLO 不在這裡測
    for i in range(12):
        img = np.full((540, 2048, 3), (40, 120, 40), np.uint8)
        cv2.circle(img, (1500, 500), 4, (250, 250, 250), -1)         # 一直都在的：背景
        if i:
            cv2.circle(img, (200 + 30 * i, 300), 4, (250, 250, 250), -1)
        finder.look(i * 0.1, img, [(0.5, 0.5, 0.01, 0.1)])
    spots = finder.done()
    assert len(spots) == 11 and all(abs(s.x * 2048 - (200 + 30 * round(s.t * 10))) < 2 and abs(s.y * 540 - 300) < 2 for s in spots)


# ---------- v3.4 兩頭追（第 7 步） ----------
def _net(t, x, y, conf):
    return Spot(round(t, 2), x, y, 0.0, 0.0, conf)            # 自己訓練的模型：只有位置，沒有大小


def test_the_lost_ball_is_chased_from_both_ends():
    """球飛 → 人堆裡忽有忽無、太零星接不成一段 → 再飛出去。中間的點從兩頭都追得到；旁邊的襪子不碰。"""
    at = lambda i: _net(1 + i * STEP, 0.2 + 0.002 * i, 0.6, 0.6)  # noqa: E731
    ends = [at(i) for i in range(15)] + [at(i) for i in range(35, 51)]
    middle = [replace(at(i), y=0.611) for i in (15, 17, 32, 34)]             # 彈了一下：平常的接法接不上
    sock = [_net(1 + i * STEP, 0.7, 0.4, 0.5) for i in (18, 24, 30)]
    off, on = (find_ball(ends + middle + sock, _people(6), ASPECT, BallRules(chase=c)) for c in (0.0, 0.1))
    times = [d.t for d in on]
    assert {s.t for s in middle} <= set(times) and not {s.t for s in middle} & {d.t for d in off}
    assert all(d.x < 0.35 for d in on) and times == sorted(set(times))
    kept = {d.t for d in find_ball(ends + middle, _people(6), ASPECT, BallRules(chase=0.7))}
    assert kept == {d.t for d in find_ball(ends + middle, _people(6), ASPECT)}       # 信心不夠的點不用



def test_the_chase_never_follows_a_head():
    ball = lambda i: _net(1 + i * STEP, 0.2 + 0.002 * i, 0.6, 0.6)  # noqa: E731
    spots = [ball(i) for i in range(15)] + [replace(ball(i), y=0.611) for i in (15, 16)] + [ball(i) for i in range(35, 51)]
    def who(top):                                                      # 一個人跟著這兩個點跑，點在他框裡的 top 那個高度
        return [Detection(s.t, 9, PLAYER, s.x, s.y + (0.5 - top) * H, 0.02, H, 0.9) for s in spots[15:17]]
    def seen(top, chase):
        return {d.t for d in find_ball(spots, _people(6) + who(top), ASPECT, BallRules(chase=chase))}
    odd = {s.t for s in spots[15:17]}                                  # 平常的接法只接得到其中一個
    assert seen(0.03, 0.1) == seen(0.03, 0.0) and not odd <= seen(0.03, 0.0)
    assert odd <= seen(0.9, 0.1)


def test_faint_marks_count_only_along_the_carrier_and_when_both_ends_meet():
    """帶球的人往上繞一圈，模型只有一點點把握：跟著他的腳找得到；別人的鞋子不算；只接得到一半就不要。"""
    where = lambda i: (0.2 + 0.002 * i, 0.6 + 0.05 * math.sin(math.pi * max(0, min(20, i - 15)) / 20))  # noqa: E731
    at = lambda i, c: _net(1 + i * STEP, *where(i), c)  # noqa: E731
    ends, middle = [at(i, 0.6) for i in range(16)] + [at(i, 0.6) for i in range(35, 51)], [at(i, 0.04) for i in range(16, 35)]
    man = [Detection(round(1 + i * STEP, 2), 9, PLAYER, where(i)[0], where(i)[1] - H / 2, 0.01, H, 0.9) for i in range(51)]
    shoe = [_net(1 + i * STEP, where(i)[0] + 0.03, where(i)[1], 0.09) for i in range(16, 35)]
    seen = lambda spots: [d for d in find_ball(ends + spots, _people(6) + man, ASPECT, BallRules(chase=0.2, sure=0.1, lane=0.03))]  # noqa: E731
    found = seen(middle + shoe)
    assert len({d.t for d in found} & {s.t for s in middle}) >= 17 and all(abs(d.x - where(round((d.t - 1) / STEP))[0]) < 0.004 for d in found)
    assert not {d.t for d in seen(middle[:6] + shoe)} & {s.t for s in middle}


def test_a_rolling_ball_is_followed_along_its_slowing_path_until_someone_is_there():
    """球往前滾、越滾越慢，模型只零星看到一點點，1 秒後才又看清楚；路旁的亮點不算。有人站在路上就不猜。"""
    where = lambda t: 0.2 + 0.1 * (1 - math.exp(-0.36 * t)) / 0.36  # noqa: E731
    at = lambda i, c, dy=0.0: _net(1 + i * STEP, where(i * STEP), 0.6 + dy, c)  # noqa: E731
    ends, middle = [at(i, 0.6) for i in range(16)] + [at(i, 0.6) for i in range(70, 90)], [at(i, 0.06) for i in range(24, 56, 8)]
    glint = [at(i, 0.09, 0.05) for i in range(20, 60, 8)]
    def seen(roll, block=()):
        rules = BallRules(chase=0.2, sure=0.1, lane=0.05, roll=roll)
        return {d.t for d in find_ball(ends + middle + glint, _people(9) + list(block), ASPECT, rules)}
    stand = [Detection(round(1 + i * STEP, 2), 9, PLAYER, where(28 * STEP), 0.6 - H / 2, 0.012, H, 0.9) for i in range(90)]
    want, wrong = {s.t for s in middle}, {s.t for s in glint}
    assert want <= seen(0.36) and not wrong & seen(0.36) and not want & seen(0.0)
    assert middle[0].t not in seen(0.36, stand)


def test_a_pass_is_found_when_the_ball_was_lost_between_the_legs():
    """球在腳下不見 1 秒，再往旁邊傳出去，模型只有一點點把握：從他腳邊直直滾出去的才算傳球；零星的亮點不算。"""
    man = [Detection(round(0.96 + i * STEP, 2), 9, PLAYER, 0.2 + 0.001 * i, 0.6 - 0.45 * H, 0.012, H, 0.9) for i in range(90)]
    dribble = [_net(0.96 + i * STEP, 0.2 + 0.001 * i, 0.6, 0.6) for i in range(16)]
    out = lambda i: 0.228 + 0.12 * (1 - math.exp(-0.36 * (i - 28) * STEP)) / 0.36  # noqa: E731
    passed = [_net(0.96 + i * STEP, out(i), 0.6, 0.06) for i in range(31, 41)]
    later = [_net(0.96 + i * STEP, 0.7 + 0.002 * i, 0.4, 0.6) for i in range(75, 90)]
    stray = [_net(0.96 + i * STEP, 0.3 + 0.013 * (i * 7 % 5), 0.6 + 0.02 * (i % 3), 0.06) for i in range(31, 41)]
    def seen(marks, kick):
        return {d.t for d in find_ball(dribble + marks + later, _people(9) + man, ASPECT, BallRules(chase=0.2, sure=0.1, lane=0.05, roll=0.36, kick=kick))}
    want = {s.t for s in passed}
    assert want <= seen(passed, 5) and not want & seen(passed, 0) and not want & seen(stray, 5)


def test_a_ball_that_has_stopped_does_not_roll_on_to_a_mark_that_never_moves():
    moving = [_net(1 + i * STEP, 0.2 + 0.004 * i, 0.6, 0.6) for i in range(20)]
    slow = [_net(1 + i * STEP, 0.276 + 0.0002 * (i - 19), 0.6, 0.6) for i in range(20, 30)]
    letter = [_net(1 + i * STEP, 0.281, 0.6, 0.06) for i in range(34, 90, 6)]
    later = [_net(1 + i * STEP, 0.7 + 0.004 * i, 0.4, 0.6) for i in range(100, 120)]
    out = find_ball(moving + slow + letter + later, _people(12), ASPECT, BallRules(chase=0.2, sure=0.1, lane=0.05, roll=0.36))
    assert not {d.t for d in out} & {s.t for s in letter}
