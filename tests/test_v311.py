"""v3.1.1 追蹤設定的標準成績單（stats/benchmark.py）：HOTA 簡化版、IDF1、每場要修幾次、速度門檻、排名、補格。"""
from itertools import permutations
from math import sqrt

import pytest

from infra.config import load_benchmark
from stats.benchmark import Standard, _best_assignment, benchmark, benchmark_score, interpolate, rank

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


def test_rank_gates_then_score():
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
    assert [b.name for b in rank(results, STD)] == ["最好", "最好但慢一點", "互換", "慢", "漏人"]   # 沒過門檻的排後面，之間再比總分


def test_benchmark_score_order_accuracy_fixes_speed():
    std = load_benchmark()
    assert std.w_accuracy > std.w_fixes > std.w_speed and std.w_accuracy > std.w_fixes + std.w_speed
    assert benchmark_score(30, 1.5, 1, std) == pytest.approx(100)          # 三項都達標 = 滿分
    assert benchmark_score(0, 0.1, 1, std) == pytest.approx(100)           # 比目標更好不再加分
    assert benchmark_score(10000, 15, 0, std) == pytest.approx(0)
    assert benchmark_score(1e9, 1e9, 0, std) == pytest.approx(0)           # 不會變負分
    # 每一項變好，總分都要變高
    base = benchmark_score(4681, 3, 0.472, std)
    assert benchmark_score(4681, 3, 0.5, std) > base
    assert benchmark_score(4000, 3, 0.472, std) > base
    assert benchmark_score(4681, 2, 0.472, std) > base
    # 少一半永遠加一樣多分；少修一半比快一倍值錢
    half = benchmark_score(3000, 3, 0.5, std) - benchmark_score(6000, 3, 0.5, std)
    assert half == pytest.approx(benchmark_score(60, 3, 0.5, std) - benchmark_score(120, 3, 0.5, std))
    assert half > benchmark_score(3000, 3, 0.5, std) - benchmark_score(3000, 6, 0.5, std)


def test_benchmark_score_without_speed_and_bad_input():
    assert benchmark_score(30, None, 1) == pytest.approx(100)
    assert benchmark_score(10000, None, 0.5) == pytest.approx(100 * 0.6 * 0.5 / 0.9)
    for args in ((1, 1, 47.2), (-1, 1, 0.5), (1, -1, 0.5)):
        with pytest.raises(ValueError):
            benchmark_score(*args)


def test_standard_from_settings():
    std = load_benchmark()
    assert std.min_recall == 0.9 and std.max_realtime == 1.5 and std.max_fixes_per_match == 30


# ---------- 追蹤片段合併（domain/stitching.py）----------
from dataclasses import replace  # noqa: E402
from pathlib import Path  # noqa: E402

from domain.stitching import CROSSING, SAME, StitchRules, cut_pieces, stitch  # noqa: E402
from domain.tracking import BALL, PLAYER, Detection  # noqa: E402

RED, BLUE = (200, 30, 30), (30, 30, 200)
RULES = StitchRules(aspect=1.0)
FPS = 10


def _run(track, t0, t1, x0, x1, color, y=0.5, h=0.05):
    """track 這個編號從 t0 到 t1 秒，x 從 x0 走到 x1（每秒 10 格）。"""
    n = round((t1 - t0) * FPS)
    return [Detection(round(t0 + i / FPS, 2), track, PLAYER, x0 + (x1 - x0) * i / n, y, 0.02, h, 0.9, color)
            for i in range(n + 1)]


def _people(res):
    return sorted(res.mapping.values())


def test_lost_player_is_glued_back():
    """跟丟 2 秒，在跑得到的地方出現新編號、顏色一樣 → 接回同一個人。"""
    dets = _run(1, 0, 5, 0.10, 0.20, RED) + _run(9, 7, 12, 0.24, 0.34, RED)
    res = stitch(dets, RULES)
    assert _people(res) == [[1, 9]] and res.people == 1


def test_too_far_or_wrong_colour_stays_apart():
    far = _run(1, 0, 5, 0.10, 0.20, RED) + _run(2, 6, 10, 0.90, 0.95, RED)    # 1 秒跑 70 個身高
    assert _people(stitch(far, RULES)) == [[1], [2]]
    other = _run(1, 0, 5, 0.10, 0.20, RED) + _run(2, 6, 10, 0.21, 0.25, BLUE)
    assert _people(stitch(other, RULES)) == [[1], [2]]


def test_same_time_means_different_people():
    dets = _run(1, 0, 5, 0.10, 0.20, RED) + _run(2, 3, 8, 0.21, 0.30, RED)
    assert _people(stitch(dets, RULES)) == [[1], [2]]


