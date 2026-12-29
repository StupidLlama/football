// v3.2 影片＋即時球場圖：讀 Colab 存在使用者 Drive 的 <影片>.stitched.csv（每一格每個人在畫面哪裡），
// 配上場地校正（lib/pitch.ts），算出「這一秒每個人在球場上哪裡」。純計算，不 import React。
// 檔案只在使用者的瀏覽器裡讀，不上傳、不進資料庫。
import { toPitch, type Camera, type XY } from "./pitch.ts";
import { isOpponent, notPlayer, type OurSide, type VideoTrack } from "./video.ts";

/** 一個編號的所有格子。u、v 是「腳」的畫面位置（框的底邊中間，0–1）；ab 是上衣色調（Lab 的 a、b）平均；shirt 是每一格上衣的 Lab。 */
export type Path = { no: number; ball: boolean; t: number[]; u: number[]; v: number[]; h: number[]; ab: XY | null; shirt: ([number, number, number] | null)[]; /** v3.4 每一格讀到的球衣號碼（"25:97 23:2"），舊檔沒有 */ num?: string[]; /** 找人的把握（0–1） */ conf?: number[] };

/** v3.5 有三成以上其實是柱子的編號：AI 是從柱子那裡猜「是不是同一個人」，那種題目不用問。 */
export function furnitureNumbers(raw: Path[], kept: Path[]): number[] {
  const rows = (paths: Path[]) => paths.reduce((m, p) => (p.ball ? m : m.set(p.no, (m.get(p.no) ?? 0) + p.t.length)), new Map<number, number>());
  const left = rows(kept);
  return [...rows(raw)].filter(([no, n]) => (left.get(no) ?? 0) <= n * 0.7).map(([no]) => no);
}

/** v3.5 柱子、護套、旗竿常被當成人（132831 一根柱子 195 格、7 個編號，顏色跟藍衣很像）。
 *  真的人不會在幾公分內一直回來、AI 又總是沒把握：同一個小點 ≥ 40 格、前後超過 90 秒、換過 4 個以上編號、平均把握不到一半 = 固定的東西，那附近的框全部丟掉。 */
export function dropFurniture(paths: Path[]): Path[] {
  const cell = new Map<string, { u: number; v: number; n: number; sure: number; from: number; to: number; nos: Set<number> }>();
  for (const p of paths) if (!p.ball) p.t.forEach((t, i) => {
    const key = `${Math.round(p.u[i] / 0.0015)},${Math.round(p.v[i] / 0.004)}`;
    let c = cell.get(key);
    if (!c) cell.set(key, (c = { u: 0, v: 0, n: 0, sure: 0, from: t, to: t, nos: new Set() }));
    c.u += p.u[i]; c.v += p.v[i]; c.n++; c.sure += p.conf?.[i] ?? 1; c.from = Math.min(c.from, t); c.to = Math.max(c.to, t); c.nos.add(p.no);
  });
  const still = [...cell.values()].filter((c) => c.n >= 40 && c.to - c.from >= 90 && c.nos.size >= 4 && c.sure / c.n < 0.5).map((c) => [c.u / c.n, c.v / c.n]);
  if (!still.length) return paths;
  return paths.flatMap((p) => {
    if (p.ball) return [p];
    const keep = p.t.map((_, i) => i).filter((i) => !still.some(([u, v]) => {
      const du = Math.abs(p.u[i] - u), dv = Math.abs(p.v[i] - v);
      // 緊貼著的全丟；稍微旁邊（柱子連旁邊的人框在一起，132831）只丟沒把握的
      return (du < 0.003 && dv < 0.008) || (du < 0.01 && dv < 0.02 && (p.conf?.[i] ?? 1) < 0.5);
    }));
    if (keep.length === p.t.length) return [p];
    const pick = <T,>(a: T[]) => keep.map((i) => a[i]);
    return keep.length ? [{ ...p, t: pick(p.t), u: pick(p.u), v: pick(p.v), h: pick(p.h), shirt: pick(p.shirt), ...(p.num && { num: pick(p.num) }), ...(p.conf && { conf: pick(p.conf) }) }] : [];
  });
}

