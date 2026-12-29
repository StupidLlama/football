// v3.3 猜每個人踢什麼位置（ST、LW、CM…，Evan 2026-12-26 的點子）。純計算，不 import React。
//
// 白話：球隊整個往前壓的時候，後衛也會跑到中線，所以不能看「站在球場哪裡」，要看「站在隊友的哪一邊」。
// 1. 每一刻先算全隊的中心，每個人記成「離中心往前幾公尺、往左幾公尺」，前後平均。
// 2. 拿每一種陣型（config/formations.toml）來套，看哪一種最合身：每個位置分給一個人，加起來差最少（匈牙利演算法）。
// 3. 陣型的位置再照這一隊實際的站法修一下，重新分一次。
// 位置是猜的：只看站在哪裡。手動選過的以手動為準。
import { maxAssignment } from "./assignment.ts";
import { unswap, type Sides, type Spot } from "./heatmap.ts";
import type { KeeperSpan } from "./keeper.ts";
import type { Size, XY } from "./pitch.ts";

export type Formation = { name: string; size: number; slots: { code: string; x: number; y: number }[] };
type Side = "A" | "B";
type At = { t: number; x: number; y: number };
type Standing = { who: string; x: number; y: number };
type Ticks = Map<number, Standing[]>;

const TICK = 5;          // 每幾秒分一次位置
const LONG = 60;         // 選陣型：平均前後幾秒的站法（久一點才看得出隊形）
const SHORT = 30;        // 分位置：平均前後幾秒（跑一趟插上不算換位置；追蹤編號會換人，太久會把兩個人混在一起）
const FAR = 9;           // 差再多也只算到這裡（正規化後的距離平方），一個怪的人不會拖垮全隊
const ROUNDS = 2;        // 照實際站法修幾次
const ENOUGH = 150;      // 選陣型最多看幾個時間點（整場比賽也要很快）
const LEAST = 6;         // 看得到的人比這個少，就不猜（11 人制；8 人制是 4）
const FULL = 7.6;        // 平均看得到這麼多個場上球員（不含守門員）→ 11 人制

/** 畫面上寫的位置：左右中後衛都叫 CB，左右中場都叫 CM……。邊路分左右。 */
export const shortCode = (code: string): string => ({ LCB: "CB", RCB: "CB", LCM: "CM", RCM: "CM", LDM: "CDM", RDM: "CDM", LST: "ST", RST: "ST" })[code] ?? code;

export type Roles = { formation: Record<Side, string | null>; at: (person: string, t: number) => string | null };

const mean = (a: number[]) => (a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0);
const spread = (a: number[]) => Math.sqrt(mean(a.map((x) => x * x)) - mean(a) ** 2) || 1;

/** personOf = 這個編號是誰（同一位球員的好幾個編號算同一個人）；fixed = 手動選過的位置；chosen = 自己選的陣型（沒選就猜）。 */
export function findRoles(spots: Spot[], size: Size, sides: Sides | null, formations: Formation[], personOf: (no: number) => string, fixed: ReadonlyMap<string, string> = new Map(), chosen: Partial<Record<Side, string>> = {}): Roles {
  const out = new Map<string, Map<number, string>>(), formation: Roles["formation"] = { A: null, B: null };
  if (sides) for (const side of ["A", "B"] as const) {
    const got = oneTeam(spots.filter((s) => s.side === side && !s.keeper), size, sides, (side === "A") === sides.aRight, formations, personOf, fixed, chosen[side]);
    if (!got) continue;
    formation[side] = got.name;
    for (const [who, ticks] of got.codes) { const m = out.get(who); if (m) ticks.forEach((c, k) => m.set(k, c)); else out.set(who, ticks); }
  }
  return {
    formation,
    at: (person, t) => {
      const m = out.get(person), k = Math.round(t / TICK);
      return m?.get(k) ?? m?.get(k - 1) ?? m?.get(k + 1) ?? null;
    },
  };
}

