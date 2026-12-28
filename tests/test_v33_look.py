"""v3.3 新外觀：全站同一套顏色和字體、圖示、動畫的規則。"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1] / "web"
CSS = (WEB / "app/globals.css").read_text(encoding="utf-8")
TSX = {str(p.relative_to(WEB)): p.read_text(encoding="utf-8") for d in ("app", "components") for p in (WEB / d).rglob("*.tsx")}


def test_old_colours_are_gone():
    """v2.11 戰情室的底色和框線不能再出現（混在一起會看到兩種黑）。首頁的轉播動畫是一張圖，除外。"""
    for rel, src in TSX.items():
        if rel == "components/broadcast-hero.tsx":
            continue
        for old in ("#0B1220", "#111A2B", "#1F2B42"):
            assert old not in src, f"{rel} 還有舊的顏色 {old}"
    assert "#111A2B" not in CSS and "#1F2B42" not in CSS


def test_one_font_and_important_colour():
    layout = TSX["app/layout.tsx"]
    assert "Noto_Sans_TC" in layout and "Barlow" not in layout and "LXGW" not in layout
    assert "--acc: #B9F63B" in CSS


def test_everything_stops_with_reduced_motion():
    last = CSS[CSS.rindex("@media (prefers-reduced-motion: reduce)"):]
    assert "animation: none !important" in last and "transition: none !important" in last


def test_animations_only_move_layers():
    """會讓整頁重新排版的屬性不能做動畫（手機會卡）。"""
    for frames in re.findall(r"@keyframes [\w-]+ \{(.*?\})\s*\}", CSS, re.S):
        assert not re.search(r"(?<![-\w])(width|height|top|left|margin|padding|font-size)\s*:", frames), frames[:120]


def test_extra_formations_stay_out_of_video_analysis():
    """只給組隊用的陣型不能混進影片分析用的那一份（會猜錯場上的陣型）。"""
    for rel, src in TSX.items():
        if "more-formations" in src:
            assert rel in ("app/t/[teamId]/lineup/page.tsx", "components/lineup-share.tsx", "components/lineup-pitch.tsx",
                           "components/chat-message.tsx"), rel  # 聊天室只是畫出存好的陣容
    assert "more-formations" not in (WEB / "lib/match-roles.ts").read_text(encoding="utf-8")


def test_deleting_says_what_gets_deleted():
    """刪除、移出、作廢的視窗都要寫清楚是什麼、救不救得回來。"""
    for rel, src in TSX.items():
        if rel == "components/confirm-button.tsx":
            continue
        for m in re.finditer(r"<ConfirmButton\b", src):
            tag = src[m.start():m.start() + 700]
            assert "title=" in tag and "detail=" in tag, f"{rel}：{tag[:80]}"