/** 逐行讀 CSV：整場比賽的檔案很大，不要一次把整個檔變成一個字串。 */
export class PathReader {
  private paths = new Map<string, Path & { sum: [number, number, number] }>();
  private col: Record<string, number> | null = null;
  private tail = "";
  rows = 0;

  push(chunk: string): void {
    const lines = (this.tail + chunk).split("\n");
    this.tail = lines.pop() ?? "";
    for (const line of lines) this.line(line);
  }

  private line(raw: string): void {
    const cells = raw.replace(/\r$/, "").replace(/^\uFEFF/, "").split(",");
    if (!this.col) {
      const col = Object.fromEntries(cells.map((c, i) => [c.trim(), i]));
      if (["t", "track", "kind", "x", "y", "w", "h"].some((k) => col[k] === undefined)) throw new Error("not-tracks");
      this.col = col;
      return;
    }
    const c = this.col, n = (k: string) => Number(cells[c[k]]);
    const t = n("t"), no = n("track"), x = n("x"), y = n("y"), h = n("h");
    if (cells.length < 7 || ![t, no, x, y, h].every(Number.isFinite)) return;
    const ball = cells[c.kind] === "ball", key = `${ball ? "b" : "p"}${no}`;
    let p = this.paths.get(key);
    if (!p) this.paths.set(key, (p = { no, ball, t: [], u: [], v: [], h: [], ab: null, shirt: [], sum: [0, 0, 0] }));
    p.t.push(t); p.u.push(x); p.v.push(Math.min(1, y + h / 2)); p.h.push(h);
    if (c.conf !== undefined && !ball) (p.conf ??= []).push(n("conf") || 0);
    this.rows++;
    const look = c.look === undefined ? "" : cells[c.look];
    const [L, a, b] = look ? look.split(" ", 3).map(Number) : [NaN, NaN, NaN], good = [L, a, b].every(Number.isFinite);
    p.shirt.push(good ? [L, a, b] : null);
    if (c.num !== undefined && !ball) (p.num ??= []).push(cells[c.num] ?? "");
    if (good) { p.sum[0] += a; p.sum[1] += b; p.sum[2]++; }
  }

  done(): Path[] {
    if (this.tail) { this.line(this.tail); this.tail = ""; }
    if (!this.col) throw new Error("not-tracks");
    return [...this.paths.values()].map(({ sum, ...p }) => {
      const order = p.t.some((t, i) => i > 0 && t < p.t[i - 1]) ? p.t.map((_, i) => i).sort((i, j) => p.t[i] - p.t[j]) : null;
      const pick = <T,>(a: T[]) => (order ? order.map((i) => a[i]) : a);
      return { ...p, t: pick(p.t), u: pick(p.u), v: pick(p.v), h: pick(p.h), shirt: pick(p.shirt), ...(p.num && { num: pick(p.num) }), ...(p.conf && { conf: pick(p.conf) }), ab: sum[2] ? [sum[0] / sum[2], sum[1] / sum[2]] as XY : null };
    });
  }
}

/** 這個 CSV 跟網站上這次分析是不是同一次：編號第一次出現的時間對得上幾成（0–1）。切出來的編號不在 CSV 裡，不算。 */
export function matchRate(paths: Path[], tracks: VideoTrack[]): number {
  const first = new Map(paths.filter((p) => !p.ball).map((p) => [p.no, p.t[0]]));
  const own = tracks.filter((t) => t.split_from === null || t.split_from === undefined);
  if (own.length === 0) return 0;
  return own.filter((t) => { const f = first.get(t.track_no); return f !== undefined && Math.abs(f - Number(t.first_s)) <= 1; }).length / own.length;
}

