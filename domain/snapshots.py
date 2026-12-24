"""球員小圖要截哪幾格（Core，v3.1.2）。純 Python。

比喻：幫每個追蹤編號挑「大頭照」。同一個人一場會出現很多格，
挑前、中、後段各一格：人比較大、旁邊沒有別人擋住、不在畫面邊邊的那一格，
球隊管理員看小圖就認得出是誰。截圖、拼成一張對照圖在 infra/video/sheet.py。
"""
from collections import defaultdict
from dataclasses import dataclass

from domain.tracking import PLAYER, Detection


@dataclass(frozen=True)
class ShotRules:
    per_track: int = 3          # 每個編號幾張
    edge: float = 0.01          # 框碰到畫面邊邊（比例）就不要
    clear: float = 1.0          # 旁邊的人離多遠（幾個身高）算「沒被擋住」


def _isolation(d: Detection, others: list[Detection], aspect: float) -> float:
    """離同一格裡最近的另一個人有多遠（以這個人的身高為單位）；越遠越不會被擋住。"""
    best = 99.0
    for o in others:
        if o is d:
            continue
        dx, dy = (o.x - d.x) * aspect, o.y - d.y
        best = min(best, (dx * dx + dy * dy) ** 0.5 / max(d.h, 1e-6))
    return best


def _score(d: Detection, iso: float, rules: ShotRules) -> float:
    if d.x - d.w / 2 < rules.edge or d.x + d.w / 2 > 1 - rules.edge or d.y - d.h / 2 < rules.edge or d.y + d.h / 2 > 1 - rules.edge:
        return -1.0
    return d.h * (1.0 if iso >= rules.clear else 0.3) * (0.5 + d.conf)


def pick_shots(dets: list[Detection], tracks: list[int], aspect: float = 1.0,
               rules: ShotRules = ShotRules()) -> dict[int, list[Detection]]:
    """每個列出來的編號挑 per_track 格（時間先後排好）：整段平均切成幾段，每段挑分數最高的。"""
    want = set(tracks)
    frames: dict[float, list[Detection]] = defaultdict(list)
    mine: dict[int, list[Detection]] = defaultdict(list)
    for d in dets:
        if d.kind != PLAYER:
            continue
        frames[d.t].append(d)
        if d.track in want:
            mine[d.track].append(d)
    out: dict[int, list[Detection]] = {}
    for no in tracks:
        ds = sorted(mine.get(no, []), key=lambda d: d.t)
        if not ds:
            continue
        n = min(rules.per_track, len(ds))
        picks = []
        for i in range(n):
            part = ds[i * len(ds) // n:(i + 1) * len(ds) // n]
            picks.append(max(part, key=lambda d: _score(d, _isolation(d, frames[d.t], aspect), rules)))
        out[no] = picks
    return out
