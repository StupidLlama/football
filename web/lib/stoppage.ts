// v3.4 比賽暫停的時間（Evan 2026-12-29）：受傷、慶祝、球出界這些時候不算進分析，播放時跳過。純計算。
// 兩種看法：① 場上的人幾乎都停下來、而且停很久（受傷、慶祝、換人）；② 看到球在場外，一直到球回到場內、或有人在邊線拿著球準備好。
// 寧可漏掉也不要把正在踢的時間當成暫停：慢慢傳球、短短的界外球不會被 ① 算進去。
import type { BallPlay } from "./ball.ts";
import type { Spot } from "./heatmap.ts";
import type { Size } from "./pitch.ts";

export type Stop = { from: number; to: number; why: "still" | "out" };      // still = 大家都停下來，out = 球出界
/** 球場圖上寫的字。 */
export const STOP_TEXT = { still: "比賽暫停", out: "比賽暫停 · 球出界" } as const;

const STEP = 0.5;         // spots 每幾秒一點（= heatmap 的 STEP）
const SLOW = 1.1, BACK = 1.5;     // 全部的人平均一秒走不到幾公尺 = 停下來；中間沒有超過 BACK 就還是同一次暫停
const LONG = 12;          // 停下來至少幾秒才算（慢慢組織進攻、門將拿球最多 5～8 秒）
const AROUND = 2.5;       // 前後各幾秒平均起來看
const CROWD = 8;          // 看得到的人比這少就不判斷
const FAST = 10;          // 一秒跑超過幾公尺 = 編號跳到別人身上，不算
const PASS = 8;           // 球滾了幾公尺 = 有人在傳球，前後 3 秒不算停
const OUT = 1.5, OUT_FOR = 0.4;   // 球在線外幾公尺、多久才算出界（場地校正會差一點）
const WAIT = 40;          // 出界之後最多等幾秒；更久沒看到球就不猜
const FLYING = 30;        // 看起來一秒滾超過幾公尺 = 其實是高空球，地面位置是錯的，不算出界
const BETWEEN = 10;       // 兩次暫停中間只隔幾秒（例如受傷時有人把球踢出去）= 同一次
const SHORT = 4;          // 比這短的不用跳

export function findStops(spots: Spot[], play: BallPlay | null, size: Size): Stop[] {
  const at = new Map<string, Spot["at"]>(), sum: number[] = [], people: number[] = [];
  for (const s of spots) at.set(`${s.no}|${Math.round(s.t / STEP)}`, s.at);
  for (const s of spots) {
    const k = Math.round(s.t / STEP), was = at.get(`${s.no}|${k - 2}`);
    const speed = was ? Math.hypot(s.at[0] - was[0], s.at[1] - was[1]) / (2 * STEP) : FAST;
    if (speed < FAST) { sum[k - 1] = (sum[k - 1] ?? 0) + speed; people[k - 1] = (people[k - 1] ?? 0) + 1; }
  }
  const flights = play?.flights ?? [], stops: Stop[] = [], wide = Math.round(AROUND / STEP);
  const passed = flights.filter((f) => { const a = f.pos(f.from), b = f.pos(f.to); return Math.hypot(b[0] - a[0], b[1] - a[1]) > PASS; });
  const pace = Array.from(sum, (_, k) => {
    let total = 0, n = 0;
    for (let i = Math.max(0, k - wide); i <= k + wide; i++) if ((people[i] ?? 0) >= CROWD) { total += sum[i] / people[i]; n++; }
    return n > wide && !passed.some((f) => f.from - 3 < k * STEP && k * STEP < f.to + 3) ? total / n : Infinity;
  });
  // ① 大家都停下來
  let first = -1, last = -1;
  const close = () => { if (first >= 0 && (last - first) * STEP >= LONG) stops.push({ from: first * STEP, to: last * STEP, why: "still" }); first = -1; };
  pace.forEach((v, k) => { if (v < SLOW) { if (first < 0) first = k; last = k; } else if (v > BACK) close(); });
  close();
  // ② 球在場外
  const off = (p: readonly number[]) => Math.max(-p[0], p[0] - size.length, -p[1], p[1] - size.width);
  const seen = flights.flatMap((f) => f.spots.map((s) => { const at = f.pos(s.t); return { t: s.t, at, off: off(at) }; }));
  const jump = (i: number) => seen.slice(Math.max(0, i - 4), i + 5).some((b, k, l) => { const a = l[k - 1]; return a && b.t - a.t < 0.5 && Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) > FLYING * (b.t - a.t); });
  for (let i = 0; i < seen.length; i++) {
    if (seen[i].off < OUT) continue;
    let j = i;
    while (j + 1 < seen.length && seen[j + 1].off >= OUT) j++;
    const back = seen[j + 1]?.t ?? Infinity, ready = play!.holds.find((h) => h.out && h.to > seen[i].t)?.from ?? Infinity;
    const to = Math.min(back, Math.max(ready, seen[i].t));
    if (!jump(i) && seen[j].t - seen[i].t >= OUT_FOR && to - seen[j].t <= WAIT) stops.push({ from: seen[i].t, to, why: "out" });
    i = j;
  }
  // 疊在一起的合成一次；太短的不用跳
  const all: Stop[] = [];
  for (const s of stops.sort((a, b) => a.from - b.from)) { const p = all.at(-1); if (p && s.from <= p.to + BETWEEN) p.to = Math.max(p.to, s.to); else all.push({ ...s }); }
  return all.filter((s) => s.to - s.from >= SHORT);
}

export const stopAt = (stops: Stop[], t: number): Stop | null => stops.find((s) => s.from <= t && t < s.to) ?? null;