def test_cut_when_id_jumps_to_someone_else():
    """ByteTrack 把編號 1 從左邊的人直接換到右邊的人（中間沒斷）→ 切成兩段。"""
    dets = _run(1, 0, 3, 0.10, 0.15, RED) + _run(1, 3.1, 6, 0.80, 0.85, RED)
    res = stitch(dets, RULES)
    assert res.pieces == 2 and res.people == 2


def test_crossing_players_solved_by_colour():
    """紅往右、藍往左，交叉時兩個都跟丟，之後兩個新編號在同一帶出現：顏色決定誰是誰。"""
    dets = (_run(1, 0, 5, 0.30, 0.49, RED) + _run(2, 0, 5, 0.70, 0.51, BLUE)
            + _run(3, 6, 10, 0.51, 0.70, BLUE) + _run(4, 6, 10, 0.49, 0.30, RED))
    assert _people(stitch(dets, RULES)) == [[1, 4], [2, 3]]


def test_crossing_teammates_solved_by_elimination():
    """隊友 No.7、No.10 一樣顏色，交叉後分不出誰往哪；整段看身高（一個比較高）決定，不留待定。"""
    tall, short = 0.06, 0.05
    dets = (_run(7, 0, 8, 0.30, 0.49, RED, h=tall) + _run(10, 0, 8, 0.70, 0.51, RED, h=short)
            + _run(21, 9, 17, 0.50, 0.30, RED, h=short) + _run(22, 9, 17, 0.50, 0.70, RED, h=tall))
    res = stitch(dets, RULES)
    assert _people(res) == [[7, 22], [10, 21]] and not [h for h in res.hints if h.kind == CROSSING]


def test_identical_teammates_become_a_crossing_question():
    dets = (_run(7, 0, 5, 0.40, 0.49, RED) + _run(10, 0, 5, 0.60, 0.51, RED)
            + _run(21, 6, 10, 0.50, 0.40, RED) + _run(22, 6, 10, 0.50, 0.60, RED))
    res = stitch(dets, RULES)
    crossing = [h for h in res.hints if h.kind == CROSSING]
    assert res.people == 4                       # 分不出來就不接
    assert len(crossing) == 2 and {h.t for h in crossing} == {6}
    by_old = {old[0]: new for new, old in res.mapping.items()}
    assert {(h.a, h.b) for h in crossing} in ({(by_old[7], by_old[21]), (by_old[10], by_old[22])},
                                              {(by_old[7], by_old[22]), (by_old[10], by_old[21])})


def test_unsure_gap_becomes_same_question():
    """跟丟 3 秒，下一段在跑得到的地方但第二像的也差不多 → 用 sure 不接，變成「是不是同一個人」的題目。"""
    dets = _run(1, 0, 5, 0.10, 0.20, RED) + _run(9, 8, 12, 0.26, 0.34, RED) + _run(8, 8, 12, 0.20, 0.12, RED)
    res = stitch(dets, replace(RULES, sure=5.0))
    same = [h for h in res.hints if h.kind == SAME]
    assert res.people == 3 and same and same[0].t == 8 and 0 < same[0].score <= 1


def test_ball_and_untracked_boxes_are_kept():
    ball = Detection(1.0, 5, BALL, 0.5, 0.5, 0.01, 0.01, 0.8)
    loose = Detection(1.0, -1, PLAYER, 0.5, 0.5, 0.02, 0.05, 0.3)
    res = stitch(_run(1, 0, 2, 0.1, 0.12, RED) + [ball, loose], RULES)
    assert ball in res.detections and loose in res.detections and len(res.detections) == 23


def test_stitch_settings_from_toml():
    from infra.config import load_stitching
    r = load_stitching(aspect=16 / 9)
    assert r.max_speed == 5.5 and r.aspect == pytest.approx(16 / 9)


def test_read_mot_zero_based_frames(tmp_path):
    """SoccerTrack v2 的格號從 0 開始：讀進來要 +1，跟我們的 t=0 → 第 1 格對齊。"""
    from analysis.eval_tracking import read_mot
    gt = tmp_path / "gt.txt"
    gt.write_text("0,1,10,10,20,40,-1,-1,-1,-1\n1,1,12,10,20,40,-1,-1,-1,-1\n")
    assert sorted(read_mot(gt)) == [1, 2] and read_mot(gt)[1][1] == (10, 10, 20, 40)


