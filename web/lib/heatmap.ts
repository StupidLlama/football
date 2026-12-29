// v3.3 熱區圖：把「每 0.5 秒誰站在球場哪裡」疊起來，看一隊或一個人平常待在哪。純計算，不 import React。
// 資料就是即時球場圖用的那些位置，只在使用者的瀏覽器裡算，不上傳、不進資料庫。
import type { Size, XY } from "./pitch.ts";

export const STEP = 0.5;     // 每幾秒記一次位置
const BLUR = 3.5;            // 一個位置往外暈開幾公尺（追蹤本來就有一兩公尺的誤差，太細反而是假的）

/** 某一刻一個人的位置。side = 哪一隊；sure = false 是被擋住、用推的。守門員、裁判、場邊的人在外面就先標好。 */
export type Spot = { t: number; no: number; side: "A" | "B"; at: XY; keeper: boolean; /** 在影片畫面左右的哪裡（跟著比賽的鏡頭用） */ u?: number };

// ---------- 進攻方向：下半場會換邊 ----------

export type Sides = { swap: number | null; aRight: boolean };   // aRight = 影片一開始 A 隊往右攻；swap = 第幾秒換邊
const HALF = 600;            // 換邊前後都至少要這麼多秒，才算真的換邊（短片段不猜）
const CLEAR = 1.5;           // 兩隊平均位置至少差幾公尺才看得出方向

/** 平均站得比較左邊的那隊，守左邊、往右攻。整場比賽找一個換邊的時間：換邊前後，兩隊的左右會對調。 */
export function findSides(spots: Spot[]): Sides | null {
  const mean = new Map<number, { A: XY; B: XY }>();     // 每一秒：A、B 的 [x 加總, 人數]
  for (const s of spots) {
    if (s.keeper) continue;
    const k = Math.floor(s.t), m = mean.get(k) ?? { A: [0, 0], B: [0, 0] };
    m[s.side][0] += s.at[0]; m[s.side][1]++;
    mean.set(k, m);
  }
  const secs = [...mean].filter(([, m]) => m.A[1] >= 3 && m.B[1] >= 3).map(([t, m]) => ({ t, d: m.B[0] / m.B[1] - m.A[0] / m.A[1] })).sort((a, b) => a.t - b.t);
  if (secs.length < 10) return null;
  const all = secs.reduce((n, s) => n + s.d, 0);
  let left = 0, best = Math.abs(all), at: number | null = null, before = all;
  for (let i = 1; i < secs.length; i++) {
    left += secs[i - 1].d;
    const right = all - left, score = Math.abs(left - right);
    if (left * right >= 0 || secs[i].t - secs[0].t < HALF || secs[secs.length - 1].t - secs[i].t < HALF) continue;
    const n = secs.length;
    if (Math.abs(left / i) < CLEAR || Math.abs(right / (n - i)) < CLEAR || score <= best) continue;
    best = score; at = secs[i].t; before = left;
  }
  if (at === null && Math.abs(all / secs.length) < CLEAR) return null;      // 兩隊混在一起，看不出來
  return { swap: at, aRight: before > 0 };
}

// ---------- 疊成一張圖 ----------

export type Heat = {
  cols: number; rows: number;       // 一格一公尺
  cells: Float32Array;              // 每一格 0–1（最常待的那一格 = 1），由近邊線往遠邊線、由左到右
  seconds: number;                  // 看得到的時間加起來（全隊就是每個人加起來）
  thirds: [number, number, number] | null;   // 後場、中場、前場各佔幾成；不知道進攻方向就 null
  lanes: [number, number, number] | null;    // 進攻時的左路、中路、右路各佔幾成
};

export type Pick = { side: "A" | "B"; keep: (s: Spot) => boolean; from: number; to: number };

/** 換邊之後的位置轉半圈：整場疊在一起時，同一隊才會一直往同一邊攻。 */
export const unswap = (s: Spot, sides: Sides | null, size: Size): XY =>
  sides?.swap != null && s.t >= sides.swap ? [size.length - s.at[0], size.width - s.at[1]] : s.at;

export function heatOf(spots: Spot[], size: Size, sides: Sides | null, pick: Pick): Heat | null {
  const cols = Math.max(1, Math.round(size.length)), rows = Math.max(1, Math.round(size.width));
  const right = sides ? (pick.side === "A") === sides.aRight : null;      // 換邊的已經轉回來了，所以整段都是同一個方向
  const raw = new Float32Array(cols * rows), thirds: [number, number, number] = [0, 0, 0], lanes: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (const s of spots) {
    if (s.t < pick.from || s.t > pick.to || !pick.keep(s)) continue;
    const [x, y] = unswap(s, sides, size);
    if (x < -1 || x > size.length + 1 || y < -1 || y > size.width + 1) continue;
    const u = Math.min(0.9999, Math.max(0, x / size.length)), v = Math.min(0.9999, Math.max(0, y / size.width));
    raw[Math.floor(v * rows) * cols + Math.floor(u * cols)]++;
    n++;
    if (right !== null) {
      thirds[Math.floor((right ? u : 0.9999 - u) * 3)]++;
      lanes[Math.floor((right ? 0.9999 - v : v) * 3)]++;     // 往右攻時，遠邊線（上面）是左路
    }
  }
  if (n === 0) return null;
  const cells = blur(blur(raw, cols, rows, true), cols, rows, false), top = cells.reduce((a, b) => Math.max(a, b), 0);
  for (let i = 0; i < cells.length; i++) cells[i] /= top;
  const share = (a: [number, number, number]) => (right === null ? null : a.map((k) => k / n) as [number, number, number]);
  return { cols, rows, cells, seconds: n * STEP, thirds: share(thirds), lanes: share(lanes) };
}

/** 往外暈開（高斯）。靠邊線的格子只除以場內的份量，邊路才不會看起來比較淡。 */
function blur(a: Float32Array, cols: number, rows: number, across: boolean): Float32Array {
  const r = Math.ceil(BLUR * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * BLUR ** 2)));
  const out = new Float32Array(a.length), N = across ? cols : rows, M = across ? rows : cols, at = (i: number, j: number) => (across ? j * cols + i : i * cols + j);
  const sum = Array.from({ length: N }, (_, i) => { let w = 0; for (let d = -r; d <= r; d++) if (i + d >= 0 && i + d < N) w += k[d + r]; return w; });
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    let v = 0;
    for (let d = Math.max(-r, -i); d <= r && i + d < N; d++) v += a[at(i + d, j)] * k[d + r];
    out[at(i, j)] = v / sum[i];
  }
  return out;
}

/** 顏色：同一個色相，越常待越亮、越不透明；很少去的地方透明，看得到草地。k = 0–1。 */
export function heatColor(k: number, [r, g, b]: [number, number, number]): [number, number, number, number] {
  const v = Math.max(0, Math.min(1, k)), white = Math.max(0, (v - 0.6) / 0.4) * 0.75, mix = (c: number) => Math.round(c + (255 - c) * white);
  return [mix(r), mix(g), mix(b), Math.round(255 * Math.min(0.95, Math.max(0, v - 0.04) * 1.45))];
}
