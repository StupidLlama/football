// v2.11.1 未登入首頁的「轉播」動畫：8 號傳 10 號、7 號前插接直塞射中橫桿、10 號補射進球。
// 純計算（每個時間點球和球員在哪），不 import React，node --test 可以直接測。
// 座標：公尺，球場 105 × 68，進攻朝右；y 從遠邊線往近邊線。畫面跟影片分析共用同一個球場圖（components/live-pitch.tsx）。

export type Pt = [number, number];
export type Pt3 = [number, number, number];

export const TOTAL = 9;      // 一輪幾秒
export const GOAL_AT = 4.7;  // 第幾秒進球
export const STILL_AT = 6;   // 減少動態效果時停在這一格（進球後、比分 1 – 0）
export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export const OURS: Record<string, Pt> = { 8: [60, 40], 10: [73, 24], 7: [66, 56] };
export const THEM: Record<string, Pt> = { gk: [103, 34], d1: [86, 27], d2: [87, 41], d3: [80, 52] };
/** 沒有碰到球的人：跟著球的方向慢慢移動，球場才站滿 11 對 11。 */
const REST_OURS: Record<string, Pt> = { 1: [7, 34], 2: [40, 59], 5: [31, 42], 4: [31, 25], 3: [40, 9], 6: [47, 33], 11: [76, 10], 9: [90, 20] };
const REST_THEM: Record<string, Pt> = { d4: [88, 13], m1: [70, 33], m2: [66, 47], m3: [67, 18], m4: [58, 60], f1: [45, 24], f2: [44, 42] };
/** 每個人的號碼和隊伍（畫圓圈用）。 */
export const SQUAD = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => ({ id: String(n), no: n, ours: true, keeper: n === 1 })),
  ...["gk", "d1", "d2", "d3", "d4", "m1", "m2", "m3", "m4", "f1", "f2"].map((id, i) => ({ id, no: 101 + i, ours: false, keeper: id === "gk" })),
];
export const BAR: Pt3 = [105, 34.5, 2.44];
const REB: Pt = [91.8, 35.3], NET: Pt3 = [106.5, 32.5, 1];
export const MEET: Pt = [87.5, 45.2], SPOT10: Pt = [91.5, 35.5];
export const BALL_START: Pt = [61.5, 40];

/** 球的每一段：開始秒數、長度、從、到、弧高（公尺）、起點高度、終點高度、誰踢。 */
export type Seg = { at: number; dur: number; from: Pt; to: Pt; lift: number; h0: number; h1: number; kick: string | null };
export const SEGS: Seg[] = [
  { at: 0.6, dur: 0.9, from: BALL_START, to: [72, 25.5], lift: 0.4, h0: 0, h1: 0, kick: "8" },
  { at: 1.5, dur: 0.35, from: [72, 25.5], to: [73.2, 26.6], lift: 0, h0: 0, h1: 0, kick: null }, // 10 號停球、帶一步
  { at: 1.9, dur: 1.1, from: [73.2, 26.6], to: MEET, lift: 1.2, h0: 0, h1: 0, kick: "10" },
  { at: 3.1, dur: 0.45, from: MEET, to: [BAR[0], BAR[1]], lift: 1.0, h0: 0, h1: BAR[2], kick: "7" },
  { at: 3.55, dur: 0.75, from: [BAR[0], BAR[1]], to: REB, lift: 2.2, h0: BAR[2], h1: 0, kick: null }, // 中橫桿彈回來
  { at: 4.35, dur: 0.35, from: REB, to: [NET[0], NET[1]], lift: 0.3, h0: 0, h1: NET[2], kick: "10" },
];

/** 第 t 秒（0～TOTAL）球在哪：[x, y, 離地高度]。 */
export function ballAt(t: number): Pt3 {
  if (t < SEGS[0].at) return [BALL_START[0], BALL_START[1], 0];
  for (let i = SEGS.length - 1; i >= 0; i--) {
    const g = SEGS[i];
    if (t >= g.at) {
      const f = Math.min(1, (t - g.at) / g.dur);
      const [x, y] = lerp(g.from, g.to, f);
      return [x, y, g.h0 + (g.h1 - g.h0) * f + 4 * g.lift * f * (1 - f)];
    }
  }
  return [BALL_START[0], BALL_START[1], 0];
}