def test_tracks_csv_keeps_look_and_reads_old_files(tmp_path):
    from infra.video.tracker import read_csv, write_csv
    d = Detection(1.0, 3, PLAYER, 0.5, 0.5, 0.02, 0.05, 0.9, RED, (50.0, 160.0, 150.0, 90.0, 128.0, 128.0, 60.0, 140.0, 140.0))
    path = write_csv(tmp_path / "a.tracks.csv", [d, Detection(1.0, 7, BALL, 0.4, 0.5, 0.01, 0.01, 0.5)])
    back = read_csv(path)
    assert back[0] == d and back[1].look is None
    old = tmp_path / "old.tracks.csv"           # v3.1 的檔沒有 look 這欄
    old.write_text("t,track,kind,x,y,w,h,conf,r,g,b\n0.0,1,player,0.4,0.4,0.01,0.09,0.87,65,92,82\n", encoding="utf-8")
    assert read_csv(old)[0].look is None and read_csv(old)[0].color == (65, 92, 82)


def test_look_glues_teammates_by_shorts():
    """上衣一樣紅，褲子不同：有長相時分得出來（只看上衣顏色時是待定）。"""
    red_white = (50.0, 170.0, 150.0, 95.0, 128.0, 128.0, 60.0, 150.0, 140.0)
    red_black = (50.0, 170.0, 150.0, 20.0, 128.0, 128.0, 60.0, 150.0, 140.0)
    def run(track, t0, t1, x0, x1, shape):
        return [replace(d, look=shape) for d in _run(track, t0, t1, x0, x1, RED)]
    dets = (run(7, 0, 5, 0.40, 0.49, red_white) + run(10, 0, 5, 0.60, 0.51, red_black)
            + run(21, 6, 10, 0.50, 0.40, red_black) + run(22, 6, 10, 0.50, 0.60, red_white))
    res = stitch(dets, RULES)
    assert _people(res) == [[7, 22], [10, 21]] and not [h for h in res.hints if h.kind == CROSSING]


def test_look_function_ignores_grass():
    cv2 = pytest.importorskip("cv2")
    import numpy as np
    from infra.video.tracker import look
    img = np.zeros((100, 100, 3), np.uint8)
    img[:] = (40, 160, 40)                       # 草地（BGR 綠）
    img[20:50, 45:55] = (30, 30, 200)            # 紅上衣
    shape = look(img, 0.5, 0.5, 0.2, 0.8)
    red_lab = cv2.cvtColor(np.uint8([[[30, 30, 200]]]), cv2.COLOR_BGR2LAB)[0, 0]
    assert len(shape) == 9 and abs(shape[1] - red_lab[1]) < 15          # 上衣那塊是紅色，不是綠色


# ---------- 修正工具：提示、0018 權限 ----------
import re  # noqa: E402

from adapters.video import hints_payload  # noqa: E402
from domain.stitching import Hint  # noqa: E402
from domain.tracking import TrackSummary  # noqa: E402

MIG18 = (Path(__file__).resolve().parent.parent / "supabase" / "migrations" / "0018_track_fixes.sql").read_text(encoding="utf-8")


def test_hints_payload_only_for_listed_tracks():
    tracks = [TrackSummary(n, 0, 30, 30, 0.5, 0.5, None) for n in (3, 5)]
    hints = [Hint(3, 5, SAME, 12.34, 0.81234), Hint(3, 9, SAME, 20, 0.5), Hint(3, 5, CROSSING, 12, 0.5)]
    out = hints_payload(hints, tracks)
    assert out == [{"a_no": 3, "b_no": 5, "kind": "same", "t": 12.3, "score": 0.812}]   # 9 沒列出來；重複的只送一次


def test_hints_payload_keys_match_database():
    cols = re.findall(r"as h\((.*?)\);", MIG18, re.S)[-1]
    assert {c.strip().split()[0] for c in cols.split(",")} == {"a_no", "b_no", "kind", "t", "score"}
    assert set(hints_payload([Hint(1, 2, SAME, 1, 0.5)], [TrackSummary(n, 0, 1, 1, .5, .5, None) for n in (1, 2)])[0]) == {
        "a_no", "b_no", "kind", "t", "score"}


def test_0018_permissions():
    assert "alter table public.video_track_hints enable row level security" in MIG18
    assert "create trigger video_track_hints_season_guard" in MIG18
    assert not re.search(r"grant [^;]*(insert|update|delete)[^;]* on public\.video_track_hints", MIG18)
    revoked = re.search(r"revoke all on function(.*?)from public, anon;", MIG18, re.S).group(1)
    for fn in ("assign_video_tracks(", "answer_video_hint(", "report_video_job("):
        assert f"public.{fn}" in revoked
    assert re.search(r"grant execute on function public\.assign_video_tracks\(uuid\[\], uuid\), "
                     r"public\.answer_video_hint\(uuid, text\) to authenticated;", MIG18)
    assert "drop function if exists public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb);" in MIG18
    for fn in ("assign_video_tracks", "answer_video_hint"):
        body = MIG18.split(f"function public.{fn}(")[1].split("end $$;")[0]
        assert "can_manage(" in body and "set search_path = public" in body


