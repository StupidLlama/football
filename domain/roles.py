"""誰不是場上球員（Core，v3.1.2）。純 Python。

比喻：賽前點名。場上除了兩隊的球員，還有裁判、邊審、場邊的教練和替補，
YOLO 只認得「人」，全部都會被框起來、拿到編號。這裡用兩個線索把他們挑出來：

1. 球衣跟兩隊都不一樣：色調離兩隊都很遠（裁判黃衣、門將綠衣），或比兩隊都暗很多（裁判、邊審常穿黑衣）。
2. 穿不一樣的人裡，平常待在畫面最左或最右邊（球門那頭）的，比較可能是守門員；其他的當成裁判或場邊的人。

只是「猜」：網站上分開列，球隊管理員一樣可以對應球員；不會刪掉任何編號。門檻在 config/settings.toml 的 [roles]。
"""
from collections import Counter
from dataclasses import dataclass, replace
from statistics import median

from domain.stitching import StitchRules, _color_dist, _shirt, team_labels
from domain.tracking import PLAYER, TEAM_A, TEAM_B, Detection, TrackSummary

ROLE_PLAYER, ROLE_KEEPER, ROLE_OTHER = "player", "keeper", "other"
ROLES = (ROLE_PLAYER, ROLE_KEEPER, ROLE_OTHER)


@dataclass(frozen=True)
class RoleRules:
    other_hue: float = 0.6      # 色調離比較近的那隊，超過兩隊色調差的幾倍 → 穿不一樣
    darker: float = 20.0        # 比兩隊都暗這麼多（Lab 的亮度 L，0–255）→ 穿不一樣（黑衣裁判）
    keeper_edge: float = 0.1    # 平常的位置在全部球員最左／最右這麼多比例以外 → 可能是守門員


def _shade(d: Detection) -> float | None:
    """上衣亮度：有長相用 Lab 的 L，沒有就用 RGB 平均換成同一個尺度。"""
    if d.look is not None and len(d.look) >= 3:
        return d.look[0]
    if d.color is not None:
        return sum(d.color) / 3
    return None


def _quantile(xs: list[float], q: float) -> float:
    xs = sorted(xs)
    return xs[min(len(xs) - 1, max(0, int(q * (len(xs) - 1) + 0.5)))]


def assign_roles(detections: list[Detection], tracks: list[TrackSummary], rules: RoleRules = RoleRules(),
                 stitch_rules: StitchRules = StitchRules()) -> list[TrackSummary]:
    """每個列出來的編號：重新分隊（只看色調，陰影下不會分錯）＋猜是不是球員。人多的那隊叫 A。"""
    players = [d for d in detections if d.kind == PLAYER and d.track >= 0]
    labels = team_labels(players, stitch_rules)
    want = {t.track for t in tracks}
    mine: dict[int, list[Detection]] = {}
    for d in players:
        if d.track in want:
            mine.setdefault(d.track, []).append(d)

    info = {}
    for t in tracks:
        ds = mine.get(t.track, [])
        teams = Counter(x for x in (labels.get(id(d)) for d in ds) if x is not None)
        hues = [c for c in (_shirt(d) for d in ds) if c is not None]
        shades = [s for s in (_shade(d) for d in ds) if s is not None]
        info[t.track] = (teams.most_common(1)[0][0] if teams else None,
                         tuple(median(c[i] for c in hues) for i in range(len(hues[0]))) if hues else None,
                         median(shades) if shades else None, len(ds))

    def center(k: int, skip: set[int]):
        rows = [(h, sh, n) for no, (team, h, sh, n) in info.items()
                if team == k and h is not None and sh is not None and no not in skip]
        if not rows:
            return None
        w = sum(n for *_, n in rows)
        return (tuple(sum(h[i] * n for h, _, n in rows) / w for i in range(len(rows[0][0]))),
                sum(sh * n for _, sh, n in rows) / w, w)

    def odd_ones(c0, c1) -> set[int]:
        hue_gap = _color_dist(c0[0], c1[0]) or 1e-6
        darkest = min(c0[1], c1[1])
        out: set[int] = set()
        for no, (_, hue, shade, _) in info.items():
            if hue is not None and min(_color_dist(hue, c0[0]) or 0, _color_dist(hue, c1[0]) or 0) > rules.other_hue * hue_gap:
                out.add(no)
            if shade is not None and shade < darkest - rules.darker:
                out.add(no)
        return out

    # 先用全部的人算兩隊的樣子，挑出穿不一樣的；再扣掉他們重算一次（裁判會把那隊的顏色拉偏）
    odd: set[int] = set()
    for _ in range(2):
        c0, c1 = center(0, odd), center(1, odd)
        if c0 is None or c1 is None:
            return tracks
        odd = odd_ones(c0, c1)
    c0, c1 = center(0, odd), center(1, odd)
    if c0 is None or c1 is None:
        return tracks
    big = 0 if c0[2] >= c1[2] else 1
    xs = [d.x for d in players]
    lo, hi = _quantile(xs, rules.keeper_edge), _quantile(xs, 1 - rules.keeper_edge)

    out = []
    for t in tracks:
        team = info[t.track][0]
        side = None if team is None else (TEAM_A if team == big else TEAM_B)
        role = ROLE_PLAYER
        if t.track in odd:
            role = ROLE_KEEPER if (t.x < lo or t.x > hi) else ROLE_OTHER
            side = None
        out.append(replace(t, team=side, role=role))
    return out