/** 球隊管理員切過的編號：CSV 裡的 no 號在第 t 秒其實是哪一個編號。 */
export function splitNumber(no: number, t: number, tracks: VideoTrack[]): number {
  let now = no;
  for (let guard = 0; guard < 50; guard++) {
    let best: VideoTrack | null = null;
    for (const s of tracks) {
      if (s.split_from !== now || s.split_at === null || Number(s.split_at) > t) continue;
      if (!best || Number(s.split_at) > Number(best.split_at)) best = s;
    }
    if (!best) return now;
    now = best.track_no;
  }
  return now;
}

export type Team = "ours" | "theirs" | "A" | "B" | "referee" | "other";

/** 每個 CSV 編號是哪一隊。網站上有列的照網站（管理員改過的才算數）；沒列的碎片用上衣色調比誰近，差不多就不猜。 */
export function pathTeams(paths: Path[], tracks: VideoTrack[], our: OurSide | null): (p: Path, t: number) => Team {
  const byNo = new Map(tracks.map((t) => [t.track_no, t]));
  const mean = (side: "A" | "B"): XY | null => {
    let a = 0, b = 0, w = 0;
    for (const p of paths) {
      const tr = byNo.get(p.no);
      if (p.ball || !p.ab || !tr || notPlayer(tr) || tr.team_side !== side) continue;
      a += p.ab[0] * p.t.length; b += p.ab[1] * p.t.length; w += p.t.length;
    }
    return w ? [a / w, b / w] : null;
  };
  const A = mean("A"), B = mean("B"), known = our === "A" || our === "B";
  const name = (side: "A" | "B" | null): Team => (!side ? "other" : !known ? side : side === our ? "ours" : "theirs");
  const guess = new Map<Path, Team>();
  for (const p of paths) {
    if (p.ball || !p.ab || !A || !B) { guess.set(p, "other"); continue; }
    const da = Math.hypot(p.ab[0] - A[0], p.ab[1] - A[1]), db = Math.hypot(p.ab[0] - B[0], p.ab[1] - B[1]);
    const near = Math.min(da, db), far = Math.max(da, db);
    guess.set(p, near < far * 0.6 ? name(da < db ? "A" : "B") : "other");
  }
  return (p, t) => {
    const tr = byNo.get(splitNumber(p.no, t, tracks));
    if (!tr) return guess.get(p) ?? "other";
    if (known && isOpponent(tr, our)) return "theirs";
    if (tr.player_id) return known ? "ours" : name(tr.team_side);
    return notPlayer(tr) ? "other" : name(tr.team_side);
  };
}

// ---------- 這一秒在哪裡 ----------

const SMOOTH = 0.25;      // 前後各取這麼多秒平均，點才不會抖；這段時間都沒看到就不畫
export const MARGIN = 4;  // 場外幾公尺以內還畫（邊審、撿球）

/** 第一個時間 >= t 的位置（二分搜尋）。 */
export function lowerBound(a: number[], t: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < t) lo = m + 1; else hi = m; }
  return lo;
}

/** 一個編號第 t 秒的腳在畫面哪裡（前後 0.25 秒加權平均）；那時候看不到就 null。 */
export function footAt(p: Path, t: number): { u: number; v: number; h: number } | null {
  const i = lowerBound(p.t, t), before = i > 0 ? t - p.t[i - 1] : Infinity, after = i < p.t.length ? p.t[i] - t : Infinity;
  if (Math.min(before, after) > SMOOTH) return null;
  let u = 0, v = 0, h = 0, w = 0;
  for (let j = lowerBound(p.t, t - SMOOTH); j < p.t.length && p.t[j] <= t + SMOOTH; j++) {
    const k = 1.05 - Math.abs(p.t[j] - t) / SMOOTH;
    u += p.u[j] * k; v += p.v[j] * k; h += p.h[j] * k; w += k;
  }
  return w ? { u: u / w, v: v / w, h: h / w } : null;
}

