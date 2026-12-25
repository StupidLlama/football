"""v3.3 雲端 GPU 試跑（infra/cloud）：算價錢、比哪張卡便宜；影片一定會刪、不帶個資上去。"""
from pathlib import Path

import pytest

from infra.cloud.trial import cheapest, price_per_second, table

ROOT = Path(__file__).resolve().parent.parent


def test_cheapest_is_about_the_match_not_the_hourly_price():
    # A10 一秒比較貴，但快很多 → 整場反而便宜
    fast = {"T4": {"video_s": 60, "run_s": 60, "load_s": 5}, "A10": {"video_s": 60, "run_s": 20, "load_s": 5}}
    assert price_per_second("A10") > price_per_second("T4")
    assert cheapest(fast) == "A10"
    assert table(fast).splitlines()[1].startswith("A10") and table(fast).splitlines()[1].endswith("*")
    # T4 跟影片一樣快：90 分鐘約 5400 秒 ×（顯示卡＋4 核心＋8 GiB）≈ 1.19 美元
    assert price_per_second("T4") * 5405 == pytest.approx(1.19, abs=0.01)


def test_only_code_goes_to_the_cloud_and_the_video_is_always_deleted():
    code = (ROOT / "infra/cloud/modal_app.py").read_text(encoding="utf-8")
    assert 'for name in ("domain", "stats", "adapters", "infra", "config")' in code       # data/、.env、.streamlit/ 不帶上去
    assert code.index("finally:") < code.index("videos.remove_file(")
    assert "timeout=" in code
