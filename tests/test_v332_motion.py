"""v3.3.2 動畫和換頁速度：這些寫法拿掉的話，點選單又會變成等伺服器、或共用的電腦看得到上一個人的資料。"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"
read = lambda p: (WEB / p).read_text(encoding="utf-8")


def test_team_pages_are_static_shells():
    """每一層有 [參數] 的資料夾都要有 generateStaticParams，不然整頁變回每次都由伺服器產生。"""
    for d in [p for p in (WEB / "app/t").rglob("[[]*[]]") if p.is_dir()]:
        layout = (d / "layout.tsx").read_text(encoding="utf-8")
        assert "generateStaticParams" in layout and '"use client"' not in layout, d


def test_menu_pages_are_ready_before_the_click():
    shell = read("components/shell.tsx")
    assert shell.count(" prefetch ") >= 2 and "router.prefetch(" in shell


def test_kept_data_is_forgotten_on_sign_out():
    auth = read("lib/auth.tsx")
    out = auth[auth.index("const signOut"):]
    assert "forgetAll()" in out and "forgetPolicy()" in out
    memo = read("lib/memo.ts")
    assert "localStorage" not in memo and "sessionStorage" not in memo
    for p in ("lib/team.tsx", "app/t/[teamId]/chat/page.tsx"):
        assert re.search(r"const memo = `[^`]*(userId|user_id)", read(p)), f"{p} 的鑰匙要包含是誰登入的"


def test_shared_motion_respects_reduced_motion():
    kit = read("components/motion-kit.ts")
    for name in ("enter", "pop", "bump", "burst"):
        body = kit[kit.index(f"export function {name}("):]
        assert "isCalm()" in body[:900], name
    assert not re.search(r"animate\(\[\{ (width|left|top|margin)", kit), "只動 transform、scale、opacity"
