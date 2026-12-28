"""v3.1.2 修正：分隊鎖（不把兩隊的人接成同一個編號）、跑動方向、小圖只從主要隊伍挑。"""
from dataclasses import replace

import pytest

from domain.snapshots import main_team, pick_shots
from domain.stitching import Piece, StitchRules, _velocity, cut_pieces, stitch, team_labels, turn
from domain.tracking import PLAYER, Detection

RED, BEIGE = (200, 40, 40), (200, 180, 150)
DARK_RED = (100, 20, 20)                    # 同一件紅球衣在陰影下
FPS = 10
LOCK = StitchRules(aspect=1.0, team_run=8, max_color=441.0)   # 顏色門檻放到最寬：只靠分隊鎖擋


def _run(track, t0, t1, x0, x1, color, y=0.5, h=0.05):
    n = round((t1 - t0) * FPS)
    return [Detection(round(t0 + i / FPS, 2), track, PLAYER, x0 + (x1 - x0) * i / n, y, 0.02, h, 0.9, color)
            for i in range(n + 1)]


def _background():
    """場上其他人：好幾個紅、好幾個米色，2-means 才分得出兩隊。"""
    out = []
    for k in range(4):
        out += _run(100 + k, 0, 10, 0.05 * k, 0.05 * k + 0.01, RED, y=0.1)
        out += _run(200 + k, 0, 10, 0.05 * k, 0.05 * k + 0.01, BEIGE, y=0.9)
    return out


def _people(res, ids):
    return sorted(v for v in res.mapping.values() if set(v) & ids)


def test_teams_split_by_colour_not_by_shadow():
    dets = _run(1, 0, 3, 0.1, 0.2, RED) + _run(2, 0, 3, 0.1, 0.2, DARK_RED) + _run(3, 0, 3, 0.1, 0.2, BEIGE) \
        + _run(4, 0, 3, 0.1, 0.2, BEIGE)
    lab = team_labels(dets, StitchRules())
    team = {d.track: lab[id(d)] for d in dets}
    assert team[1] == team[2] != team[3] == team[4]


def test_team_flip_inside_one_id_is_cut_and_never_rejoined():
    """ByteTrack 的編號 1 前 3 秒是紅隊、後 3 秒變成米色隊的人（擦身而過換錯）→ 切開，兩段不接回去。"""
    dets = _run(1, 0, 3, 0.40, 0.45, RED) + _run(1, 3.1, 6, 0.45, 0.50, BEIGE) + _background()
    res = stitch(dets, LOCK)
    assert _people(res, {1}) == [[1], [1]]
    off = stitch(dets, replace(LOCK, team_run=0))
    assert _people(off, {1}) == [[1]]                    # 沒有分隊鎖：一直是同一個（混了兩隊）


def test_a_few_odd_frames_do_not_cut():
    """中間 3 格顏色怪（框到旁邊的人）不算換隊。"""
    dets = _run(1, 0, 3, 0.40, 0.45, RED) + _run(1, 3.1, 3.3, 0.45, 0.46, BEIGE) + _run(1, 3.4, 6, 0.46, 0.5, RED)
    pieces = [p for p in cut_pieces(dets + _background(), LOCK) if p.track == 1]
    assert len(pieces) == 1


def test_lost_player_not_glued_to_other_team():
    dets = _run(1, 0, 5, 0.40, 0.45, RED) + _run(9, 6, 10, 0.46, 0.50, BEIGE) + _background()
    assert _people(stitch(dets, LOCK), {1, 9}) == [[1], [9]]
    assert _people(stitch(dets, replace(LOCK, team_run=0)), {1, 9}) == [[1, 9]]


def test_velocity_fit_ignores_one_jumpy_box():
    ds = _run(1, 0, 1, 0.10, 0.20, RED)
    ds[-1] = replace(ds[-1], x=0.15)                     # 最後一格框抖回去
    vx, _ = _velocity(Piece(0, 1, ds), at_end=True)
    assert vx > 0.05                                     # 還是往右跑（舊的「頭尾相減」只剩 0.05）


def test_turn():
    r = StitchRules(aspect=1.0, turn_speed=1.0)
    assert turn((0.1, 0), (0.1, 0), 0.05, r) == pytest.approx(0)
    assert turn((0.1, 0), (-0.1, 0), 0.05, r) == pytest.approx(1)
    assert turn((0.1, 0), (0, 0.1), 0.05, r) == pytest.approx(0.5)
    assert turn((0.01, 0), (-0.1, 0), 0.05, r) == 0     # 一邊幾乎站著：不看方向


def test_turn_penalty_prefers_the_one_running_on():
    """跟丟 1 秒後，同一帶出現兩段：一個繼續往右、一個往左跑回來 → 有轉彎成本時接繼續往右的。"""
    dets = (_run(1, 0, 3, 0.30, 0.45, RED) + _run(8, 4, 7, 0.50, 0.65, RED)
            + _run(9, 4, 7, 0.50, 0.35, RED, y=0.505))
    res = stitch(dets, StitchRules(aspect=1.0, w_turn=4.0, turn_speed=0.5))
    assert [1, 8] in res.mapping.values()


