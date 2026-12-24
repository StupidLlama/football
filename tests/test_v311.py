"""v3.1.1 追蹤設定的標準成績單（stats/benchmark.py）：HOTA 簡化版、IDF1、每場要修幾次、速度門檻、排名、補格。"""
from itertools import permutations
from math import sqrt

import pytest

from infra.config import load_benchmark
from stats.benchmark import Standard, _best_assignment, benchmark, interpolate, rank

BOX_A, BOX_B = (0.0, 0.0, 10.0, 20.0), (100.0, 0.0, 10.0, 20.0)
STD = Standard(min_piece_seconds=1.0)


def _frames(n, assign):
    """n 格；assign(f) → {答案編號或我們的編號: 框}。"""
    return {f: assign(f) for f in range(1, n + 1)}


def test_perfect_tracking():
    truth = _frames(10, lambda f: {1: BOX_A, 2: BOX_B})
    ours = _frames(10, lambda f: {7: BOX_A, 8: BOX_B})
    b = benchmark("完美", truth, ours, fps=1, run_seconds=5)
    assert b.recall == b.precision == b.det_a == b.ass_a == b.hota == b.idf1 == 1
    assert b.fixes == 0 and b.passes(STD)
    assert b.realtime == pytest.approx(0.5) and b.match_minutes == pytest.approx(45)


def test_one_player_split_in_two_pieces():
    truth = _frames(10, lambda f: {1: BOX_A})
    ours = _frames(10, lambda f: {1 if f <= 5 else 2: BOX_A})
    b = benchmark("拆成兩段", truth, ours, fps=1)
    assert b.det_a == 1 and b.ass_a == pytest.approx(0.5) and b.hota == pytest.approx(sqrt(0.5))
    assert b.idf1 == pytest.approx(0.5)
    assert (b.merges, b.splits) == (1, 0)
    assert b.fixes_per_match == pytest.approx(1 / (10 / 60) * 90)     # 10 秒修 1 次 → 一場 540 次
    assert "fixes" in b.failures(STD) and b.realtime is None


def test_two_players_swap_ids():
    """No.7 和 No.10 交叉後編號互換：兩個人各被拆兩段、兩個編號各跑到兩個人身上。"""
    truth = _frames(10, lambda f: {7: BOX_A, 10: BOX_B})
    ours = _frames(10, lambda f: {1: BOX_A, 2: BOX_B} if f <= 5 else {2: BOX_A, 1: BOX_B})
    b = benchmark("互換", truth, ours, fps=1)
    assert (b.merges, b.splits) == (2, 2) and b.idf1 == pytest.approx(0.5)


def test_short_flickers_are_not_fixes():
    truth = _frames(25, lambda f: {1: BOX_A})
    ours = _frames(25, lambda f: {9 if f == 12 else 1: BOX_A})       # 中間閃一格別的編號
    b = benchmark("閃一下", truth, ours, fps=25)
    assert b.fixes == 0 and b.ass_a < 1


def test_missed_and_extra_boxes():
    truth = _frames(10, lambda f: {1: BOX_A, 2: BOX_B})
    ours = _frames(10, lambda f: {1: BOX_A, 3: (500.0, 0.0, 10.0, 20.0)})   # 漏掉 B、多框一個觀眾
    b = benchmark("漏框", truth, ours, fps=1)
    assert b.recall == 0.5 and b.precision == 0.5 and b.det_a == pytest.approx(10 / 30)
    assert "recall" in b.failures(STD)


def test_interpolate_fills_skipped_frames():
    ours = {1: {5: (0.0, 0.0, 10.0, 10.0)}, 5: {5: (40.0, 0.0, 10.0, 10.0)}, 20: {5: (0.0, 0.0, 10.0, 10.0)}}
    out = interpolate(ours, max_gap=4)
    assert out[3][5] == pytest.approx((20.0, 0.0, 10.0, 10.0))
    assert 10 not in out                        # 隔太久（15 格）不補
    assert ours == {1: ours[1], 5: ours[5], 20: ours[20]}     # 原本的不動


def test_sampled_tracking_scores_like_full_after_interpolation():
    truth = _frames(21, lambda f: {1: (float(f), 0.0, 10.0, 20.0)})
    ours = {f: {4: (float(f), 0.0, 10.0, 20.0)} for f in range(1, 22, 5)}     # 每 5 格看一次
    assert benchmark("跳格", truth, interpolate(ours, 10), fps=5).hota == 1


def test_best_assignment_matches_brute_force():
    w = {(1, 1): 5, (1, 2): 9, (2, 1): 8, (2, 2): 1, (3, 2): 7, (3, 3): 2}
    rows, cols = [1, 2, 3], [1, 2, 3]
    brute = max(sum(w.get((r, c), 0) for r, c in zip(rows, p)) for p in permutations(cols))
    assert _best_assignment(w) == brute == 19
    assert _best_assignment({}) == 0


def test_rank_gates_then_hota_then_fixes_then_speed():
    truth = _frames(60, lambda f: {1: BOX_A, 2: BOX_B})
    good = _frames(60, lambda f: {1: BOX_A, 2: BOX_B})
    swap = _frames(60, lambda f: {1: BOX_A, 2: BOX_B} if f <= 30 else {2: BOX_A, 1: BOX_B})
    half = _frames(60, lambda f: {1: BOX_A})
    results = [
        benchmark("慢", truth, good, 1, run_seconds=200),          # 太慢：速度倍率 3.3
        benchmark("漏人", truth, half, 1, run_seconds=30),
        benchmark("互換", truth, swap, 1, run_seconds=30),
        benchmark("最好", truth, good, 1, run_seconds=50),
        benchmark("最好但慢一點", truth, good, 1, run_seconds=55),
    ]
    assert [b.name for b in rank(results, STD)] == ["最好", "最好但慢一點", "互換", "慢", "漏人"]   # 沒過門檻的排後面，之間再比 HOTA


def test_standard_from_settings():
    std = load_benchmark()
    assert std.min_recall == 0.9 and std.max_realtime == 1.5 and std.max_fixes_per_match == 30
