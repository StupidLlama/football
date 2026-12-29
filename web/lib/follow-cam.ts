// v3.4 全景影片放進 16:9 的框（Evan 2026-12-29：全景太扁）：畫面只看得到一段，自己跟著比賽左右移。純計算。
// 用的是整場已經算好的位置，所以知道球接下來往哪裡去，鏡頭可以先慢慢移過去，不會追著球跑。
import type { BallPlay } from "./ball.ts";
import { STEP, type Spot } from "./heatmap.ts";

export const WIDE = 16 / 9;
const AROUND = 2;         // 前後各幾秒平均起來 = 移動有多平順
const BALL = 0.65;        // 看得到球時，球佔多少（剩下的看人群在哪）

/** 每 STEP 秒看哪裡（畫面左右的 0–1）。沒有人也沒有球的時候留在原地。 */
export function camPath(spots: Spot[], play: BallPlay | null): number[] {
  const people: number[][] = [], balls: number[][] = [];
  for (const s of spots) if (s.u !== undefined && !s.keeper) (people[Math.round(s.t / STEP)] ??= []).push(s.u);
  for (const f of play?.flights ?? []) for (const s of f.spots) (balls[Math.round(s.t / STEP)] ??= []).push(s.u);
  const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length;
  let last = 0.5;
  const raw = Array.from({ length: Math.max(people.length, balls.length) }, (_, k) => {
    const crowd = people[k]?.length ? people[k].sort((a, b) => a - b)[people[k].length >> 1] : last;
    return (last = balls[k] ? mean(balls[k]) * BALL + crowd * (1 - BALL) : crowd);
  });
  const reach = Math.round(AROUND / STEP);
  return raw.map((_, k) => {
    let sum = 0, all = 0;
    for (let d = -reach; d <= reach; d++) { const v = raw[k + d], w = reach + 1 - Math.abs(d); if (v !== undefined) { sum += v * w; all += w; } }
    return sum / all;
  });
}

/** 框的左邊在畫面哪裡（0 = 最左邊、1 = 最右邊）。wide = 影片是框的幾倍寬。 */
export const panOf = (center: number, wide: number): number => (wide <= 1 ? 0 : Math.min(1, Math.max(0, (center * wide - 0.5) / (wide - 1))));

export function camAt(path: number[], t: number): number {
  const k = Math.max(0, t / STEP), a = path[Math.min(path.length - 1, Math.floor(k))] ?? 0.5, b = path[Math.floor(k) + 1] ?? a;
  return a + (b - a) * (k - Math.floor(k));
}
