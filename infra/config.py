"""讀取 config/settings.toml → 核心的 RatingRules ＋ 翻譯層的 FormSpec。"""
import tomllib
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from adapters.form import FormSpec
from domain.formations import Formation, Slot
from domain.models import Ability, Category, RatingRules
from domain.performance import Dimension, PerformanceRules
from domain.roles import RoleRules
from domain.stitching import StitchRules
from domain.ball import BallRules
from domain.tracking import FollowRules, TrackingRules
from domain.video import VideoRules
from stats.benchmark import Standard

ROOT = Path(__file__).resolve().parent.parent
SETTINGS_PATH = ROOT / "config" / "settings.toml"
FORMATIONS_PATH = ROOT / "config" / "formations.toml"
PERFORMANCE_PATH = ROOT / "config" / "performance.toml"


def _read(path: Path) -> dict:
    with open(path, "rb") as f:
        return tomllib.load(f)


def load_rules(path: Path = SETTINGS_PATH) -> RatingRules:
    raw = _read(path)
    categories = tuple(
        Category(c["name"], c["color"], tuple(Ability(a["key"], a["label"], c["name"]) for a in c["abilities"]))
        for c in raw["categories"])
    lineup = raw.get("lineup", {})
    return RatingRules(categories=categories, position_weights=raw["positions"],
                       top_n=raw.get("recommend", {}).get("top_n", 3),
                       good_bonus=float(lineup.get("good_bonus", 10)),
                       bad_penalty=float(lineup.get("bad_penalty", 15)))


def load_form_spec(path: Path = SETTINGS_PATH) -> FormSpec:
    raw = _read(path)
    form = raw["form"]
    return FormSpec(
        columns={k: form[k] for k in ("name", "nickname", "good_positions", "bad_positions")},
        ability_columns={a["key"]: a["column"] for c in raw["categories"] for a in c["abilities"]},
        message_prefix=form["message_prefix"],
        timestamp=form.get("timestamp"),
        message_overrides=raw.get("message_overrides", {}),
        weak_side=form.get("weak_side"),
    )


def load_feedback_url(path: Path = SETTINGS_PATH) -> str:
    """[feedback] url：意見回饋表單的網址，空白 = 不顯示回饋按鈕。"""
    return str(_read(path).get("feedback", {}).get("url", "")).strip()


def load_moved_to(path: Path = SETTINGS_PATH) -> str:
    """[site] moved_to：舊網站搬家後的新網址；有值時 app.py 只顯示搬家公告（v2.9 舊網站退役）。"""
    return str(_read(path).get("site", {}).get("moved_to", "")).strip()


@dataclass(frozen=True)
class ScheduleSettings:
    team: str
    worksheet: str
    duty_worksheet: str


def load_schedule_settings(path: Path = SETTINGS_PATH) -> ScheduleSettings:
    raw = _read(path)
    sched = raw.get("schedule", {})
    return ScheduleSettings(team=str(raw.get("team", {}).get("name", "")).strip(),
                            worksheet=sched.get("worksheet", "上學期賽程表"),
                            duty_worksheet=sched.get("duty_worksheet", "裁判"))


def load_formations(path: Path = FORMATIONS_PATH) -> tuple[Formation, ...]:
    return tuple(
        Formation(f["name"], int(f["size"]),
                  tuple(Slot(s["code"], s["role"], float(s["x"]), float(s["y"])) for s in f["slots"]))
        for f in _read(path)["formations"])


def load_performance(path: Path = PERFORMANCE_PATH) -> PerformanceRules:
    raw = _read(path)
    return PerformanceRules(
        dimensions=tuple(Dimension(d["key"], d["label"]) for d in raw["dimensions"]),
        tasks={role: p["task"] for role, p in raw["positions"].items()},
        weights={role: p["weights"] for role, p in raw["positions"].items()},
    )


