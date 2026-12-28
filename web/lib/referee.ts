// v3.2 找出主審（Evan 2026-12-25 的點子）：邊線上的人扣掉以後，場內穿得跟兩隊都不一樣的那一個就是主審。
// 主審只有一個人，但追蹤編號會換人（編號 20 前 20 秒是球員、後來跳到主審身上），所以不是問「哪個編號是主審」，
// 而是「每一秒主審在哪個編號上」：每秒挑一個人，前後要接得起來（人一秒跑不了 20 公尺）。純計算，不 import React。
import { footAt, lowerBound, sideRoles, splitNumber, type Path } from "./livemap.ts";
import { toPitch, type Camera, type XY } from "./pitch.ts";
import { notPlayer, type VideoTrack } from "./video.ts";

export type Lab = [number, number, number];
/** 主審在 no 號上，從 from 秒到 to 秒。 */
export type RefSpan = { no: number; from: number; to: number };

const USUAL = 0.9;     // 一個人有九成的時間落在這個範圍裡 = 他「平常的樣子」
const MOST = 0.7;      // 全隊的範圍：七成的人都夠用
const ODD = 1.2;       // 超過平常範圍的幾倍才算穿得不一樣
const TOP = 1.6;       // 再怎麼不像也只算到這裡：醫護的黑外套比主審還黑，不能因此搶走主審
const INSIDE = 1;      // 離邊線多少公尺以內不算場內
const SPEED = 9;       // 一秒最多跑幾公尺（主審衝刺約 7–8，留一點誤差）
const JUMP = 2;        // 換到別的編號的扣分（球員被影子遮到只會暗一下子，換過去不划算）；位置接不上扣四倍
const CLEAR = 0.2;     // 數「場內有幾個穿不一樣的人」時要更明顯一點：球員被影子遮到不算
const CROWD = 2.5;      // 場內平均有這麼多個穿不一樣的人（球員受傷、醫護進場）→「剩下一個」不成立，不猜
const SHORTEST = 10;   // 一段至少幾秒才算：寧可空著，也不要把跑進場的醫護當成主審
const KEEPER_X = 20, KEEPER_RUN = 35;   // 一直在球門前這麼遠以內、活動範圍又小 → 是守門員，不是主審
const SAME = 15;       // 中間斷掉不到幾秒、前後又是同一個編號 → 當成一直都是主審
const ENTRY = 3;       // 開頭離邊線幾公尺以內 → 從場邊跑進來的人（醫護、替補），不是主審

const quantile = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.floor(q * (a.length - 1))];
/** 加權分位數。 */
const heavy = (xs: { v: number; w: number }[], q: number) => {
  const s = [...xs].sort((a, b) => a.v - b.v), total = s.reduce((n, x) => n + x.w, 0);
  let sum = 0;
  for (const x of s) { sum += x.w; if (sum >= q * total) return x.v; }
  return s[s.length - 1].v;
};
const middle = (rows: Lab[]): Lab => [0, 1, 2].map((k) => quantile(rows.map((r) => r[k]), 0.5)) as Lab;
const hueGap = (a: Lab, b: Lab) => Math.hypot(a[1] - b[1], a[2] - b[2]);

/** 一隊上衣平常的樣子：中間的顏色，還有同隊的人會比它暗多少（dark）、色調差多少（hue）。
 * 範圍從這支影片自己量：陽光和影子差很多的場地，同一件球衣亮暗差得多，範圍就自動放寬。 */
export type Kit = { mid: Lab; dark: number; hue: number };

/** 一個編號每一秒的上衣顏色（前後一秒的中位數，不到 5 格不算）。整場比賽要算十幾萬次，算過的記著。 */
const known = new WeakMap<Path, { s: number; shirt: Lab }[]>();
export function shirtsBySecond(p: Path): { s: number; shirt: Lab }[] {
  const old = known.get(p);
  if (old) return old;
  const out: { s: number; shirt: Lab }[] = [];
  known.set(p, out);
  if (p.ball || p.t.length === 0) return out;
  for (let s = Math.ceil(p.t[0]); s <= p.t[p.t.length - 1]; s++) {
    const rows = p.shirt.slice(lowerBound(p.t, s - 1), lowerBound(p.t, s + 1)).filter((x): x is Lab => x !== null);
    if (rows.length >= 5) out.push({ s, shirt: middle(rows) });
  }
  return out;
}

/** 量兩隊平常的樣子。少一隊就 null。
 * 先量每個編號自己的範圍，再取全隊「大多數人」的（照看得到的時間加權）：主審混進某一隊的名單裡，也不會把那隊的範圍撐大。 */
