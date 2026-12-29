// v3.4 一隊同時最多 11 個人（Evan 2026-12-29：隊伍還是分不準，試試看用位置猜）。純計算，不 import React。
//
// 白話：每一秒點一次名。A 隊點到 12、13 個人，表示有人不是這隊的：守門員、場邊的人、裁判，或同一個人被框了兩次。
// 光看位置分不出誰是哪一隊（兩隊本來就混在一起站），所以位置只用來找「多出來的是誰」：
// 站到場外的、衣服最不像的、只閃一下的短編號、跟隊友疊在一起的，先改成灰色「不確定」。
// 每個都很像球員的話就不動，寧可多一個，也不要把真的球員弄不見。網站上只是換顏色、提醒球隊管理員，不改資料庫。
import { footAt, splitNumber, type Path } from "./livemap.ts";
import { toPitch, type Camera, type XY } from "./pitch.ts";
import { oddness, shirtsBySecond, teamKits } from "./referee.ts";
import type { VideoTrack } from "./video.ts";

const SQUAD = 11;
const OUT = 2;          // 站到場外超過幾公尺（校正平常差 1～2 公尺，丟邊線球也會站到線外）
const OUT_FOR = 3;      // 連續幾秒都在場外才算（衝出場外撿球很快就回來）
const DOUBTFUL = 1.25;     // 多出來的人要可疑到這個分數才改成「不確定」
const SAME_SPOT = 1.2;  // 兩個同隊的人站在幾公尺以內 → 可能是同一個人被框兩次
const EDGE = 8, STILL = 10;   // 一直待在離場邊幾公尺以內、活動範圍又不到幾公尺 → 熱身、撿球的人（遠的角落校正會差好幾公尺，看起來像站在場內）
const CALM = 12;        // 前後幾秒一起看：這段時間「人太多」的時候，一半以上都是他 → 整段都算，顏色才不會一直閃
const AT_LEAST = 2;     // 而且至少這麼多秒
const ASK_SECONDS = 8;  // 一個編號有這麼多秒是「多出來的」，才問球隊管理員

const FLIP = 0.7;       // 上衣離另一隊的距離，不到離自己這隊的幾成 → 這一秒看起來是另一隊
const FLIP_OF = [3, 2] as const;   // 前後 2 秒（共 5 秒）裡有 3 秒都這樣才算

type Side = "A" | "B";
/** 一個編號中途跳到另一隊的人身上（兩個人擦身而過）：那幾秒照衣服算另一隊。回傳每條路線「哪幾秒要換隊」。
 *  整個編號大部分時間都像另一隊的不動：可能是球隊管理員自己移過去的，聽他的。 */
export function findFlips(paths: Path[], tracks: VideoTrack[], side: (p: Path, no: number, t: number) => Side | null): Map<Path, Set<number>> {
  const kits = teamKits(paths, tracks), out = new Map<Path, Set<number>>();
  if (!kits) return out;
  for (const p of paths) {
    if (p.ball) continue;
    const other = new Set<number>(), all = shirtsBySecond(p);
    for (const { s, shirt } of all) {
      const own = side(p, splitNumber(p.no, s, tracks), s);
      if (!own) continue;
      const d = (k: Side) => Math.hypot(shirt[1] - kits[k].mid[1], shirt[2] - kits[k].mid[2]);
      if (d(own === "A" ? "B" : "A") < FLIP * d(own)) other.add(s);
    }
    if (other.size === 0 || other.size * 2 > all.length) continue;
    const [need, wide] = FLIP_OF, sure = new Set<number>();
    for (const { s } of all) { let n = 0; for (let k = s - wide; k <= s + wide; k++) if (other.has(k)) n++; if (n >= need) sure.add(s); }
    if (sure.size) out.set(p, sure);
  }
  return out;
}

type One = { path: number; no: number; at: XY; seen: number; odd: number; still: boolean; keeper: boolean };
/** 誰是多出來的：drop(第幾條路線, 第 t 秒)；ask = 值得問球隊管理員的編號，t = 從第幾秒開始。 */
export type Extras = { drop: (p: Path, t: number) => boolean; ask: { no: number; side: Side; t: number; secs: number }[] };