def test_hints_payload_lone_crossing_becomes_same():
    tracks = [TrackSummary(n, 0, 30, 30, 0.5, 0.5, None) for n in (1, 2, 3)]
    hints = [Hint(1, 3, CROSSING, 10, 0.5), Hint(2, 9, CROSSING, 10, 0.5), Hint(5, 6, CROSSING, 20, 0.5)]
    assert [h["kind"] for h in hints_payload(hints, tracks)] == ["same"]


# ---------- v3.1.2 人像小圖 ----------
from adapters.video import thumbs_payload  # noqa: E402
from domain.snapshots import ShotRules, pick_shots  # noqa: E402

MIG19 = (Path(__file__).resolve().parent.parent / "supabase" / "migrations" / "0019_track_thumbs.sql").read_text(encoding="utf-8")
WEB = Path(__file__).resolve().parent.parent / "web"


def _p(t, no, x, y=0.5, h=0.1):
    return Detection(t, no, "player", x, y, 0.03, h, 0.8)


def test_pick_shots_prefers_big_and_alone():
    dets = [_p(0, 1, 0.5, h=0.1), _p(0, 2, 0.51),            # 0 秒：旁邊有人
            _p(1, 1, 0.5, h=0.08),                           # 1 秒：自己一個（比較小也選這個）
            _p(2, 1, 0.5, h=0.12), _p(3, 1, 0.5, h=0.15),
            _p(4, 1, 0.995, h=0.3),                          # 碰到畫面邊邊：不要
            _p(5, 1, 0.5, h=0.09)]
    shots = pick_shots(dets, [1], rules=ShotRules(per_track=3))
    assert [d.t for d in shots[1]] == [1, 3, 5]
    assert pick_shots(dets, [9]) == {}


def test_thumbs_payload_filters():
    tracks = [TrackSummary(n, 0, 30, 30, 0.5, 0.5, None) for n in (1, 2)]
    ok = "/9j/" + "A" * 200
    items = [{"track_no": 1, "idx": 0, "t": 1.23, "jpeg": ok}, {"track_no": 1, "idx": 0, "t": 2, "jpeg": ok},
             {"track_no": 9, "idx": 0, "t": 1, "jpeg": ok}, {"track_no": 2, "idx": 3, "t": 1, "jpeg": ok},
             {"track_no": 2, "idx": 1, "t": 1, "jpeg": "<svg>"}]
    assert thumbs_payload(items, tracks) == [{"track_no": 1, "idx": 0, "t": 1.2, "jpeg": ok}]


def test_thumbs_payload_keys_match_database():
    cols = re.findall(r"as p\((.*?)\);", MIG19, re.S)[-1]
    assert {c.strip().split()[0] for c in cols.split(",")} == {"track_no", "idx", "t", "jpeg"}


def test_0019_permissions():
    assert "alter table public.video_track_thumbs enable row level security" in MIG19
    assert "create trigger video_track_thumbs_season_guard" in MIG19
    assert not re.search(r"grant [^;]*(insert|update|delete)[^;]* on public\.video_track_thumbs", MIG19)
    policy = MIG19.split("create policy video_track_thumbs_select")[1].split(";")[0]
    assert "can_manage(team_id)" in policy and "30 days" in policy        # 只有球隊管理員、30 天
    assert "revoke all on function public.purge_video_thumbs() from authenticated" in MIG19
    assert "perform public.purge_video_thumbs()" in MIG19


def test_thumb_encoding_size():
    np = pytest.importorskip("numpy")
    pytest.importorskip("cv2")
    from infra.video.thumbs import THUMB_H, THUMB_W, crop_person, encode_jpeg
    frame = (np.random.default_rng(0).integers(0, 255, (1080, 1920, 3))).astype(np.uint8)
    img = crop_person(frame, _p(0, 1, 0.5, h=0.2))
    assert img.shape == (THUMB_H, THUMB_W, 3)
    s = encode_jpeg(img)
    assert s and s.startswith("/9j/") and len(s) <= 8000


def test_policy_mentions_thumbs_and_bumped():
    privacy = (WEB / "app/privacy/page.tsx").read_text(encoding="utf-8")
    assert "人像小圖" in privacy and "30 天後自動刪除" in privacy and "只有該隊的球隊管理員看得到" in privacy
    version = re.search(r'POLICY_VERSION = "([\d-]+)"', (WEB / "lib/policies.ts").read_text(encoding="utf-8")).group(1)
    assert version >= "2026-12-24"   # v3.3 又換成 2026-12-26
