// 組隊用的陣型（純計算）：設定檔的 10 種，加上只給組隊用的 11 種。
//
// 多的陣型**不能**放進 config/formations.toml：影片分析會拿設定檔裡的每一種去猜場上的陣型（lib/match-roles.ts），
// 種類一多就容易猜錯。所以只有組隊頁和分享頁讀這裡，影片那邊讀 lib/config 的 FORMATIONS。
//
// 這裡用「一排一排」寫（從後衛到前鋒，每一排從左到右），座標自動平均分開：
// 從球門到對面禁區每一排距離一樣，同一排左右也一樣遠；兩個人的那一排靠近中間。
import type { Formation, Slot } from "./lineup.ts";

const B4 = "LB LCB RCB RB", B3 = "LCB CB RCB", B5 = "LWB LCB CB RCB RWB";
const MID4 = "LM LCM RCM RM", TWO = "LST RST", WIDE = "LW ST RW";

const ROWS: Record<number, Record<string, string[]>> = {
  11: {
    "4-3-3": [B4, "LCM CDM RCM", WIDE],
    "4-4-2": [B4, MID4, TWO],
    "4-2-3-1": [B4, "LDM RDM", "LW CAM RW", "ST"],
    "4-1-4-1": [B4, "CDM", MID4, "ST"],
    "4-5-1": [B4, "LM LCM CDM RCM RM", "ST"],
    "4-4-1-1": [B4, MID4, "CAM", "ST"],
    "4-1-2-1-2": [B4, "CDM", "LCM RCM", "CAM", TWO],
    "4-2-2-2": [B4, "LDM RDM", "LAM RAM", TWO],
    "4-3-2-1": [B4, "LCM CDM RCM", "LAM RAM", "ST"],
    "3-5-2": [B3, "LWB LCM CDM RCM RWB", TWO],
    "3-4-3": [B3, "LWB LCM RCM RWB", WIDE],
    "3-4-2-1": [B3, "LWB LCM RCM RWB", "LAM RAM", "ST"],
    "5-3-2": [B5, "LCM CDM RCM", TWO],
    "5-4-1": [B5, MID4, "ST"],
  },
  8: {
    "3-3-1": ["LB CB RB", "LM CM RM", "ST"],
    "3-2-2": ["LB CB RB", "LCM RCM", TWO],
    "2-3-2": ["LCB RCB", "LM CM RM", TWO],
    "2-4-1": ["LCB RCB", MID4, "ST"],
    "3-1-3": ["LB CB RB", "CDM", WIDE],
    "2-1-3-1": ["LCB RCB", "CDM", "LM CM RM", "ST"],
    "2-1-2-1-1": ["LCB RCB", "CDM", "LM RM", "CAM", "ST"],
  },
};

const PAIR: Record<string, string> = { LB: "LB/RB", RB: "LB/RB", LWB: "LWB/RWB", RWB: "LWB/RWB", LM: "LM/RM", RM: "LM/RM", LW: "LW/RW", RW: "LW/RW" };
/** 位置名稱 → 位置類型：LCB → CB、LAM → CAM、LB → LB/RB。 */
export function roleOf(code: string): string {
  if (PAIR[code]) return PAIR[code];
  const core = code.replace(/^[LR](?=(CB|CM|DM|AM|ST)$)/, "");
  return core === "DM" || core === "AM" ? `C${core}` : core;
}

/** 平均分開的座標（公尺，球場 105 × 68，進攻方向朝右、y 大 = 左邊路，跟設定檔一樣）。 */
function spread(rows: string[]): Map<string, { x: number; y: number }> {
  const all = ["GK", ...rows].map((r) => r.split(" "));
  const out = new Map<string, { x: number; y: number }>();
  all.forEach((row, d) => row.forEach((code, i) => out.set(code, {
    x: 8 + (d * 84) / (all.length - 1),
    y: 34 - (i - (row.length - 1) / 2) * (row.length === 2 ? 25 : 66 / row.length),
  })));
  return out;
}

/** 組隊頁用的全部陣型。設定檔有的照設定檔的位置順序（自動排人同分時看順序），座標都換成平均分開的。 */
export function teamFormations(base: Formation[]): Formation[] {
  const out: Formation[] = [];
  for (const size of [11, 8]) {
    const known = ROWS[size];
    for (const [name, rows] of Object.entries(known)) {
      const at = spread(rows);
      const from = base.find((f) => f.size === size && f.name === name);
      const slots: Slot[] = from
        ? from.slots.map((s) => ({ ...s, ...(at.get(s.code) ?? {}) }))
        : [...at].map(([code, p]) => ({ code, role: roleOf(code), ...p }));
      out.push({ name, size, slots });
    }
    out.push(...base.filter((f) => f.size === size && !known[f.name])); // 設定檔以後新增的：照它自己的座標
  }
  return out;
}

/** 有沒有哪一排站了五個人、或分成很多排（名字要靠近圈圈一點才不會碰到下一個人）。 */
export function crowded(f: Formation, tall: boolean): boolean {
  const rows = new Map<number, number>();
  for (const s of f.slots) rows.set(Math.round(s.x), (rows.get(Math.round(s.x)) ?? 0) + 1);
  return tall ? rows.size > 5 : Math.max(...rows.values()) > 4;
}