export function findExtras(paths: Path[], cam: Camera, tracks: VideoTrack[], who: {
  /** 那一刻是哪一隊（守門員也算他那隊）；裁判、場邊的人 = null */
  side: (p: Path, no: number, t: number) => Side | null;
  keeper: (no: number, t: number) => boolean;
  /** 球隊管理員說過他是球員的編號：不動 */
  sure: (no: number) => boolean;
}): Extras {
  const kits = teamKits(paths, tracks), listed = new Set(tracks.map((t) => t.track_no)), { length: L, width: W } = cam.size;
  let end = 0;
  for (const p of paths) if (!p.ball && p.t.length) end = Math.max(end, Math.floor(p.t[p.t.length - 1]));
  const secs: Record<Side, One[][]> = { A: Array.from({ length: end + 1 }, () => []), B: Array.from({ length: end + 1 }, () => []) };
  const stands = (p: Path) => {
    const at = p.t.filter((_, i) => i % 5 === 0).flatMap((_, i) => { const a = toPitch(cam, p.u[i * 5], p.v[i * 5]); return a ? [a] : []; });
    if (at.length < 5) return false;
    const q = (k: 0 | 1, f: number) => { const a = at.map((x) => x[k]).sort((x, y) => x - y); return a[Math.floor(f * (a.length - 1))]; };
    const x = q(0, 0.5), y = q(1, 0.5);
    return Math.min(x, L - x, y, W - y) < EDGE && q(0, 0.95) - q(0, 0.05) < STILL && q(1, 0.95) - q(1, 0.05) < STILL;
  };
  const off = paths.map(() => new Uint8Array(end + 1));
  paths.forEach((p, i) => {
    if (p.ball || !p.t.length) return;
    const shirts = new Map(shirtsBySecond(p).map((s) => [s.s, s.shirt])), away: number[] = [];
    const lived = p.t[p.t.length - 1] - p.t[0], still = lived >= 5 && stands(p);
    for (let s = Math.ceil(p.t[0]); s <= p.t[p.t.length - 1]; s++) {
      const f = footAt(p, s), at = f && toPitch(cam, f.u, f.v), no = splitNumber(p.no, s, tracks), side = at && who.side(p, no, s);
      if (!at || !side || who.sure(no)) { if (at && side) secs[side][s].push({ path: i, no, at, seen: 999, odd: 0, still: false, keeper: true }); continue; }
      if (Math.max(-at[0], at[0] - L, -at[1], at[1] - W) > OUT) { away.push(s); continue; }
      const shirt = shirts.get(s);
      secs[side][s].push({ path: i, no, at, seen: lived, odd: shirt && kits ? oddness(shirt, kits) : 1, still, keeper: who.keeper(no, s) });
    }
    for (let a = 0; a < away.length;) {      // 連續在場外夠久的那幾段
      let b = a;
      while (b + 1 < away.length && away[b + 1] - away[b] <= 1) b++;
      if (away[b] - away[a] + 1 >= OUT_FOR) for (let k = a; k <= b; k++) off[i][away[k]] = 1;
      a = b + 1;
    }
  });
  const extra = paths.map(() => new Uint8Array(end + 1)), crowd = paths.map(() => new Uint8Array(end + 1));
  for (const side of ["A", "B"] as const) secs[side].forEach((all, s) => {
    if (all.length <= SQUAD) return;
    for (const o of all) crowd[o.path][s] = 1;
    const doubt = all.filter((o) => !o.keeper).map((o) => {
      const near = all.some((q) => q !== o && q.seen > o.seen && Math.hypot(q.at[0] - o.at[0], q.at[1] - o.at[1]) < SAME_SPOT);
      const edge = Math.max(-o.at[0], o.at[0] - L, -o.at[1], o.at[1] - W);
      const corner = Math.min(o.at[0], L - o.at[0]) < EDGE && Math.min(o.at[1], W - o.at[1]) < EDGE;      // 角落平常沒有人
      return { o, score: Math.max(0, Math.min(3, o.odd - 1)) + (o.seen < 20 ? 2 : o.seen < 60 ? 1 : o.seen < 120 ? 0 : -1) + (near ? 1.5 : 0) + (o.still ? 2 : 0) + (edge > 0 ? 1 : edge > -1 ? 0.5 : 0) + (corner ? 1 : 0) };
    }).filter((d) => d.score >= DOUBTFUL).sort((a, b) => b.score - a.score);
    for (const { o } of doubt.slice(0, all.length - SQUAD)) extra[o.path][s] = 1;
  });
  const steady = extra.map((e, i) => {
    const last = paths[i].t.length ? paths[i].t[paths[i].t.length - 1] : -1, first = paths[i].t[0] ?? 0;
    return e.map((_, s) => {
      if (off[i][s]) return 1;
      if (s < first - 1 || s > last + 1) return 0;
      let n = 0, all = 0;
      for (let k = Math.max(0, s - CALM); k <= Math.min(end, s + CALM); k++) { all += crowd[i][k]; n += e[k]; }
      return n >= AT_LEAST && n * 2 >= all ? 1 : 0;
    });
  });
  const index = new Map(paths.map((p, i) => [p, i])), count = new Map<number, { side: Side; t: number; secs: number }>();
  paths.forEach((p, i) => steady[i].forEach((on, s) => {
    if (!on) return;
    const no = splitNumber(p.no, s, tracks), side = listed.has(no) ? who.side(p, no, s) : null, c = count.get(no);
    if (c) c.secs++; else if (side) count.set(no, { side, t: s, secs: 1 });
  }));
  return {
    drop: (p, t) => { const i = index.get(p); return i !== undefined && steady[i][Math.min(end, Math.max(0, Math.round(t)))] === 1; },
    ask: [...count].filter(([, c]) => c.secs >= ASK_SECONDS).map(([no, c]) => ({ no, ...c })).sort((a, b) => a.t - b.t),
  };
}

