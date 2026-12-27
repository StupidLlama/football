"""v3.3.2：寄信、忘記密碼、機器人檢查（不用連網路）。"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"


def _read(rel: str) -> str:
    return (WEB / rel).read_text(encoding="utf-8")


def test_every_email_call_sends_the_robot_check():
    """Supabase 打開機器人檢查後，少帶 token 的地方會整個不能用。"""
    calls = 0
    for p in [*(WEB / "app").rglob("*.tsx"), *(WEB / "components").rglob("*.tsx"), *(WEB / "lib").rglob("*.ts*")]:
        text = p.read_text(encoding="utf-8")
        for m in re.finditer(r"\.(signInWithPassword|signUp|resetPasswordForEmail|resend|signInWithOtp)\(", text):
            calls += 1
            assert "captchaToken" in text[m.start():m.start() + 300], f"{p.name}: {m.group(1)}"
    assert calls == 4


def test_links_are_used_only_after_a_press():
    """有些信箱會先自動打開連結：不能一打開頁面就用掉。"""
    for rel in ("app/reset-password/page.tsx", "app/confirm-email/page.tsx"):
        text = _read(rel)
        before, handler = text.split("async function ", 1)
        assert "verifyOtp" in handler and "verifyOtp" not in before, rel
    assert "verifyOtp" not in _read("components/link-token.tsx")


def test_email_templates_match_the_pages():
    for name, page in (("reset-password", "reset-password"), ("confirm-signup", "confirm-email")):
        html = (ROOT / "supabase" / "templates" / f"{name}.html").read_text(encoding="utf-8")
        assert f'{{{{ .SiteURL }}}}/{page}#t={{{{ .TokenHash }}}}' in html, name
        assert "ConfirmationURL" not in html
        assert (WEB / "app" / page / "page.tsx").exists()


def test_csp_allows_cloudflare_only_when_configured():
    cfg = _read("next.config.mjs")
    assert 'NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim() ? " https://challenges.cloudflare.com" : ""' in cfg
    assert "frame-src 'self'${robot}" in cfg


def test_secret_key_never_in_the_website():
    for p in WEB.rglob("*"):
        if not p.is_file() or "node_modules" in p.parts or ".next" in p.parts or p.suffix not in {".ts", ".tsx", ".mjs", ".example"}:
            continue
        assert "TURNSTILE_SECRET" not in p.read_text(encoding="utf-8"), p


def test_privacy_names_the_new_services():
    privacy = _read("app/privacy/page.tsx")
    for must in ("Cloudflare（Turnstile）", "Gmail（Google）", "機器人檢查"):
        assert must in privacy, must