def test_overlap_trims_only_cut_edges():
    ds = _run(1, 0, 3, 0.1, 0.2, RED)
    assert Piece(0, 1, ds).clean(True, 1.0) == ds                      # 自然結束：不扣
    cut = Piece(0, 1, ds, cut_end=True).clean(True, 1.0)
    assert cut[-1].t == pytest.approx(2.0) and cut[0] is ds[0]


def test_pictures_come_from_the_main_team():
    ds = _run(5, 0, 4, 0.40, 0.45, RED) + _run(5, 4.1, 8, 0.45, 0.50, BEIGE)
    team = {RED: 0, BEIGE: 1}
    keep = main_team(ds, lambda d: team[d.color])
    assert {d.color for d in keep} == {RED}
    shots = pick_shots(ds, [5], aspect=1.0, team_of=lambda d: team[d.color])
    assert len(shots[5]) == 3 and {d.color for d in shots[5]} == {RED}
    assert {d.color for d in pick_shots(ds, [5], aspect=1.0)[5]} == {RED, BEIGE}   # 不給 team_of：會混


def test_settings_turn_the_lock_on():
    from infra.config import load_stitching
    r = load_stitching()
    assert r.team_run > 0 and r.w_turn > 0 and r.overlap_s == 0


# ---------- 誰不是場上球員（domain/roles.py）----------
import re  # noqa: E402
from pathlib import Path  # noqa: E402

from adapters.video import tracks_payload  # noqa: E402
from domain.roles import ROLE_KEEPER, ROLE_OTHER, ROLE_PLAYER, RoleRules, assign_roles  # noqa: E402
from domain.tracking import TrackingRules, summarize  # noqa: E402

BLACK, GREEN = (25, 25, 25), (40, 200, 60)
MIG20 = (Path(__file__).resolve().parent.parent / "supabase" / "migrations" / "0020_track_roles.sql").read_text(encoding="utf-8")


def _match():
    """紅隊 5 人、米色隊 4 人在中間跑；一個黑衣裁判在中間；一個綠衣門將站在最右邊。"""
    dets = []
    for k in range(5):
        dets += _run(10 + k, 0, 30, 0.30 + 0.05 * k, 0.32 + 0.05 * k, RED, y=0.3 + 0.05 * k)
    for k in range(4):
        dets += _run(20 + k, 0, 30, 0.32 + 0.05 * k, 0.34 + 0.05 * k, BEIGE, y=0.35 + 0.05 * k)
    dets += _run(30, 0, 30, 0.50, 0.52, BLACK, y=0.5)
    dets += _run(31, 0, 30, 0.95, 0.96, GREEN, y=0.5)
    return dets


def test_roles_find_referee_and_keeper():
    dets = _match()
    rows = assign_roles(dets, summarize(dets, TrackingRules(sample_fps=10, min_track_seconds=5)), RoleRules(),
                        StitchRules(aspect=1.0))
    role = {r.track: r.role for r in rows}
    team = {r.track: r.team for r in rows}
    assert role[30] == ROLE_OTHER and role[31] == ROLE_KEEPER
    assert all(role[t] == ROLE_PLAYER for t in list(range(10, 15)) + list(range(20, 24)))
    assert {team[t] for t in range(10, 15)} == {"A"} and {team[t] for t in range(20, 24)} == {"B"}   # 人多的叫 A
    assert team[30] is None and team[31] is None


def test_shadowed_shirt_is_still_a_player():
    shade = (160, 32, 32)                                  # 同一件紅衣在陰影下暗一點
    dets = _match() + _run(15, 0, 30, 0.40, 0.42, shade, y=0.6)
    rows = assign_roles(dets, summarize(dets, TrackingRules(sample_fps=10, min_track_seconds=5)), RoleRules(),
                        StitchRules(aspect=1.0))
    r15 = next(r for r in rows if r.track == 15)
    assert r15.role == ROLE_PLAYER and r15.team == "A"


def test_payload_role_matches_0020():
    cols = re.findall(r"as r\((.*?)\);", MIG20, re.S)
    names = {c.strip().split()[0] for c in cols[-1].split(",")}
    assert names == set(tracks_payload(summarize(_match(), TrackingRules(sample_fps=10, min_track_seconds=5)))[0])
    assert "'player', 'keeper', 'other'" in MIG20


def test_0020_permissions():
    fn = MIG20.split("create or replace function public.split_video_track")[1]
    assert "security definer" in fn and "set search_path = public" in fn
    assert "can_manage(tr.team_id)" in fn and "is_member(tr.team_id)" in fn
    assert "revoke all on function public.split_video_track(uuid, numeric) from public, anon" in MIG20
    assert "grant execute on function public.split_video_track(uuid, numeric) to authenticated" in MIG20
    assert not re.search(r"grant [^;]*(insert|update|delete)[^;]* on public\.video_tracks", MIG20)