// ---------- 站著不動的（Evan 2026-12-29：5 秒不動 = 不確定；10 秒不動而且在場外 = 拿掉；只改畫面） ----------

export const STILL_UNSURE = 5, STILL_GONE = 10;
const STILL_M = 0.5;        // 幾公尺以內算沒動（測試片段：5 秒會跑的球員約 3% 時間變灰）
const OUT_M = 2;            // 線外超過幾公尺才能拿掉：場內站著不動的多半是門將、邊審

/** 每個編號哪幾秒要變灰、哪幾秒整個不畫（只限場外）。守門員、球隊管理員說過是球員的不算；多數人都不動（等開球、暫停）時也不算。 */
export function findStill(paths: Path[], cam: Camera, tracks: VideoTrack[], who: Pick<Parameters<typeof findExtras>[3], "keeper" | "sure">) {
  const at = new Map<number, Map<number, XY>>();      // 編號 → 第幾個半秒 → 在哪
  for (const p of paths) {
    if (p.ball || !p.t.length) continue;
    for (let k = Math.ceil(p.t[0] * 2); k <= p.t[p.t.length - 1] * 2; k++) {
      const f = footAt(p, k / 2), a = f && toPitch(cam, f.u, f.v), no = splitNumber(p.no, k / 2, tracks);
      if (!a) continue;
      let own = at.get(no);
      if (!own) at.set(no, (own = new Map()));
      own.set(k, a);
    }
  }
  const stretch = (seconds: number) => {
    const out = new Map<number, Set<number>>(), count = new Map<number, number>(), seen = new Map<number, number>();
    for (const [no, own] of at) {
      const set = new Set<number>();
      for (const [k, a] of own) {
        seen.set(k, (seen.get(k) ?? 0) + 1);
        let i = 1;
        for (; i <= seconds * 2; i++) { const b = own.get(k + i); if (!b || Math.hypot(b[0] - a[0], b[1] - a[1]) > STILL_M) break; }
        if (i > seconds * 2) for (let j = 0; j <= seconds * 2; j++) set.add(k + j);
      }
      for (const k of set) count.set(k, (count.get(k) ?? 0) + 1);
      out.set(no, set);
    }
    return (no: number, t: number) => {
      const k = Math.round(t * 2);
      return !!out.get(no)?.has(k) && (count.get(k) ?? 0) * 2 <= (seen.get(k) ?? 0) && !who.sure(no) && !who.keeper(no, t);
    };
  };
  const long = stretch(STILL_GONE), { length: L, width: W } = cam.size;
  const outside = (no: number, t: number) => { const a = at.get(no)?.get(Math.round(t * 2)); return !!a && (a[0] < -OUT_M || a[0] > L + OUT_M || a[1] < -OUT_M || a[1] > W + OUT_M); };
  return { unsure: stretch(STILL_UNSURE), gone: (no: number, t: number) => long(no, t) && outside(no, t) };
}