def load_video(path: Path = SETTINGS_PATH) -> tuple[VideoRules, float]:
    """[video]：品質門檻，和每幾秒取一格（sample_every，給 infra/video 用）。"""
    raw = dict(_read(path).get("video", {}))
    every = float(raw.pop("sample_every", 10))
    return VideoRules(**raw), every


def load_tracking(path: Path = SETTINGS_PATH) -> tuple[TrackingRules, dict]:
    """[tracking]：追蹤規則（給 Core）和工具設定（模型、畫面大小、信心分數、驗收門檻，給 infra/video/tracker.py）。"""
    raw = dict(_read(path).get("tracking", {}))
    rules = TrackingRules(**{k: raw.pop(k) for k in ("sample_fps", "min_track_seconds", "max_tracks") if k in raw})
    return rules, raw


def load_stitching(path: Path = SETTINGS_PATH, aspect: float | None = None) -> StitchRules:
    """[stitching]：追蹤片段合併的門檻；aspect = 影片寬 ÷ 高（不給就用預設的 4096×1080）。"""
    raw = dict(_read(path).get("stitching", {}))
    if aspect:
        raw["aspect"] = aspect
    return StitchRules(**raw)


def load_follow(path: Path = SETTINGS_PATH) -> FollowRules:
    """[follow]：v3.2 重新編號的門檻（給 infra/video/follow.py）。"""
    return FollowRules(**_read(path).get("follow", {}))


def load_ball(path: Path = SETTINGS_PATH) -> tuple[bool, BallRules, dict]:
    """[ball]：要不要找球、挑球的規則（domain/ball.py）、看畫面的設定（infra/video/ball.py）。"""
    raw = dict(_read(path).get("ball", {}))
    seeing = {k: raw.pop(k) for k in ("every_s", "conf", "brighter") if k in raw}
    raw.pop("net", None)                                   # 自己訓練的模型：load_ball_net
    sure = float(raw.pop("net_conf", 0.2))
    raw["sure"] = sure if float(raw.pop("net_faint", 0)) > 0 else 0.0      # 有放寬才需要分「有把握」和「沒把握」
    return bool(raw.pop("on", False)), BallRules(**raw), seeing


def load_ball_net(path: Path = SETTINGS_PATH) -> tuple[str, float]:
    """[ball] net：自己訓練的找球模型放在哪（空的 = 不用）、信心門檻（net_faint > 0 就放寬到那裡，沒把握的點只拿來補人堆裡的球）。"""
    raw = _read(path).get("ball", {})
    return str(raw.get("net", "")), float(raw.get("net_faint", 0) or raw.get("net_conf", 0.2))


def load_roles(path: Path = SETTINGS_PATH) -> RoleRules:
    """[roles]：猜誰不是場上球員（裁判、門將、場邊的人）的門檻（給 domain/roles.py）。"""
    return RoleRules(**_read(path).get("roles", {}))


def load_benchmark(path: Path = SETTINGS_PATH) -> Standard:
    """[benchmark]：追蹤設定成績單的及格標準（給 stats/benchmark.py）。"""
    return Standard(**_read(path).get("benchmark", {}))


def load_colab(path: Path = SETTINGS_PATH) -> dict:
    """[colab]：Colab 回報進度的網站（Supabase 網址、publishable key，都是公開的）。"""
    raw = _read(path).get("colab", {})
    return {"url": raw.get("supabase_url", ""), "key": raw.get("publishable_key", "")}


@lru_cache(maxsize=1)
def rules() -> RatingRules:
    return load_rules()


@lru_cache(maxsize=1)
def form_spec() -> FormSpec:
    return load_form_spec()


@lru_cache(maxsize=1)
def feedback_url() -> str:
    return load_feedback_url()


def moved_to() -> str:
    return load_moved_to()


@lru_cache(maxsize=1)
def formations() -> tuple[Formation, ...]:
    return load_formations()


@lru_cache(maxsize=1)
def performance() -> PerformanceRules:
    return load_performance()


@lru_cache(maxsize=1)
def schedule_settings() -> ScheduleSettings:
    return load_schedule_settings()