def test_0021_our_side_permissions():
    """選哪一隊是我們、移隊：只有球隊管理員，只能透過函式；網站的選項跟資料庫一樣。"""
    root = Path(__file__).resolve().parent.parent
    sql = (root / "supabase" / "migrations" / "0021_our_side.sql").read_text(encoding="utf-8")
    for fn, args in (("set_video_side", "uuid, text"), ("move_video_tracks", "uuid[], text")):
        body = sql.split(f"create or replace function public.{fn}")[1].split("$$;")[0]
        assert "security definer" in body and "set search_path = public" in body
        assert "can_manage(v.team_id)" in body and "is_member(v.team_id)" in body
        assert sql.count(f"public.{fn}({args})") == 2       # 收回一次、給 authenticated 一次
    assert "from public, anon" in sql and "to authenticated" in sql and "grant update" not in sql
    assert "in ('A', 'B', 'unsure')" in sql
    assert 'export type OurSide = "A" | "B" | "unsure"' in (root / "web" / "lib" / "video.ts").read_text(encoding="utf-8")


def test_roles_settings():
    from infra.config import load_roles
    r = load_roles()
    assert r.other_hue > 0 and r.darker > 0 and 0 < r.keeper_edge < 0.5


# ---------- re-ID 指紋（infra/video/reid.py、domain/stitching.py）----------
from domain.stitching import mean_emb, reid_dist  # noqa: E402


def _emb(seed: int) -> bytes:
    """假的指紋：不同 seed 幾乎不像，同一個 seed 一模一樣。"""
    import random
    rnd = random.Random(seed)
    return bytes((rnd.randint(-120, 120)) % 256 for _ in range(64))


def _with_emb(dets, seed):
    return [replace(d, emb=_emb(seed)) if i % 10 == 0 else d for i, d in enumerate(dets)]


def test_reid_distance():
    a, b = mean_emb([_emb(1)]), mean_emb([_emb(2)])
    assert reid_dist(a, a) == pytest.approx(0, abs=1e-9)
    assert 0.6 < reid_dist(a, b) < 1.4                       # 隨便兩個人：差不多沒關係
    assert reid_dist(a, None) is None and mean_emb([]) is None
    neg = bytes((-(v - 256 if v > 127 else v)) % 256 for v in _emb(1))
    assert reid_dist(a, mean_emb([neg])) == pytest.approx(2, abs=1e-6)


def test_reid_decides_between_two_lookalikes():
    """跟丟後同一帶出現兩個顏色一樣的人：指紋像的那個才是。"""
    dets = (_with_emb(_run(1, 0, 3, 0.30, 0.45, RED), 7) + _with_emb(_run(8, 4, 7, 0.50, 0.55, RED), 3)
            + _with_emb(_run(9, 4, 7, 0.50, 0.55, RED, y=0.51), 7))
    on = stitch(dets, StitchRules(aspect=1.0, w_reid=8.0))
    assert [1, 9] in on.mapping.values()
    gate = stitch(dets, StitchRules(aspect=1.0, w_reid=0.0, max_reid=0.5))
    assert [1, 8] not in gate.mapping.values()               # 擋掉長相差太多的


def test_csv_keeps_reid(tmp_path):
    pytest.importorskip("numpy")
    from infra.video.reid import pack, quantize, unpack
    from infra.video.tracker import read_csv, write_csv
    import numpy as np
    v = np.ones(512, dtype=np.float32) / np.sqrt(512)
    raw = quantize(v)
    assert len(raw) == 512 and unpack(pack(raw)) == raw and pack(None) == "" and unpack("") is None
    d = Detection(1.0, 3, PLAYER, 0.5, 0.5, 0.02, 0.05, 0.9, RED, None, raw)
    back = read_csv(write_csv(tmp_path / "x.tracks.csv", [d, replace(d, t=1.1, emb=None)]))
    assert back[0].emb == raw and back[1].emb is None


def test_osnet_matches_torchreid_layer_names():
    """OSNet 照原作者的層名寫，torchreid 的權重才載得進來（Colab 才有 torch）。"""
    pytest.importorskip("torch")
    from infra.video.reid import _build
    _, model = _build()
    keys = set(model.state_dict())
    assert {"conv1.conv.weight", "conv2.0.conv2d.3.conv2.weight", "conv2.0.gate.fc1.weight", "conv4.1.conv3.bn.running_var",
            "conv5.conv.weight", "fc.0.weight", "fc.1.running_mean"} <= keys
    assert len(keys) == 565


def test_reid_settings():
    from infra.config import load_stitching, load_tracking
    _, tools = load_tracking()
    assert float(tools["reid_fps"]) > 0 and load_stitching().w_reid > 0


def test_a_bright_referee_is_not_a_team():
    """v3.4：螢光黃的裁判只有一個人，不能自己占掉一隊（118576：兩隊被擠成同一隊）。"""
    from domain.stitching import _two_means
    blue = [((135 + i % 3, 101 + i % 5, 29.0), 1200) for i in range(9)]
    white = [((130 + i % 3, 114 + i % 5, 40.0), 1200) for i in range(9)]
    centers = _two_means(blue + white + [((129, 167, 42.0), 1500)])
    assert sorted(round(c[1]) for c in centers)[1] < 125
    assert min(c[1] for c in centers) < 108