export type Dot = { no: number; team: Team; at: XY; u: number; v: number; h: number; keeper?: boolean; assistant?: boolean; unseen?: boolean };

type Where = (p: Path, t: number) => { u: number; v: number; h: number; unseen?: boolean } | null;

/** 第 t 秒場上每個人的位置。球另外算（lib/ball.ts）：它會飛，不能當成站在地上。
 *  where = 怎麼找他的腳：預設只看那一刻；網站用 lib/covered.ts 的 spotAt，被擋住的時候也有位置（unseen）。 */
export function dotsAt(paths: Path[], t: number, cam: Camera, tracks: VideoTrack[], teamOf: (p: Path, t: number) => Team, where: Where = footAt): Dot[] {
  const out: Dot[] = [];
  const { length: L, width: W } = cam.size;
  for (const p of paths) {
    const f = p.ball ? null : where(p, t), at = f && toPitch(cam, f.u, f.v);
    if (!f || !at || at[0] < -MARGIN || at[0] > L + MARGIN || at[1] < -MARGIN || at[1] > W + MARGIN) continue;
    out.push({ no: splitNumber(p.no, t, tracks), team: teamOf(p, t), at, ...f });
  }
  return out;
}

/** 最近 secs 秒走過的路線，看不到的地方斷開。取樣的時間固定在 step 的倍數，播放時線才不會一直抖。 */
export function recent(now: number, secs: number, step: number, at: (t: number) => XY | null): XY[][] {
  const lines: XY[][] = [[]], put = (p: XY | null) => { if (p) lines[lines.length - 1].push(p); else if (lines[lines.length - 1].length) lines.push([]); };
  for (let k = Math.ceil(Math.max(0, now - secs) / step); k * step < now - 0.01; k++) put(at(k * step));
  put(at(now));
  return lines.filter((l) => l.length > 1);
}

/** 把一條走過的路線撫平：每一點換成前後 reach 點的平均（離得越遠越不重要）。頭尾兩點不動，線才會接在人和球的身上。 */
export function smoothLine(pts: XY[], reach: number): XY[] {
  return pts.map((_, i) => {
    const r = Math.min(reach, i, pts.length - 1 - i);
    let x = 0, y = 0, w = 0;
    for (let j = i - r; j <= i + r; j++) { const k = r + 1 - Math.abs(j - i); x += pts[j][0] * k; y += pts[j][1] * k; w += k; }
    return [x / w, y / w];
  });
}

// ---------- 一直在邊線或場外的人（Evan 2026-12-25 的點子）----------

export type SideRole = "assistant" | "outside";
const NEAR_LINE = 2;      // 離邊線幾公尺以內算「在邊線上」（遠的那條邊線，腳的位置會差一兩公尺）
const SIDE_SHARE = 0.7;   // 看得到的時間有這麼多比例在邊線上或場外 → 不是場上球員
const SIDE_SECONDS = 5;   // 看得到的時間太短不猜：球員也會去邊線丟球
const RUNS = 8;           // 沿著邊線跑動超過幾公尺，而且貼著線、只在半場 → 可能是邊審
const ON_LINE: XY = [-2, 1.5];   // 邊審平常站的地方：線內 2 公尺到線外 1.5 公尺（再外面是替補、球隊的人）

/** 每個編號（切過的分開算）是不是一直在邊線或場外。球員會進場，邊審、替補、撿球的人不會。球門線上不算：守門員會站在那裡。
 *  邊審一條邊線只有一個、只跑半場，而且兩個人站斜對角：所以先看會跑的那幾個決定是哪一條對角線，
 *  站錯半場的不是邊審；同一條線、同一個半場，只是剛好站著沒跑的，也是他（追蹤編號會換）。 */