const move = (from: Pt, to: Pt, t: number, t0: number, t1: number) => lerp(from, to, ease(clamp01((t - t0) / (t1 - t0))));

/** 第 t 秒每個球員在哪（世界座標）。 */
export function playersAt(t: number): Record<string, Pt> {
  const p: Record<string, Pt> = { ...OURS, ...THEM };
  p[8] = move(OURS[8], [67, 41], t, 1.0, 3.0);                               // 傳完往前跟
  p[7] = move(OURS[7], [MEET[0] - 0.5, MEET[1] + 0.3], t, 1.0, 3.0);         // 跟直塞球同時到
  p[10] = t < 2.1 ? move(OURS[10], [73, 25.4], t, 1.2, 1.9) : move([73, 25.4], SPOT10, t, 2.1, 4.3); // 停球、傳完就插上
  p.d3 = move(THEM.d3, [84, 50], t, 1.2, 3.0);
  p.d2 = move(THEM.d2, [90, 42.3], t, 1.6, 3.1);                           // 追 7 號，慢半步
  p.d1 = move(THEM.d1, [89.5, 29.5], t, 2.4, 4.3);                           // 回防，追不上 10 號
  p.gk = t < 3.6 ? move(THEM.gk, [103, 38.5], t, 2.6, 3.1) : move([103, 38.5], [102.5, 35], t, 3.7, 4.3);
  const push = 7 * ease(clamp01((t - 0.6) / 4)) * (1 - ease(clamp01((t - 7.5) / 1.5)));   // 全隊跟著往前，最後慢慢走回去
  for (const [k, at] of Object.entries(REST_OURS)) p[k] = [at[0] + push * (k === "1" ? 0.5 : k === "9" ? 0.7 : 1), at[1]];
  for (const [k, at] of Object.entries(REST_THEM)) p[k] = [at[0] + push * 0.8, at[1] + (34 - at[1]) * 0.012 * push];
  // 沒在跑的人也會小小晃動
  Object.keys(p).forEach((k, i) => { p[k] = [p[k][0] + Math.sin(t * 1.3 + i * 1.7) * 0.35, p[k][1] + Math.cos(t * 1.1 + i * 2.3) * 0.3]; });
  return p;
}

/** 第 t 秒為止的傳球（從誰腳下到哪裡）。踢出去就開始畫。 */
export function passesAt(t: number): { key: string; from: Pt; to: Pt; air: boolean }[] {
  if (t > 8) return [];
  return SEGS.filter((g) => g.kick && t >= g.at).map((g) => {
    const f = Math.min(1, (t - g.at) / g.dur);
    return { key: `${g.kick}-${g.at}`, from: g.from, to: lerp(g.from, g.to, f), air: g.lift >= 1 };
  });
}
/** 球最近 1.5 秒走過的路。 */
export function trailAt(t: number): Pt[] {
  const out: Pt[] = [];
  for (let k = Math.max(0, t - 1.5); k <= t; k += 0.1) { const [x, y] = ballAt(k); out.push([x, y]); }
  return out;
}

/** 左上角的比賽時鐘：從 67:00 開始，畫面 1 秒 = 比賽 3 秒。 */
export function clockAt(t: number): string {
  const sec = 67 * 60 + Math.floor(t * 3);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** GOAL 橫幅往下藏多少像素（0 = 完全出現）；進球前回傳 null（不顯示）。 */
export function bannerAt(t: number): number | null {
  const bt = t - (GOAL_AT + 0.1);
  if (bt < 0) return null;
  if (bt < 0.35) return 70 * (1 - ease(bt / 0.35));
  if (t > 7.4) return 70 * Math.min(1, (t - 7.4) / 0.4);
  return 0;
}
