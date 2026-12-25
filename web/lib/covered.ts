// v3.3 被前面的人擋住的那幾秒（Evan 2026-12-26 的點子）。純計算，不 import React。
//
// 遠的人被近的人擋住時，他的框會變矮、滑到近的人身上，甚至整個不見；照著畫，他就會「飄過去又飄回來」。
// 所以被擋住的那幾格不相信，改成標「看不到」。影片是踢完才分析的，已經知道他後來從哪裡出現，
// 所以不是停在原地，而是從最後看到的地方走直線到再出現的地方（118577 跟標準答案比：直線比停在原地準一倍以上）。
// 只有真的有人站在前面才這樣畫：前面沒有人卻看不到，三次有兩次是編號接錯，不是被擋住。
import { footAt, lowerBound, type Path } from "./livemap.ts";

const WIDE = 0.42;        // 人的框大約是身高的幾倍寬
const COVERED = 0.2;      // 被擋住這麼多就不相信他的框
const AROUND = 0.16;      // 前後幾秒也不相信（剛要重疊時框就開始歪了）
const LONGEST = 8;        // 擋住超過幾秒：直線就不準了，寧可用歪掉的框
const FAST = 5;           // 一秒最多跑幾個身高（約 9 公尺）
const BEHIND = 0.5;       // 這段路至少有多少比例前面有人，才算被擋住
const EDGE = 0.25;        // 差這麼多秒以內算看得到（跟 footAt 一樣）

type At = { u: number; v: number; h: number };
export type Spot = At & { unseen: boolean };
type Gap = { from: number; to: number; a: At; b: At };
/** 一條路線：clean = 只留看得清楚的那幾格；gaps = 被擋住的那幾段。 */
export type Steady = { clean: Path; gaps: Gap[] };

/** a 被站在前面（腳比較低）的 b 擋住多少：0 = 沒有，1 = 全部。 */
function overlap(a: At, b: At, aspect: number): number {
  if (b.v <= a.v) return 0;
  const wa = WIDE * a.h, wb = WIDE * b.h, ax = a.u * aspect, bx = b.u * aspect;
  const w = Math.min(ax + wa / 2, bx + wb / 2) - Math.max(ax - wa / 2, bx - wb / 2), h = Math.min(a.v, b.v) - Math.max(a.v - a.h, b.v - b.h);
  return w > 0 && h > 0 ? (w * h) / (wa * a.h) : 0;
}

const glide = (g: Gap, t: number): At => {
  const w = (t - g.from) / (g.to - g.from), mix = (x: number, y: number) => x + (y - x) * w;
  return { u: mix(g.a.u, g.b.u), v: mix(g.a.v, g.b.v), h: mix(g.a.h, g.b.h) };
};

/** 看完整支影片，把每個人被擋住的那幾段找出來。 */
export function steady(paths: Path[], aspect: number): Map<Path, Steady> {
  // 1. 每一格：誰站在誰前面
  const now = new Map<number, [Path, number][]>(), cover = new Map(paths.map((p) => [p, new Float32Array(p.t.length)]));
  const key = (t: number) => Math.round(t * 100), at = (p: Path, i: number): At => ({ u: p.u[i], v: p.v[i], h: p.h[i] });
  for (const p of paths) if (!p.ball) p.t.forEach((t, i) => { const g = now.get(key(t)); if (g) g.push([p, i]); else now.set(key(t), [[p, i]]); });
  for (const g of now.values()) for (const [p, i] of g) {
    const mine = at(p, i), c = cover.get(p)!;
    for (const [q, j] of g) if (q !== p) c[i] = Math.max(c[i], overlap(mine, at(q, j), aspect));
  }
  const times = [...now.keys()].sort((a, b) => a - b);

  // 2. 每個人：看不清楚（或沒看到）的一段一段，換成直線
  const out = new Map<Path, Steady>();
  for (const p of paths) {
    const gaps: Gap[] = [];
    if (p.ball || p.t.length < 2) { out.set(p, { clean: p, gaps }); continue; }
    const bad = new Uint8Array(p.t.length);
    cover.get(p)!.forEach((c, i) => { if (c > COVERED) for (let j = lowerBound(p.t, p.t[i] - AROUND); j < p.t.length && p.t[j] <= p.t[i] + AROUND; j++) bad[j] = 1; });
    const drop = new Uint8Array(p.t.length), good = p.t.map((_, i) => i).filter((i) => !bad[i]);
    for (let k = 1; k < good.length; k++) {
      const i = good[k - 1], j = good[k], long = p.t[j] - p.t[i];
      if ((long <= 2 * EDGE && j === i + 1) || long > LONGEST || Math.hypot((p.u[j] - p.u[i]) * aspect, p.v[j] - p.v[i]) > FAST * ((p.h[i] + p.h[j]) / 2) * long) continue;
      const g: Gap = { from: p.t[i], to: p.t[j], a: at(p, i), b: at(p, j) };
      let n = 0, hid = 0;
      for (let s = lowerBound(times, key(g.from) + 1); s < times.length && times[s] < key(g.to); s++) {
        const me = glide(g, times[s] / 100);
        n++;
        if (now.get(times[s])!.some(([q, m]) => q !== p && overlap(me, at(q, m), aspect) > COVERED)) hid++;
      }
      if (!n || hid < n * BEHIND) continue;
      gaps.push(g);
      drop.fill(1, i + 1, j);
    }
    const pick = <T,>(a: T[]) => a.filter((_, i) => !drop[i]);
    const clean: Path = gaps.length ? { ...p, t: pick(p.t), u: pick(p.u), v: pick(p.v), h: pick(p.h), shirt: pick(p.shirt) } : p;
    for (const g of gaps) { g.a = footAt(clean, g.from)!; g.b = footAt(clean, g.to)!; }      // 接頭跟平均過的位置一樣，才不會跳一下
    out.set(p, { clean, gaps });
  }
  return out;
}

/** 第 t 秒在畫面哪裡；被擋住的時候 unseen = true（位置是推的）。 */
export function spotAt({ clean, gaps }: Steady, t: number): Spot | null {
  const g = gaps.find((x) => t > x.from && t < x.to);
  if (g) return { ...glide(g, t), unseen: true };
  const f = footAt(clean, t);
  return f && { ...f, unseen: false };
}
