"""v3.3 隱私權政策：上傳到自己的 Drive、Modal 雲端分析、Google 使用者資料（Google OAuth 審查要看）。"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"


def _read(rel: str) -> str:
    return (WEB / rel).read_text(encoding="utf-8")


def test_policy_covers_cloud_analysis_and_is_bumped():
    privacy = _read("app/privacy/page.tsx")
    for must in ("Modal", "drive.file", "傳到國外", "跑完或出錯都會刪掉影片", "大約 8 天", "雲端分析的用量", "是不是網站管理員開始的",
                 "不做人臉辨識", "Limited Use", "myaccount.google.com/connections", "上次用的 Google 帳號", "上傳時的同意確認"):
        assert must in privacy, must
    version = re.search(r'POLICY_VERSION = "([\d-]+)"', _read("lib/policies.ts")).group(1)
    assert version >= "2026-12-26", "政策內容改了，要更新 POLICY_VERSION"


def test_terms_cover_video_rights_and_quota():
    terms = _read("app/terms/page.tsx")
    for must in ("有權利使用的影片", "額度", "整個網站的上限", "多個帳號", "取得影片裡球員的同意", "父母或法定代理人"):
        assert must in terms, must


def test_drive_scope_matches_policy():
    """政策寫的範圍要跟程式真的要的一樣：換範圍就要改政策。"""
    assert 'DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file"' in _read("lib/drive.ts")