export function teamKits(paths: Path[], tracks: VideoTrack[]): { A: Kit; B: Kit } | null {
  const byNo = new Map(tracks.map((t) => [t.track_no, t])), all = { A: new Map<number, Lab[]>(), B: new Map<number, Lab[]>() };
  for (const p of paths) for (const { s, shirt } of shirtsBySecond(p)) {
    const tr = byNo.get(splitNumber(p.no, s, tracks));
    if (!tr?.team_side || notPlayer(tr)) continue;
    const list = all[tr.team_side].get(tr.track_no);
    if (list) list.push(shirt); else all[tr.team_side].set(tr.track_no, [shirt]);
  }
  const kit = (nos: Map<number, Lab[]>): Kit | null => {
    const mids = [...nos.values()].map((rows) => ({ v: middle(rows), w: rows.length }));
    if (mids.reduce((n, m) => n + m.w, 0) < 10) return null;
    const mid = [0, 1, 2].map((k) => heavy(mids.map((m) => ({ v: m.v[k], w: m.w })), 0.5)) as Lab;
    const spread = (f: (x: Lab) => number) => heavy([...nos.values()].map((rows) => ({ v: quantile(rows.map(f), USUAL), w: rows.length })), MOST);
    return { mid, dark: Math.max(8, spread((x) => mid[0] - x[0])), hue: Math.max(6, spread((x) => hueGap(x, mid))) };
  };
  const A = kit(all.A), B = kit(all.B);
  return A && B ? { A, B } : null;
}

/** 這件上衣有多不像兩隊：跟色調比較近的那隊比，超出那隊平常範圍的幾倍。 */
export function oddness(s: Lab, kits: { A: Kit; B: Kit }): number {
  const k = hueGap(s, kits.A.mid) < hueGap(s, kits.B.mid) ? kits.A : kits.B;
  return Math.max((k.mid[0] - s[0]) / k.dark, hueGap(s, k.mid) / k.hue);
}

type Seen = { path: number; at: XY; score: number };

/** 每一秒主審在哪個編號上，接成一段一段。 */
export function findReferee(paths: Path[], cam: Camera, tracks: VideoTrack[], side: ReadonlyMap<number, unknown> = sideRoles(paths, cam, tracks)): RefSpan[] {
  const kits = teamKits(paths, tracks);
  if (!kits) return [];
  const { length: L, width: W } = cam.size;
  let end = 0;
  for (const p of paths) end = Math.max(end, Math.floor(p.t[p.t.length - 1] ?? 0));
  const secs: Seen[][] = Array.from({ length: end + 1 }, () => []);
  paths.forEach((p, i) => {
    let entered = false;
    const mine: { s: number; at: XY; score: number }[] = [];
    for (const { s, shirt } of shirtsBySecond(p)) {
      const f = footAt(p, s), at = f && toPitch(cam, f.u, f.v);
      if (!at || side.has(splitNumber(p.no, s, tracks))) continue;
      if (mine.length === 0 && (at[1] < ENTRY || at[1] > W - ENTRY)) entered = true;
      if (at[1] < INSIDE || at[1] > W - INSIDE || at[0] < 0 || at[0] > L) continue;
      mine.push({ s, at, score: Math.min(TOP, oddness(shirt, kits)) - ODD });
    }
    if (mine.length === 0) return;
    const xs = mine.map((m) => m.at[0]), mid = quantile(xs, 0.5);
    const keeper = (mid < KEEPER_X || mid > L - KEEPER_X) && quantile(xs, 0.95) - quantile(xs, 0.05) < KEEPER_RUN && mine.length >= 20;
    if (!keeper && !entered) for (const m of mine) secs[m.s].push({ path: i, at: m.at, score: m.score });
  });
  // 前後 5 秒平均，場內穿不一樣的人太多 → 這一秒不猜
  const odd = secs.map((x) => x.filter((c) => c.score > CLEAR).length);
  const crowded = odd.map((_, s) => { const w = odd.slice(Math.max(0, s - 5), s + 6); return w.reduce((a, b) => a + b, 0) / w.length >= CROWD; });

  // 動態規劃：每秒選一個人（或「找不到」= 0 分），總分最高；換人、接不上要扣分
  type Node = { seen: Seen | null; total: number; prev: number; last: { seen: Seen; s: number } | null };
  const steps: Node[][] = [];
  for (let s = 0; s <= end; s++) {
    const before = steps[s - 1] ?? [{ seen: null, total: 0, prev: 0, last: null }];
    steps.push([null, ...(crowded[s] ? [] : secs[s])].map((seen) => {
      let top: Node = { seen, total: -Infinity, prev: 0, last: null };
      before.forEach((b, prev) => {
        let cost = 0;
        if (seen && b.last && b.last.seen.path !== seen.path) {
          const [x, y] = b.last.seen.at, far = Math.hypot(seen.at[0] - x, seen.at[1] - y) > SPEED * Math.min(10, s - b.last.s) + 3;
          cost = far ? JUMP * 4 : JUMP;
        }
        const total = b.total + (seen ? seen.score : 0) - cost;
        if (total > top.total) top = { seen, total, prev, last: seen ? { seen, s } : b.last };
      });
      return top;
    }));
  }
  const pick: (Seen | null)[] = [];
  let k = steps[end].reduce((bi, n, i, a) => (n.total > a[bi].total ? i : bi), 0);
  for (let s = end; s >= 0; s--) { pick[s] = steps[s][k].seen; k = steps[s][k].prev; }

  // 不猜的那幾秒，如果前後就是同一個編號、衣服也還是不一樣，補回去
  const same = (s: number, i: number) => secs[s]?.find((c) => c.path === i && c.score >= 1 - ODD) ?? null;
  for (let s = 1; s <= end; s++) if (!pick[s] && pick[s - 1]) pick[s] = same(s, pick[s - 1]!.path);
  for (let s = end - 1; s >= 0; s--) if (!pick[s] && pick[s + 1]) pick[s] = same(s, pick[s + 1]!.path);

  const out: RefSpan[] = [];
  pick.forEach((x, s) => {
    if (!x) return;
    const no = splitNumber(paths[x.path].no, s, tracks), last = out[out.length - 1];
    if (last && last.no === no && s - last.to <= SAME) last.to = s; else out.push({ no, from: s, to: s });
  });
  return out.filter((o) => o.to - o.from >= SHORTEST);
}