function oneTeam(spots: Spot[], size: Size, sides: Sides, right: boolean, formations: Formation[], personOf: (no: number) => string, fixed: ReadonlyMap<string, string>, chosen?: string) {
  // 1. 每一刻：離全隊中心多遠（一律轉成往右攻，x 大 = 前面，y 大 = 左邊）
  const now = new Map<number, Map<string, XY>>();
  for (const s of spots) {
    const [x, y] = unswap(s, sides, size), g = now.get(s.t) ?? new Map<string, XY>();
    now.set(s.t, g.set(personOf(s.no), right ? [x, y] : [size.length - x, size.width - y]));
  }
  const crowd = mean([...now.values()].map((g) => g.size));
  const told = formations.find((f) => f.name === chosen), full = told ? told.size >= 11 : crowd >= FULL, least = full ? LEAST : 4;
  const choices = told ? [told] : formations.filter((f) => (f.size >= 11) === full);
  const all = new Map<string, At[]>(), xs: number[] = [], ys: number[] = [];
  for (const [t, g] of now) {
    if (g.size < least) continue;
    const cx = mean([...g.values()].map((a) => a[0])), cy = mean([...g.values()].map((a) => a[1]));
    for (const [who, [x, y]] of g) {
      const list = all.get(who) ?? [];
      list.push({ t, x: x - cx, y: y - cy });
      all.set(who, list); xs.push(x - cx); ys.push(y - cy);
    }
  }
  if (xs.length === 0 || choices.length === 0) return null;
  const sx = spread(xs), sy = spread(ys);

  // 2. 每 5 秒：這時候在場上的人，前後平均站在哪
  for (const list of all.values()) list.sort((a, b) => a.t - b.t);
  const standing = (around: number) => {
    const ticks: Ticks = new Map();
    for (const [who, list] of all) {
      let lo = 0, hi = 0, x = 0, y = 0;
      for (let k = Math.round(list[0].t / TICK); k <= Math.round(list[list.length - 1].t / TICK); k++) {
        const t = k * TICK;
        while (hi < list.length && list[hi].t <= t + around) { x += list[hi].x; y += list[hi].y; hi++; }
        while (lo < hi && list[lo].t < t - around) { x -= list[lo].x; y -= list[lo].y; lo++; }
        let a = lo, b = hi;                                   // 這一刻真的在場上嗎
        while (a < b) { const m = (a + b) >> 1; if (list[m].t < t - TICK / 2) a = m + 1; else b = m; }
        if (hi === lo || a >= hi || list[a].t > t + TICK / 2) continue;
        const g = ticks.get(k) ?? [];
        g.push({ who, x: x / (hi - lo) / sx, y: y / (hi - lo) / sy });
        ticks.set(k, g);
      }
    }
    return ticks;
  };

  // 3. 用比較久的平均選陣型（不看手動標的，標一個人陣型才不會整個換掉），再用比較短的平均分位置
  const every = standing(LONG), skip = Math.ceil(every.size / ENOUGH), long: Ticks = new Map([...every].filter((_, i) => i % skip === 0)), tried = choices.flatMap((f) => { const r = fitTeam(f, long, least, new Map()); return r ? [{ f, cost: r.cost }] : []; });
  if (tried.length === 0) return null;
  const { f } = tried.reduce((a, b) => (b.cost < a.cost ? b : a));
  return { name: f.name, codes: fitTeam(f, standing(SHORT), least, fixed)?.codes ?? new Map<string, Map<number, string>>() };
}