export function sideRoles(paths: Path[], cam: Camera, tracks: VideoTrack[]): Map<number, SideRole> {
  const { length: L, width: W } = cam.size, seen = new Map<number, XY[]>(), secs = new Map<number, number>(), when = new Map<number, XY>();
  for (const p of paths) {
    if (p.ball) continue;
    for (let i = 0; i < p.t.length; i++) {
      const at = toPitch(cam, p.u[i], p.v[i]);
      if (!at) continue;
      const no = splitNumber(p.no, p.t[i], tracks), list = seen.get(no);
      if (list) list.push(at); else seen.set(no, [at]);
      const w = when.get(no);
      when.set(no, w ? [Math.min(w[0], p.t[i]), Math.max(w[1], p.t[i])] : [p.t[i], p.t[i]]);
      if (i > 0) secs.set(no, (secs.get(no) ?? 0) + Math.min(0.5, p.t[i] - p.t[i - 1]));
    }
  }
  const out = new Map<number, SideRole>();
  const near: { no: number; far: boolean; right: boolean; runs: boolean; secs: number; when: XY }[] = [];
  for (const [no, at] of seen) {
    if ((secs.get(no) ?? 0) < SIDE_SECONDS) continue;
    const side = at.filter(([x, y]) => y <= NEAR_LINE || y >= W - NEAR_LINE || x < -NEAR_LINE || x > L + NEAR_LINE);
    if (side.length < at.length * SIDE_SHARE) continue;
    const xs = at.map((a) => a[0]).sort((a, b) => a - b), off = at.map(([, y]) => Math.max(-y, y - W)).sort((a, b) => a - b);
    const q = (a: number[], k: number) => a[Math.floor(k * (a.length - 1))];
    const lo = q(xs, 0.02), hi = q(xs, 0.98), onePart = hi <= L / 2 + 3 || lo >= L / 2 - 3;
    out.set(no, "outside");
    if (onePart && lo > -NEAR_LINE && hi < L + NEAR_LINE && q(off, 0.5) >= ON_LINE[0] && q(off, 0.5) <= ON_LINE[1])
      near.push({ no, far: at.filter(([, y]) => y > W / 2).length > at.length / 2, right: q(xs, 0.5) > L / 2, runs: hi - lo >= RUNS, secs: secs.get(no)!, when: when.get(no)! });
  }
  // 兩種站法：靠鏡頭的右半＋遠的左半，或反過來。會跑的人加起來比較久的那一種才對
  const lean = near.reduce((n, a) => n + (a.runs ? (a.far !== a.right ? a.secs : -a.secs) : 0), 0);
  const picked: typeof near = [];
  for (const a of near.filter((x) => lean !== 0 && (x.far !== x.right) === lean > 0).sort((x, y) => Number(y.runs) - Number(x.runs) || y.secs - x.secs)) {
    const both = picked.filter((b) => b.far === a.far).reduce((n, b) => n + Math.max(0, Math.min(a.when[1], b.when[1]) - Math.max(a.when[0], b.when[0])), 0);
    if (both > (a.when[1] - a.when[0]) / 2) continue;       // 同一條邊線同時已經有一個邊審了
    picked.push(a);
    out.set(a.no, "assistant");
  }
  return out;
}

/** v3.5 AI 跟丟的地方（Evan 2026-12-29：直接看那一段影片，不放小圖）：一個編號追了至少 3 秒、影片還沒完就不見了。時間順。 */
export function lostSpots(paths: Path[], tracks: VideoTrack[], end: number): { no: number; t: number; path: Path }[] {
  const seen = new Map<number, { from: number; t: number; path: Path }>();
  for (const p of paths) {
    if (p.ball || !p.t.length) continue;
    const t = p.t[p.t.length - 1], no = splitNumber(p.no, t, tracks), was = seen.get(no);
    seen.set(no, { from: Math.min(p.t[0], was?.from ?? Infinity), t: Math.max(t, was?.t ?? 0), path: was && was.t > t ? was.path : p });
  }
  return [...seen].filter(([, x]) => x.t - x.from >= 3 && x.t < end - 2).map(([no, x]) => ({ no, t: x.t, path: x.path })).sort((a, b) => a.t - b.t);
}
