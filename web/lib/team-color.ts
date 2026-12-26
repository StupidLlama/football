// v3.3 球場圖用兩隊真正的球衣顏色（Evan 2026-12-27）。球衣顏色從小圖算（lib/shirt.ts），這裡只決定怎麼畫才看得清楚。
// 看不到小圖（過期、不是球隊管理員），或兩隊的球衣太像分不出來 → 兩隊都用原本的藍、橘，不要一隊真的、一隊假的。
// 純計算，node --test 可以直接測。
import type { Team } from "./livemap.ts";

export type Shirts = { A?: string | null; B?: string | null };
/** fill = 圓圈裡面；ink = 圓圈裡的字；line = 畫在草地、深色底上的線和字（深色球衣會調亮）；edge = 圓圈的邊。 */
export type Paint = { fill: string; ink: string; line: string; edge: string };
/** unsure = 不確定是誰的灰圈：故意很暗，才不會跟灰色、米色球衣的隊搞混（118577 就有一隊是米灰色）。 */
export type Paints = Record<Team | "unsure", Paint>;

const DARK = "#0B1220", LIGHT = "#FFFFFF", GRASS = "#0F2A1E";
const BLUE = "#60A5FA", ORANGE = "#F59E0B", OTHER = "#8A97AD";
const UNSURE: Paint = { fill: "#2F3A4B", ink: "#A9B4C4", line: OTHER, edge: "#2F3A4B" };
/** 主審平常是白的；有一隊穿得差不多就換下一個。 */
const REFEREE = ["#E9EDF3", "#FACC15", "#F472B6"];
const TOO_CLOSE = 25;       // 兩個顏色差不到這麼多（Lab）→ 小圓圈看起來一樣
const SEEN = 4.5;             // 線跟草地、深色底的對比至少這麼多

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const light = (hex: string) => { const [r, g, b] = rgb(hex).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/** 兩個顏色的對比（WCAG，1～21）。 */
export function contrast(a: string, b: string): number {
  const x = light(a) + 0.05, y = light(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

function lab(hex: string): number[] {
  const [r, g, b] = rgb(hex).map(linear), f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** 兩個顏色看起來差多少（Lab 距離）。 */
export const apart = (a: string, b: string) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** 往白色調亮，直到在草地和深色底上都看得到。 */
function bright(hex: string): string {
  for (let k = 0; k < 1; k += 0.05) {
    const c = `#${rgb(hex).map((v) => Math.round(v + (255 - v) * k).toString(16).padStart(2, "0")).join("")}`;
    if (contrast(c, GRASS) >= SEEN && contrast(c, DARK) >= SEEN) return c;
  }
  return LIGHT;
}

export function paint(fill: string): Paint {
  const line = bright(fill);
  return { fill, line, ink: contrast(fill, DARK) >= contrast(fill, LIGHT) ? DARK : LIGHT, edge: line === fill ? DARK : line };
}

const isHex = (c: string | null | undefined): c is string => /^#[0-9a-f]{6}$/i.test(c ?? "");

/** 兩隊的球衣 → 球場圖上每一種人怎麼畫。 */
export function teamPaints(shirts: Shirts, our: string | null): Paints {
  const real = isHex(shirts.A) && isHex(shirts.B) && apart(shirts.A, shirts.B) >= TOO_CLOSE;
  const usA = our !== "B";      // 沒選哪隊是我們：A 藍、B 橘（跟以前一樣）
  const a = paint(real ? shirts.A! : usA ? BLUE : ORANGE), b = paint(real ? shirts.B! : usA ? ORANGE : BLUE);
  const gap = (c: string) => Math.min(apart(c, a.fill), apart(c, b.fill));
  const referee = REFEREE.find((c) => gap(c) >= TOO_CLOSE) ?? REFEREE[0];
  return { A: a, B: b, ours: usA ? a : b, theirs: usA ? b : a, referee: paint(referee), other: paint(OTHER), unsure: UNSURE };
}