/** 第 t 秒主審在哪個編號上（前後各放寬半秒）；不知道就 null。 */
export function refereeAt(spans: RefSpan[], t: number): number | null {
  return spans.find((s) => t >= s.from - 0.5 && t <= s.to + 0.5)?.no ?? null;
}

export type RefPlan = {
  whole: VideoTrack[];                                              // 整個編號都是主審，但還被當成球員
  cuts: { track: VideoTrack; at: number; refFirst: boolean }[];     // 一段是主審、一段是球員：從 at 秒切開
};

/** 主審的結果跟網站上的編號比：哪些要改成「不是場上球員」、哪些要切開。對應過球員的編號只建議切開。 */
export function refereePlan(spans: RefSpan[], paths: Path[], tracks: VideoTrack[]): RefPlan {
  const kits = teamKits(paths, tracks), plan: RefPlan = { whole: [], cuts: [] };
  if (!kits) return plan;
  for (const track of tracks) {
    const mine = spans.filter((s) => s.no === track.track_no);
    if (mine.length === 0) continue;
    const from = mine[0].from, to = mine[mine.length - 1].to, before: number[] = [], after: number[] = [];
    for (const p of paths) {
      if (p.ball) continue;
      for (const { s, shirt } of shirtsBySecond(p)) {
        if (splitNumber(p.no, s, tracks) !== track.track_no) continue;
        if (s < from) before.push(oddness(shirt, kits)); else if (s > to) after.push(oddness(shirt, kits));
      }
    }
    const player = (xs: number[]) => xs.length >= SHORTEST && quantile(xs, 0.5) < 1;   // 這一段穿的是隊服
    if (player(before) && !player(after)) plan.cuts.push({ track, at: from - 0.5, refFirst: false });
    else if (player(after) && !player(before)) plan.cuts.push({ track, at: to + 0.5, refFirst: true });
    else if (!player(before) && !player(after) && !track.player_id && !notPlayer(track)) plan.whole.push(track);
  }
  return plan;
}

/** 切下來的球員那一段比較像哪一隊（切完要放回那隊）。 */
export function sideOf(no: number, paths: Path[], tracks: VideoTrack[], from: number, to: number): "A" | "B" | null {
  const kits = teamKits(paths, tracks);
  if (!kits) return null;
  const rows = paths.filter((p) => !p.ball).flatMap((p) => shirtsBySecond(p).filter(({ s }) => s >= from && s <= to && splitNumber(p.no, s, tracks) === no).map((x) => x.shirt));
  if (rows.length === 0) return null;
  const m = middle(rows);
  return hueGap(m, kits.A.mid) < hueGap(m, kits.B.mid) ? "A" : "B";
}