/** 一種陣型套一次、修兩次：每個人每 5 秒是哪個位置，還有差多少（越小越合身）。 */
function fitTeam(f: Formation, ticks: Ticks, least: number, fixed: ReadonlyMap<string, string>) {
  const slots = f.slots.filter((s) => s.code !== "GK"), mx = mean(slots.map((s) => s.x)), my = mean(slots.map((s) => s.y));
  const dx = spread(slots.map((s) => s.x)), dy = spread(slots.map((s) => s.y));
  const home: XY[] = slots.map((s) => [(s.x - mx) / dx, (s.y - my) / dy]);
  let where = home, cost = 0, codes = new Map<string, Map<number, string>>();
  for (let round = 0; round <= ROUNDS; round++) {
    cost = 0; codes = new Map();
    let n = 0;
    const sum = slots.map(() => [0, 0, 0]);
    for (const [k, people] of ticks) {
      if (people.length < least) continue;
      const near = (i: number, p: Standing) => {
        const d = Math.min(FAR, (p.x - where[i][0]) ** 2 + (p.y - where[i][1]) ** 2), told = fixed.get(p.who);
        return told === undefined ? d : shortCode(slots[i].code) === told ? d / 100 : d + 4 * FAR;      // 手動選過的先佔住那個位置
      };
      maxAssignment(slots.map((_, i) => people.map((p) => -near(i, p)))).forEach((j, i) => {
        if (j < 0) return;
        const p = people[j], mine = codes.get(p.who) ?? new Map<number, string>();
        codes.set(p.who, mine.set(k, shortCode(slots[i].code)));
        cost += Math.min(FAR, (p.x - home[i][0]) ** 2 + (p.y - home[i][1]) ** 2); n++;
        sum[i][0] += p.x; sum[i][1] += p.y; sum[i][2]++;
      });
    }
    if (n === 0) return null;
    cost /= n;
    // 一半照陣型、一半照實際的站法：全照實際的，位置名稱會慢慢跑掉
    where = home.map(([x, y], i) => (sum[i][2] ? [(x + sum[i][0] / sum[i][2]) / 2, (y + sum[i][1] / sum[i][2]) / 2] : [x, y]));
  }
  return { cost, codes };
}

// ---------- 手動標的（只存在這個瀏覽器）----------

/** 編號 → 手動標成什麼：位置、GK、R（主審）、AR（邊審）。 */
export type Marks = Record<number, string>;
export type Chosen = Partial<Record<Side, string>>;
/** 可以選的位置，照後面到前面排。 */
export const CODES = ["GK", "LB", "CB", "RB", "LWB", "RWB", "CDM", "CM", "CAM", "LM", "RM", "LW", "RW", "ST"];
export const OFFICIAL: Record<string, string> = { R: "主審", AR: "邊審" };
/** 「他是球員，只是不知道踢哪裡」：球隊管理員說過就不再當成多出來的人（lib/squads.ts）。 */
export const PLAYER = "P";
export const isOfficial = (mark: string | undefined): boolean => mark !== undefined && mark in OFFICIAL;

/** 讀回存過的；壞掉的、不認得的丟掉。 */
export function readMarks(raw: string | null): { marks: Marks; chosen: Chosen } {
  let d: { marks?: unknown; chosen?: unknown } | null = null;
  try { d = JSON.parse(raw ?? "null"); } catch { /* 壞掉就當沒存過 */ }
  const marks: Marks = {}, chosen: Chosen = {};
  if (d?.marks && typeof d.marks === "object") for (const [no, code] of Object.entries(d.marks))
    if (/^\d+$/.test(no) && typeof code === "string" && (CODES.includes(code) || code in OFFICIAL || code === PLAYER)) marks[Number(no)] = code;
  if (d?.chosen && typeof d.chosen === "object") for (const side of ["A", "B"] as const) {
    const name = (d.chosen as Record<string, unknown>)[side];
    if (typeof name === "string") chosen[side] = name;
  }
  return { marks, chosen };
}

/** 從守門員看進攻方向：守左邊球門的那隊往右攻。片段太短、兩隊混在一起，findSides 看不出來時用。換過邊（兩種都很多）就不猜。 */
export function sidesFromKeepers(keepers: KeeperSpan[]): Sides | null {
  let a = 0, b = 0;
  for (const k of keepers) if (k.team) { if ((k.team === "A") === (k.side === "left")) a += k.to - k.from; else b += k.to - k.from; }
  return a + b === 0 || Math.min(a, b) > (a + b) * 0.2 ? null : { swap: null, aRight: a > b };
}
