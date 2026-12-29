// v3.4 一群人擠在一起搶球（Evan 2026-12-29）。純計算，不 import React。
// 球（看不到時：最後看到或再出現的地方）旁邊至少 3 個人、兩隊都有 = 搶球。
import type { BallPlay } from "./ball.ts";
import type { Dot } from "./livemap.ts";
import type { Size, XY } from "./pitch.ts";

const REACH = 4, LINK = 2.5, FAR = 6;      // 公尺：離球多近算在搶；跟已經在搶的人多近也算；最遠到哪裡
const LOST = 6;                            // 看不到球最多幾秒，還相信它在前後看到的地方
const GAP = 4.5;                           // 圈裡的人在圖上至少隔幾公尺，才看得到每個圓圈寫什麼

const apart = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const playing = (d: Dot) => d.team !== "referee" && d.team !== "other" && !d.assistant;

/** 第 t 秒球可能在哪裡：看得到就是那裡；看不到就是最後看到的、再出現的地方。飛在空中時沒有人在搶。 */
export function ballSpots(play: BallPlay, t: number): XY[] {
  const flat = (p: [number, number, number]): XY[] => (p[2] > 2.3 ? [] : [[p[0], p[1]]]);
  const on = play.flights.find((f) => f.from <= t && t <= f.to);
  if (on) return flat(on.pos(t));
  const next = play.flights.find((f) => f.from > t), last = play.flights.findLast((f) => f.to < t);
  return [...(last && t - last.to <= LOST ? flat(last.pos(last.to)) : []), ...(next && next.from - t <= LOST ? flat(next.pos(next.from)) : [])];
}

/** 這一刻在搶球的編號；沒有就是空的。 */
export function scrumNow(dots: Dot[], balls: XY[], size: Size): number[] {
  if (balls.some((b) => b[0] < 0 || b[0] > size.length || b[1] < 0 || b[1] > size.width)) return [];      // 出界了，沒有人在搶
  const men = dots.filter(playing);
  let best: Dot[] = [];
  for (const b of balls) {
    const group = men.filter((d) => apart(d.at, b) <= REACH);
    for (const g of group) for (const d of men) if (!group.includes(d) && apart(d.at, b) <= FAR && apart(d.at, g.at) <= LINK) group.push(d);
    if (group.length >= 3 && new Set(group.map((d) => d.team)).size > 1 && group.length > best.length) best = group;
  }
  return best.map((d) => d.no);
}

/** 前後幾個時間點裡，至少四成都在搶的人才算（不會一閃一閃）。sure 0–1：剛開始、快結束時比較小，圓圈才會慢慢推開。 */
export function steadyScrum(looks: number[][]): { nos: number[]; sure: number } {
  const count = new Map<number, number>();
  for (const l of looks) for (const no of l) count.set(no, (count.get(no) ?? 0) + 1);
  const nos = [...count].filter(([, n]) => n >= looks.length * 0.4).map(([no]) => no);
  return nos.length >= 3 ? { nos, sure: Math.min(1, 0.3 + nos.reduce((n, no) => n + count.get(no)!, 0) / nos.length / looks.length) } : { nos: [], sure: 0 };
}

/** 靠太近的兩個互相推開，直到都隔 gap 公尺。直接改 men 的位置。 */
function push(men: Dot[], gap: number): void {
  for (let again = 0; again < 40; again++) men.forEach((a, i) => men.slice(i + 1).forEach((b) => {
    const d = apart(a.at, b.at), half = (gap - d) / 2;
    if (half <= 0) return;
    const x = d > 0.01 ? (b.at[0] - a.at[0]) / d : 1, y = d > 0.01 ? (b.at[1] - a.at[1]) / d : 0;
    a.at = [a.at[0] - x * half, a.at[1] - y * half];
    b.at = [b.at[0] + x * half, b.at[1] + y * half];
  }));
}

const STACKED = 4.4, FAN = 5.5;      // 圓圈直徑 4.4 公尺：碰到就算疊在一起（搶球圈剛出現時只推開到 3 點多公尺）；攤開到隔 FAN 公尺
/** 跟這個人疊在一起的編號（包括他自己；一個疊一個都算）。 */
export function stackOf(dots: Dot[], no: number): number[] {
  const group = dots.filter((d) => d.no === no);
  for (const g of group) for (const d of dots) if (!group.includes(d) && apart(d.at, g.at) < STACKED) group.push(d);
  return group.map((d) => d.no);
}

/** 點了疊在一起的人：攤開，每一個都點得到（Evan 2026-12-29）。pulled = 他真正的位置。 */
export function fanOut(dots: Dot[], nos: number[]): { dots: Dot[]; pulled: Map<number, XY> } {
  const men = dots.filter((d) => nos.includes(d.no)).map((d) => ({ ...d }));
  if (men.length < 2) return { dots, pulled: new Map() };
  push(men, FAN);
  return { dots: dots.map((d) => men.find((m) => m.no === d.no) ?? d), pulled: new Map(dots.filter((d) => nos.includes(d.no)).map((d) => [d.no, d.at])) };
}

/** 圈裡的人在圖上稍微推開，每個人都看得到；外面的人不動。ring = 剛好包住他們的圈。 */
export function spread(dots: Dot[], nos: number[], sure = 1): { dots: Dot[]; ring: { at: XY; r: number } | null } {
  const men = dots.filter((d) => nos.includes(d.no)).map((d) => ({ ...d }));
  if (men.length < 3) return { dots, ring: null };
  push(men, GAP * sure);
  const mid = (k: 0 | 1) => (Math.min(...men.map((d) => d.at[k])) + Math.max(...men.map((d) => d.at[k]))) / 2, at: XY = [mid(0), mid(1)];
  return { dots: dots.map((d) => men.find((m) => m.no === d.no) ?? d), ring: { at, r: Math.max(...men.map((d) => apart(d.at, at))) + 3.4 } };
}

const PACKED = 3.5;       // 旁邊幾公尺內還有兩個人以上，圓圈疊在一起，裡面的字也看不清楚
/** 擠在一起的人：球場圖上不寫位置（Evan 2026-12-29）。 */
export const packed = (dots: Dot[]): Set<number> => new Set(dots.filter((d) => dots.filter((o) => o !== d && Math.hypot(o.at[0] - d.at[0], o.at[1] - d.at[1]) < PACKED).length >= 2).map((d) => d.no));
