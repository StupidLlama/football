// v3.3 球在球場上哪裡、大概多高、最近幾次是誰碰到球（Evan 2026-12-26）。純計算，不 import React。
//
// 只有一台鏡頭，畫面上的一個點可能是「近的地上」也可能是「遠的空中」，單看一格分不出來。
// 所以看整段飛行：離開腳以後，球只受重力，一定走拋物線。把每一格的視線拿來，找一條「從這個人的腳飛到那個人的腳、
// 又剛好通過所有視線」的拋物線；如果貼著地面滾就解釋得通，就當作地滾球。高度是這樣推算的，不是量到的。
import { footAt, splitNumber, type Path } from "./livemap.ts";
import { rayAt, toPitch, type Camera, type XY } from "./pitch.ts";
import type { VideoTrack } from "./video.ts";

export type BallAt = { at: XY; z: number; how: "seen" | "feet" | "stay" | "near" | "guess"; no?: number; px?: { u: number; v: number } };      // px = 在影片畫面上的位置（真的看到才有；stay = 最後看到的地方）
/** 一次碰球：誰、什麼時候、在哪裡。air = 這一腳踢出去以後最高飛幾公尺（地滾球 0）。 */
export type Touch = { no: number; from: number; to: number; at: XY; air: number };
type Spot = { t: number; u: number; v: number };
type V3 = [number, number, number];
type Flight = { from: number; to: number; spots: Spot[]; start: Hit | null; end: Hit | null; pos: (t: number) => V3; top: number };
type Hit = { no: number; at: XY };
type Grip = Hit & { up: boolean };
/** 這一段的頭或尾一定在哪裡：某個人的腳附近，或（bounce）剛好落在地上彈起來。 */
type Anchor = { at: XY; bounce?: boolean };
/** 誰在控球（Evan 2026-12-29）：球一直在同一個人旁邊。up = 球在他身上不在腳邊（可能是守門員抱著、擲界外球，也可能只是剛好擋在前面），out = 他站在邊線上或外面。 */
export type Hold = { no: number; from: number; to: number; up: boolean; out: boolean };
export type BallPlay = { flights: Flight[]; touches: Touch[]; holds: Hold[]; seen: number; bends?: Bend[] };
/** 有人碰一下、球換方向，剛好那幾格沒看到：前面的線往前延長、後面的線往回延長，在 mid 碰頭（Evan 2026-12-29）。 */
type Bend = { from: number; mid: number; to: number; at: [XY, XY, XY] };

const G = 9.81, RADIUS = 0.11;
const BREAK = 0.4;        // 幾秒沒看到球 → 分成兩段
const SKY = 3;            // 球在空中不見（飛出畫面上面、天空太亮）最多幾秒，前後還接得成同一條拋物線（Evan 2026-12-29）
const TURN = 0.45;        // 方向或速度變多少（0–2，0 = 完全一樣）→ 有人碰到，或落地彈起來
const REACH = 0.45;       // 球離一個人幾個身高以內，才可能是他碰的
const HOLD = 4;           // 前後都在同一個人旁邊、中間幾秒沒看到 → 球在他腳下
const KEEP = 0.5, BRUSH = 0.25;            // 控球至少幾秒；比這短的一下不管它
const OVERHEAD = 2.3, CONTROL = 2;        // 高過這麼多公尺 = 從頭上飛過；球離他的腳幾公尺以內才算在他腳邊
const STILL = 2.5, STILL_FOR = 30;      // 不見的地方和再出現的地方差不到幾公尺、最多不見幾秒 → 球一直停在那裡（Evan 2026-12-29）
const KICK = 14;          // 看不到球時，猜它一秒滾幾公尺：晚一點才離開腳下，不要慢慢滑過去
const BLINK = 0.13, UNSEEN = 1.5;          // 沒看到幾秒之間才接兩條線（短的只是一般的間隔）
const ROLLS = 1.5, BENT = 0.35;            // 兩邊每秒至少滾幾公尺、方向至少差多少（夾角的 sin），兩條線才算得出在哪裡碰頭
const PIXEL = 0.0006;     // 球的位置平常差多少（弧度，全景大約 1 個像素）
const NEAR_FOOT = 1;      // 碰球的地方離他的腳平常差幾公尺
const CLEARLY = 12;       // 拋物線要比地滾球好這麼多才算飛起來（卡方差）
const SURE = 1.5;         // 高度可能差超過這麼多公尺 → 不猜，當作在地上
const HIGHEST = 30, FASTEST = 38;
const LOST = 0.5, LOFTY = 3, ASIDE = 4;    // 高球飛到一半不見超過 LOST 秒、又飛得比 LOFTY 高：頭尾知道了就用時間接，左右可以偏到 ASIDE 公尺（平常 1；全景拼接的鏡頭在兩端偏很多）
const SLOW = 0.2;         // 空氣讓球每秒慢下來多少（一秒慢兩成左右）
const OUTSIDE = 12;       // 整段都在場外這麼遠（公尺）→ 不是比賽的球（鳥、遠處的車）
const ALONE = 2;          // 頭尾都沒有人碰、又在場外這麼遠（公尺）→ 不是比賽的球（場邊的備用球、樹、看台）

// ---------- 鏡頭在哪裡 ----------

export type Eye = { at: V3; dir: (u: number, v: number) => V3 };

/** 從場地校正反推鏡頭站在哪、每個像素往哪個方向看。校正不像真的鏡頭（算出來在地下、比例不對）就 null，那就不猜高度。 */
export function eyeOf(cam: Camera): Eye | null {
  const m = cam.hInv, k = cam.size.length / 2;
  const col = (j: number): V3 => [m[j], m[3 + j], m[6 + j]];
  let a = col(0), b = col(1), c = col(2), f = 1;
  if (cam.kind === "lens") {      // 一般鏡頭：焦距還不知道，用「長和寬互相垂直、比例一樣」解出來
    const a1 = a[0] * b[0] + a[1] * b[1], b1 = a[2] * b[2], a2 = a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2, b2 = a[2] ** 2 - b[2] ** 2;
    const f2 = -(a1 * b1 + a2 * b2) / (b1 * b1 + b2 * b2);
    if (!(f2 > 0.05)) return null;
    f = Math.sqrt(f2);
    [a, b, c] = [a, b, c].map((v) => [v[0], v[1], v[2] * f] as V3);
  }
  const dot = (x: V3, y: V3) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], na = Math.sqrt(dot(a, a)), nb = Math.sqrt(dot(b, b));
  if (!(na > 0 && nb > 0) || Math.abs(na / nb - 1) > 0.2 || Math.abs(dot(a, b) / na / nb) > 0.2) return null;
  const s = Math.sqrt(na * nb), r1 = a.map((v) => v / na) as V3, r2 = b.map((v) => v / nb) as V3, t = c.map((v) => v / s) as V3;
  const cross: V3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  const up = -dot(cross, t) >= 0 ? 1 : -1, r3 = cross.map((v) => v * up) as V3;      // z 往上是正的
  const at: V3 = [-dot(r1, t) * k + k, -dot(r2, t) * k + cam.size.width / 2, -dot(r3, t) * k];
  if (!(at[2] > 1 && at[2] < 80)) return null;
  return {
    at,
    dir: (u, v) => {
      const r = rayAt(cam, u, v), q: V3 = [r[0], r[1], r[2] * f], d: V3 = [dot(r1, q), dot(r2, q), dot(r3, q)], n = Math.hypot(...d);
      return [d[0] / n, d[1] / n, d[2] / n];
    },
  };
}

// ---------- 一段球：地滾還是飛起來 ----------

/** 最小平方：A x = y（6 個未知數），正規方程式＋高斯消去。ask = 改成算 (AᵀA)⁻¹ ask，用來看答案有多不準。 */
function solve(rows: { a: number[]; y: number }[], ask?: number[]): number[] | null {
  const n = 6, M = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  for (const { a, y } of rows) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i][j] += a[i] * a[j]; M[i][n] += a[i] * y; }
  if (ask) M.forEach((m, i) => { m[n] = ask[i]; });
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

type Fitted = { pos: (t: number) => V3; chi: number; top: number; speed: number; sure: number };

/** air = true：拋物線（起點、速度、重力）；false：貼著地面，會慢慢變慢（起點、速度、減速）。 */
function fit(eye: Eye, spots: Spot[], start: Anchor | null, end: Anchor | null, air: boolean): Fitted | null {
  const t0 = spots[0].t, t1 = spots[spots.length - 1].t, dirs = spots.map((s) => eye.dir(s.u, s.v)), C = eye.at;
  let far = dirs.map((d) => (d[2] < -0.01 ? Math.min(150, -C[2] / d[2]) : 100)), x: number[] | null = null;
  // 未知數：air → [x0, y0, z0, vx, vy, vz]；地面 → [x0, y0, vx, vy, ax, ay]
  const row = (s: number, n: V3): number[] => (air ? [n[0], n[1], n[2], n[0] * s, n[1] * s, n[2] * s] : [n[0], n[1], n[0] * s, n[1] * s, n[0] * s * s, n[1] * s * s]);
  const known = (s: number) => (air ? -0.5 * G * s * s : RADIUS);
  const pos = (t: number): V3 => {
    const s = t - t0, q = x!;
    return air ? [q[0] + q[3] * s, q[1] + q[4] * s, q[2] + q[5] * s - 0.5 * G * s * s] : [q[0] + q[2] * s + q[4] * s * s, q[1] + q[3] * s + q[5] * s * s, RADIUS];
  };
  const rowsAt = (weights: number[]) => {
    const rows: { a: number[]; y: number }[] = [];
    dirs.forEach((d, i) => {
      const s = spots[i].t - t0, flat = Math.hypot(d[0], d[1]) || 1e-9, side: V3 = [-d[1] / flat, d[0] / flat, 0], up: V3 = [-d[2] * d[0] / flat, -d[2] * d[1] / flat, flat];
      for (const n of [side, up]) {      // 球在視線上：垂直視線的兩個方向，離視線的距離都是 0
        const w = 1 / (weights[i] * PIXEL);
        rows.push({ a: row(s, n).map((v) => v * w), y: (n[0] * C[0] + n[1] * C[1] + n[2] * C[2] - n[2] * known(s)) * w });
      }
    });
    for (const [hit, s] of [[start, 0], [end, t1 - t0]] as const) {
      if (!hit) continue;
      const near = hit.bounce ? 0.4 : NEAR_FOOT, [high, give] = hit.bounce ? [RADIUS, 0.15] : [0.5, 0.8];     // 人碰到的：腳、胸口、頭都有可能
      rows.push({ a: row(s, [1, 0, 0]).map((v) => v / near), y: hit.at[0] / near }, { a: row(s, [0, 1, 0]).map((v) => v / near), y: hit.at[1] / near });
      if (air) rows.push({ a: row(s, [0, 0, 1]).map((v) => v / give), y: (high - known(s)) / give });
    }
    if (air) { rows.push({ a: [0, 0, 0, 1 / 25, 0, 0], y: 0 }, { a: [0, 0, 0, 0, 1 / 25, 0], y: 0 }, { a: [0, 0, 0, 0, 0, 1 / 12], y: 0 }, { a: [0, 0, 0.02, 0, 0, 0], y: 0 }); }
    else for (const k of [4, 5]) { const a = new Array<number>(6).fill(0); a[k] = 1 / 2; rows.push({ a, y: 0 }); }      // 草地上一秒大約慢 4 公尺／秒以內
    return rows;
  };
  let rows: { a: number[]; y: number }[] = [];
  for (let again = 0; again < 4; again++) {
    rows = rowsAt(far);
    x = solve(rows);
    if (!x || x.some((v) => !Number.isFinite(v))) return null;
    far = spots.map((s) => { const p = pos(s.t); return Math.max(3, Math.hypot(p[0] - C[0], p[1] - C[1], p[2] - C[2])); });
  }
  const chi = rows.reduce((n, r) => n + Math.min(25, (r.a.reduce((v, a, i) => v + a * x![i], 0) - r.y) ** 2), 0);
  const zs = Array.from({ length: 21 }, (_, i) => pos(t0 + ((t1 - t0) * i) / 20)), a = zs[0], b = zs[20];
  if (air && Math.min(...zs.map((p) => p[2])) < -1) return null;                       // 不會鑽到地下
  const mid = (t1 - t0) / 2, ask = [0, 0, 1, 0, 0, mid], how = air ? solve(rows, ask) : null;       // 中間那一刻的高度可能差幾公尺
  const sure = how ? Math.sqrt(Math.max(0, how.reduce((n, v, i) => n + v * ask[i], 0))) : 0;
  return { sure, pos: air ? (t) => { const p = pos(t); return [p[0], p[1], Math.max(RADIUS, p[2])]; } : pos, chi, top: Math.max(...zs.map((p) => p[2])), speed: Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(0.1, t1 - t0) };
}

/** 高球（Evan 2026-12-29：空中沒有東西擋，踢出去就等它落地）：頭尾都在地上，或在某個人身上（凌空踢、胸口停球），位置是準的，中間照拋物線飛。
 *  只剩「最高幾公尺」要算；每一格的視線都要對得上，飛的時間也要跟高度合得起來（地滾球算出來不會高），不然就不是。 */
type Arc = { pos: (t: number) => V3; top: number; miss: number; side: number };
function arcOf(cam: Camera, eye: Eye, spots: Spot[], A: V3, B: V3, lob = true): Arc | null {      // lob = false：兩個高球中間彈一下，矮、時間短
  const first = spots[0], last = spots[spots.length - 1], T = last.t - first.t, C = eye.at, inside = (p: V3) => p[0] > -3 && p[0] < cam.size.length + 3 && p[1] > -3 && p[1] < cam.size.width + 3;
  if (spots.length < 6 || T < (lob ? 0.7 : 0.4) || T > 5 || !inside(A) || !inside(B) || Math.hypot(B[0] - A[0], B[1] - A[1]) > FASTEST * T) return null;
  const along = (s: number): XY => { const w = (1 - Math.exp(-SLOW * s)) / (1 - Math.exp(-SLOW * T)); return [A[0] + (B[0] - A[0]) * w, A[1] + (B[1] - A[1]) * w]; };
  const rise = (s: number) => (4 * s * (T - s)) / (T * T), chord = (s: number) => A[2] + ((B[2] - A[2]) * s) / T;
  let side = 0;
  const seen = spots.map((p) => {      // 球照直線飛到這裡時，這一格的視線在那裡有多高、偏了幾公尺
    const s = p.t - first.t, [x, y] = along(s), d = eye.dir(p.u, p.v), flat = Math.hypot(d[0], d[1]);
    side += (((x - C[0]) * d[1] - (y - C[1]) * d[0]) / flat) ** 2;
    return { z: C[2] + (d[2] * ((x - C[0]) * d[0] + (y - C[1]) * d[1])) / (flat * flat) - chord(s), k: rise(s) };
  });
  const top = seen.reduce((n, p) => n + p.z * p.k, 0) / seen.reduce((n, p) => n + p.k * p.k, 0);
  const off = Math.sqrt(seen.reduce((n, p) => n + (p.z - top * p.k) ** 2, 0) / seen.length) / top, free = (G * T * T) / 8;
  side = Math.sqrt(side / spots.length);
  const lost = lob && top > LOFTY && spots.some((p, i) => i > 0 && p.t - spots[i - 1].t > LOST);      // Evan 2026-12-29：用起腳、落點和時間，不要用猜的方向
  if (!(top > (lob ? 1 : 0.3)) || top < 0.55 * free || top > 1.25 * free || off > (lob ? 0.2 : 0.4) || side > (lost ? ASIDE : 1)) return null;      // 往後轉的球會飄，實際比 free 低一些
  return { pos: (t) => { const s = t - first.t, at = along(s); return [at[0], at[1], Math.max(RADIUS, chord(s) + top * rise(s))]; }, top: Math.max(...seen.map((p) => p.k * top + chord(0) * (1 - p.k))), miss: off + side / 5 - 0.1 * T, side };
}

// ---------- 整場 ----------

/** 所有球的點照時間排好。舊檔（v3.3 以前）裡大多是場邊不動的備用球：整段都沒動的不要。 */
function ballSpots(paths: Path[]): Spot[] {
  const out: Spot[] = [];
  for (const p of paths) {
    if (!p.ball || p.t.length < 4) continue;
    const span = (a: number[]) => Math.max(...a.filter((_, i) => i % Math.ceil(a.length / 200) === 0)) - Math.min(...a.filter((_, i) => i % Math.ceil(a.length / 200) === 0));
    if (Math.max(span(p.u), span(p.v)) < 0.004) continue;
    p.t.forEach((t, i) => out.push({ t, u: p.u[i], v: p.v[i] - p.h[i] / 2 }));
  }
  return out.sort((a, b) => a.t - b.t).filter((s, i, all) => i === 0 || s.t > all[i - 1].t);
}

/** 用最小平方畫出這幾點的直線，回傳每秒往哪裡移動幾公尺。 */
function drift(a: { t: number; at: XY }[]): XY {
  const t = a.reduce((n, s) => n + s.t, 0) / a.length, all = a.reduce((n, s) => n + (s.t - t) ** 2, 0);
  return [0, 1].map((k) => a.reduce((n, s) => n + (s.t - t) * s.at[k], 0) / all) as XY;
}

/** 沒看到的那一小段，前後兩條線在哪裡碰頭。只看地上的球；碰頭的地方要有人（close），需要的球速也要跟看到的差不多，不然就不猜。 */
function findBends(flights: Flight[], close: (at: XY, t: number) => boolean): Bend[] {
  const all = flights.flatMap((f) => f.spots.map((s) => { const p = f.pos(s.t); return { t: s.t, at: [p[0], p[1]] as XY, low: f.top === 0 }; })).filter((s, i, a) => !i || s.t > a[i - 1].t);
  const out: Bend[] = [];
  for (let i = 6; i <= all.length - 6; i++) {
    const before = all.slice(i - 6, i), after = all.slice(i, i + 6), p = before[5], q = after[0], gap = q.t - p.t;
    if (gap <= BLINK || gap > UNSEEN || p.t - before[0].t > 0.8 || after[5].t - q.t > 0.8 || [...before, ...after].some((s) => !s.low)) continue;
    const a = drift(before), b = drift(after), cross = a[0] * b[1] - a[1] * b[0], fast = [Math.hypot(...a), Math.hypot(...b)], d = [q.at[0] - p.at[0], q.at[1] - p.at[1]];
    if (Math.min(...fast) < ROLLS || Math.abs(cross) < BENT * fast[0] * fast[1] || (gap > BREAK && Math.hypot(...d) <= STILL)) continue;
    const s = (d[0] * b[1] - d[1] * b[0]) / cross, r = (a[0] * d[1] - a[1] * d[0]) / cross;      // 照看到的球速，到碰頭的地方、再到重新看到的地方各要幾秒
    if (s < 0 || r < 0 || s + r < 0.6 * gap || s + r > 1.7 * gap) continue;
    const at: XY = [p.at[0] + a[0] * s, p.at[1] + a[1] * s], mid = p.t + (gap * s) / (s + r);
    if (close(at, mid)) out.push({ from: p.t, mid, to: q.t, at: [p.at, at, q.at] });
  }
  return out;
}

/** 看完整場球：每一段怎麼飛、每次是誰碰到。 */
export function readBall(paths: Path[], cam: Camera, tracks: VideoTrack[], skip: (no: number, t: number) => boolean): BallPlay {
  const spots = ballSpots(paths), eye = eyeOf(cam), A = cam.aspect, { length: L, width: W } = cam.size;
  const people = paths.filter((p) => !p.ball && p.t.length > 0);

  /** 第 t 秒，畫面上離這個點最近的人；太遠就 null。 */
  const who = (s: Spot): Hit | null => {
    let best: (Hit & { d: number }) | null = null;
    for (const p of people) {
      if (s.t < p.t[0] - 0.3 || s.t > p.t[p.t.length - 1] + 0.3) continue;
      const f = footAt(p, s.t);
      if (!f) continue;
      const dx = Math.max(0, Math.abs(s.u - f.u) * A - 0.15 * f.h), dy = Math.max(0, s.v - f.v, f.v - 1.1 * f.h - s.v), d = Math.hypot(dx, dy) / f.h;
      if (d > REACH || (best && d >= best.d)) continue;
      const no = splitNumber(p.no, s.t, tracks), at = skip(no, s.t) ? null : toPitch(cam, f.u, f.v);
      if (at && at[0] > -3 && at[0] < L + 3 && at[1] > -3 && at[1] < W + 3) best = { no, at, d };
    }
    return best && { no: best.no, at: best.at };
  };

  /** 第 t 秒，球在誰腳邊：看「球場上」離他的腳幾公尺，不是看畫面（人站在球前面，畫面上會重疊，其實差好幾公尺）。都不在腳邊，才看是不是在誰身上。 */
  const near = (s: Spot): Grip | null => {
    const spot = toPitch(cam, s.u, s.v);
    let best: (Grip & { d: number }) | null = null;
    for (const p of people) {
      const f = s.t < p.t[0] - 0.3 || s.t > p.t[p.t.length - 1] + 0.3 ? null : footAt(p, s.t), at = f && toPitch(cam, f.u, f.v);
      if (!f || !at) continue;
      const no = splitNumber(p.no, s.t, tracks), high = (f.v - s.v) / f.h, metres = spot ? Math.hypot(at[0] - spot[0], at[1] - spot[1]) : Infinity;
      // 舉過頭的只有邊線上擲界外球的人；其他人頭上的球，其實在他後面的地上
      const up = metres > CONTROL, d = !up ? metres : Math.abs(s.u - f.u) * A < 0.3 * f.h && high > 0.35 && high < (at[1] < 0.5 || at[1] > W - 0.5 ? 1.2 : 0.85) ? CONTROL + metres : Infinity;
      if (d < Infinity && (!best || d < best.d) && !skip(no, s.t)) best = { no, at, up, d };
    }
    return best;
  };

  // 1. 切成一段一段：中間斷掉，或方向、速度突然變了
  const cuts = [0];
  const speed = (i: number, j: number): XY => { const dt = spots[j].t - spots[i].t; return [((spots[j].u - spots[i].u) * A) / dt, (spots[j].v - spots[i].v) / dt]; };
  let lastTurn = -1;
  for (let i = 1; i < spots.length; i++) {
    if (spots[i].t - spots[i - 1].t > BREAK) { cuts.push(i); lastTurn = -1; continue; }
    const a = cuts[cuts.length - 1], lo = i - 3, hi = i + 3;
    if (lo < a || hi >= spots.length || spots[hi].t - spots[i].t > BREAK) continue;
    const v0 = speed(lo, i), v1 = speed(i, hi), big = Math.max(Math.hypot(...v0), Math.hypot(...v1), 0.05);
    const turn = Math.hypot(v1[0] - v0[0], v1[1] - v0[1]) / big;
    if (turn < TURN) { lastTurn = -1; continue; }
    if (lastTurn >= 0 && turn > lastTurn && i - cuts[cuts.length - 1] <= 2) { cuts[cuts.length - 1] = i; lastTurn = turn; }     // 轉彎最明顯的那一格
    else if (i - cuts[cuts.length - 1] >= 3) { cuts.push(i); lastTurn = turn; }
  }

  // 1b. 高球：從一個落地點飛到另一個落地點（中間被切斷、有人剛好擋在前面都沒關係）
  type Found = Arc & { from: number; end: number; A: V3; B: V3 };
  const arcs = new Map<number, Found>();
  if (eye) {
    const low = (i: number) => [i - 2, i - 1, i + 1, i + 2].reduce((a, b) => (spots[b] && Math.abs(spots[b].t - spots[i].t) < 0.25 && spots[b].v > spots[a].v ? b : a), i);      // 碰地的那一格在畫面上最低
    const ends = [...new Set([...cuts, ...cuts.map((c) => c - 1), spots.length - 1].filter((c) => c >= 0 && c < spots.length).map(low))].sort((a, b) => a - b), found: Found[] = [];
    /** 這一刻球可能在哪：地上，或旁邊某個人身上（沿著視線走到跟他一樣遠的地方，離地 0.4–1.6 公尺：腳到胸口；更高的常常只是畫面上剛好有人擋在前面，頭球先不算）。 */
    const tipsAt = (s: Spot): V3[] => {
      const g = toPitch(cam, s.u, s.v), d = eye.dir(s.u, s.v), C = eye.at;
      return [...(g ? [[g[0], g[1], 0] as V3] : []), ...people.flatMap((p) => {
        const f = s.t < p.t[0] || s.t > p.t[p.t.length - 1] ? null : footAt(p, s.t), at = f && Math.abs(s.u - f.u) * A < 0.8 * f.h ? toPitch(cam, f.u, f.v) : null;
        if (!at) return [];
        const k = ((at[0] - C[0]) * d[0] + (at[1] - C[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2), q: V3 = [C[0] + d[0] * k, C[1] + d[1] * k, C[2] + d[2] * k];
        return q[2] > 0.4 && q[2] < 1.6 ? [q] : [];
      })];
    };
    const known = new Map<number, V3[]>(), tips = (i: number) => { if (!known.has(i)) known.set(i, tipsAt(spots[i])); return known.get(i)!; };
    for (const a of ends) for (const b of ends) {
      if (b <= a || spots[b].t - spots[a].t > 5) continue;
      const part = spots.slice(a, b + 1);
      if (part.some((s, i) => i && s.t - part[i - 1].t > SKY)) continue;
      const free = fit(eye, part, null, null, true), flies = free !== null && free.chi < 2.5 * part.length;      // 光看軌跡就是一條拋物線：不用放寬
      const roll = tips(a).length + tips(b).length > 2 ? fit(eye, part, null, null, false) : null, plain = roll !== null && roll.chi < 2.5 * part.length;      // 貼著地滾就解釋得通：不要因為旁邊剛好有人，就當成從他身上飛出來
      for (const A of tips(a)) for (const B of tips(b)) {
        if (plain && A[2] + B[2] > 0) continue;
        const arc = arcOf(cam, eye, part, A, B); if (arc && !(arc.side > 1 && flies)) found.push({ ...arc, miss: arc.miss - 0.1 * Number(A[2] > 0) + 0.05 * Number(B[2] > 0), from: a, end: b, A, B });      // 球不會自己飛起來：開頭有人就從他身上飛；落下來多半是落地
      }
    }
    for (const f of found.sort((a, b) => a.miss - b.miss)) if ([...arcs].every(([from, x]) => f.end <= from || f.from >= x.end)) arcs.set(f.from, f);
    const line = [...arcs.values()].sort((a, b) => a.from - b.from);
    for (let i = 0; i + 1 < line.length; i++) {      // 一個接一個的高球：前一個的尾和後一個的頭要是同一個地方
      const a = line[i], b = line[i + 1];
      if (b.from - a.end >= 5 || spots[b.from].t - spots[a.end].t > BREAK) continue;
      const far = (x: Found, y: Found) => Math.hypot(x.B[0] - y.A[0], x.B[1] - y.A[1]), again = (x: Found, A: V3, B: V3): Found => { const f = arcOf(cam, eye, spots.slice(x.from, x.end + 1), A, B); return f ? { ...x, ...f, A, B } : x; };
      const [x, y] = tips(a.end).flatMap((B) => tips(b.from).map((A) => [again(a, a.A, B), again(b, A, b.B)] as const)).concat([[a, b]]).filter(([x]) => x.miss < a.miss + 0.1).sort((p, q) => far(...p) - far(...q))[0];
      if (far(x, y) > 3) { arcs.delete(b.from); line.splice(i + 1, 1); i--; continue; }      // 兩個接不起來：留前一個（要整個拿掉，留著佔位的下面會讀到不存在的那一格）
      line[i] = x; line[i + 1] = y; arcs.set(x.from, x); arcs.set(y.from, y);
    }
    line.slice(1).forEach((b, i) => {      // 落地彈起來、還沒再落地就被踢走：中間那一下也是在空中，照地上算會往外跳好幾公尺再跳回來
      const a = line[i], hop = b.from - a.end >= 5 && spots[b.from].t - spots[a.end].t < 1.5 ? arcOf(cam, eye, spots.slice(a.end, b.from + 1), a.B, b.A, false) : null;
      if (hop) arcs.set(a.end, { ...hop, from: a.end, end: b.from, A: a.B, B: b.A });
    });
    const kept = cuts.filter((c) => ![...arcs].some(([from, x]) => c > from - 3 && c < x.end + 3));
    cuts.splice(0, cuts.length, ...new Set([...kept, 0, ...[...arcs].flatMap(([from, x]) => [from, x.end])].sort((a, b) => a - b)));
  }

  // 2. 切錯的接回去：切點旁邊沒有人碰，兩段合起來也剛好是一條拋物線 → 其實是同一次飛行（段落長，高度才算得準）
  const joinedAt = (i: number) => spots[i].t - spots[i - 1].t <= BREAK;
  if (eye) for (let k = 1; k < cuts.length;) {
    if (arcs.has(cuts[k - 1]) || arcs.has(cuts[k])) { k++; continue; }
    const a = cuts[k - 1], b = cuts[k], c = k + 1 < cuts.length ? (joinedAt(cuts[k + 1]) ? cuts[k + 1] + 1 : cuts[k + 1]) : spots.length;
    const gone = !joinedAt(b), ok = c - a >= 6 && !who(spots[b]) && (!gone || (spots[b].t - spots[b - 1].t <= SKY && b - a >= 3 && c - b >= 3 && !who(spots[b - 1])));
    const [all, roll] = [true, false].map((air) => (ok && (air || gone) ? fit(eye, spots.slice(a, c), who(spots[a]), who(spots[c - 1]), air) : null));
    const clear = !gone || (all && all.sure < SURE && (!roll || roll.chi > all.chi + CLEARLY));      // 中間沒看到的，要更有把握才接
    if (all && clear && all.top > 0.6 && all.top < HIGHEST && all.speed < FASTEST && all.chi < 2.5 * (c - a)) cuts.splice(k, 1); else k++;
  }

  // 3. 每一段算是滾還是飛。突然轉彎但旁邊沒有人 → 只可能是落地彈起來，那一刻一定在地上
  const bounce = (s: Spot): Anchor | null => { const at = toPitch(cam, s.u, s.v); return at && { at, bounce: true }; };
  const flights: Flight[] = [];
  cuts.forEach((from, k) => {
    const next = k + 1 < cuts.length ? cuts[k + 1] : spots.length, joined = next < spots.length && spots[next].t - spots[next - 1].t <= BREAK;
    const arc = arcs.get(from), part = spots.slice(from, joined || arc ? next + 1 : next);
    if (part.length < 2) return;
    const start = who(part[0]), end = who(part[part.length - 1]);
    const before = [...arcs.values()].find((x) => x.end === from)?.B, after = arcs.get(next)?.A;      // 接著高球：從他身上接過來，不要用「投影到地上」的那一點
    const flat = (t: number): V3 => {
      const i = Math.max(1, part.findIndex((s) => s.t >= t)), a = part[i - 1], b = part[i] ?? a, w = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
      const at = toPitch(cam, a.u + (b.u - a.u) * w, a.v + (b.v - a.v) * w) ?? start?.at ?? end?.at ?? [-99, -99], on = before && i === 1 ? { tip: before, far: w } : after && joined && i === part.length - 1 ? { tip: after, far: 1 - w } : null;      // 比地平線還高、又沒有人碰 → 下面會丟掉
      if (on && on.tip[2] > 0) { const g = toPitch(cam, (on.far === w ? b : a).u, (on.far === w ? b : a).v) ?? at; return [0, 1, 2].map((n) => on.tip[n] + ((g[n] ?? RADIUS) - on.tip[n]) * on.far) as V3; }
      return [at[0], at[1], RADIUS];
    };
    let pos = flat, top = 0;
    if (arc) ({ pos, top } = arc);
    else if (eye && part.length >= 5) {
      const down = (i: number) => arcs.has(i) || [...arcs.values()].some((x) => x.end === i);      // 高球的頭尾：一定在地上
      const roll = fit(eye, part, start, end, false);
      const fly = fit(eye, part, down(from) ? bounce(part[0]) : start ?? (from > 0 && joinedAt(from) ? bounce(part[0]) : null), down(next) ? bounce(part[part.length - 1]) : end ?? (joined ? bounce(part[part.length - 1]) : null), true);
      if (fly && fly.top > 0.6 && fly.top < HIGHEST && fly.speed < FASTEST && fly.sure < SURE && (!roll || roll.chi > fly.chi + CLEARLY)) { pos = fly.pos; top = fly.top; }
    }
    const mid = pos((part[0].t + part[part.length - 1].t) / 2);
    const off = Math.max(-mid[0], mid[0] - L, -mid[1], mid[1] - W);
    if (off > (start || end || top > 0 ? OUTSIDE : ALONE)) return;
    flights.push({ from: part[0].t, to: part[part.length - 1].t, spots: part, start, end, pos, top });
  });

  // 4. 碰球：每一段的頭尾在誰旁邊；連續都是同一個人就合成一次（帶球）
  const touches: Touch[] = [];
  const add = (hit: Hit | null, t: number, air: number) => {
    if (!hit) return;
    const last = touches[touches.length - 1];
    if (last && last.no === hit.no && t - last.to <= HOLD) { last.to = t; last.at = hit.at; last.air = air; return; }
    touches.push({ no: hit.no, from: t, to: t, at: hit.at, air });
  };
  for (const f of flights) { add(f.start, f.from, f.top); add(f.end, f.to, 0); }
  const lit = flights.reduce((n, f) => n + f.spots.reduce((m, s, i) => m + (i && s.t - f.spots[i - 1].t <= BREAK ? s.t - f.spots[i - 1].t : 0), 0), 0);
  const close = (spot: XY, t: number) => people.some((p) => {
    const f = t < p.t[0] || t > p.t[p.t.length - 1] ? null : footAt(p, t), at = f && toPitch(cam, f.u, f.v);
    return at !== null && Math.hypot(at[0] - spot[0], at[1] - spot[1]) < CONTROL && !skip(splitNumber(p.no, t, tracks), t);
  });
  return { flights, touches, holds: findHolds(flights, near, W), seen: lit, bends: findBends(flights, close) };
}

/** 球連續在同一個人旁邊至少 KEEP 秒 = 他在控球；只是滾過、飛過他旁邊的不算。中間別人碰一下（BRUSH 秒以內）、幾秒沒看到都還算他的。 */
function findHolds(flights: Flight[], near: (s: Spot) => Grip | null, width: number): Hold[] {
  type Part = { no: number | null; from: number; to: number; hits: Grip[] };
  const parts: Part[] = [];
  const put = (p: Part) => {
    const last = parts.at(-1);
    if (last && last.no === p.no && p.from - last.to <= HOLD) { last.to = p.to; last.hits.push(...p.hits); } else parts.push(p);
  };
  for (const f of flights) for (const s of f.spots) {
    const hit = f.pos(s.t)[2] > OVERHEAD ? null : near(s);
    put({ no: hit?.no ?? null, from: s.t, to: s.t, hits: hit ? [hit] : [] });
  }
  for (const p of parts.splice(0)) if (p.to - p.from > BRUSH) put(p);
  const most = (hits: Grip[], is: (h: Grip) => boolean) => hits.filter(is).length * 2 > hits.length;
  return parts.flatMap((p) => (p.no === null || p.to - p.from < KEEP ? [] : [{ no: p.no, from: p.from, to: p.to, up: most(p.hits, (h) => h.up), out: most(p.hits, (h) => h.at[1] < 0.5 || h.at[1] > width - 0.5) }]));
}

/** 第 t 秒誰在控球；沒有人就 null。 */
/** v3.5 哪一隊有球（到第 until 秒為止）：混戰、看不到球時算給最後控球的那隊；暫停和第一次碰球以前不算（Evan 2026-12-29）。
 *  用「碰球」不用「控住 0.5 秒」：後者在測試片段只抓到一二十次，比例偏很多（82:18，答案 61:39）。
 *  碰了以後 SETTLE 秒內對手又碰到 = 還在混戰，不換邊。shortcut: 兩段片段仍差 7～18%，分隊和找球變準才會好。 */
const SETTLE = 1.5;
export function possession<S extends string>(touches: Pick<Touch, "no" | "from">[], teamOf: (no: number, t: number) => S | null, until: number, stopped: (t: number) => boolean): { now: S | null; secs: Map<S, number> } {
  const hit = touches.flatMap((h) => { const team = h.from <= until ? teamOf(h.no, h.from) : null; return team ? [{ from: h.from, team }] : []; }).sort((a, b) => a.from - b.from);
  const got = hit.filter((h, i) => { for (let j = i + 1; j < hit.length && hit[j].from - h.from < SETTLE; j++) if (hit[j].team !== h.team) return false; return true; });
  const secs = new Map<S, number>();
  got.forEach((h, i) => {
    for (let t = h.from, end = got[i + 1]?.from ?? until; t < end; t += 0.5) if (!stopped(t)) secs.set(h.team, (secs.get(h.team) ?? 0) + Math.min(0.5, end - t));
  });
  return { now: got.at(-1)?.team ?? null, secs };
}

export const holdAt = (play: BallPlay, t: number): Hold | null => play.holds.find((h) => h.from <= t && t <= h.to) ?? null;

/** 第 t 秒球在哪、多高。看不到時：在同一個地方再出現 → 一直停在那裡（stay）；前後都在同一個人旁邊 → 在他腳下（feet）；
 *  很快就接上 → 先留在最後碰到的人腳下（near，大概在他那裡），照平常的球速來得及到下一個看得到的地方時才出發（guess）；都不是就 null。
 *  （有人碰一下換方向的，先看 bends：沿著兩條線走。）
 *  v3.4 以前是整段慢慢滑過去，球還在 A 腳下，圖上就已經往 B 走了（Evan 2026-12-29：球跑在影片前面）。 */
export function ballAt(play: BallPlay, t: number, feet: (no: number, t: number) => XY | null): BallAt | null {
  const { flights } = play, bend = play.bends?.find((x) => x.from < t && t < x.to);
  if (bend) {
    const k = t < bend.mid ? 0 : 1, [t0, t1] = k ? [bend.mid, bend.to] : [bend.from, bend.mid], w = t1 > t0 ? (t - t0) / (t1 - t0) : 0, [m, n] = [bend.at[k], bend.at[k + 1]];
    return { at: [m[0] + (n[0] - m[0]) * w, m[1] + (n[1] - m[1]) * w], z: RADIUS, how: bend.to - bend.from > BREAK ? "guess" : "seen" };
  }
  let lo = 0, hi = flights.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (flights[m].to < t) lo = m + 1; else hi = m; }
  const b = flights[lo], a = flights[lo - 1];
  if (b && t >= b.from) {
    const p = b.pos(t), i = Math.max(1, b.spots.findIndex((s) => s.t >= t)), s0 = b.spots[i - 1], s1 = b.spots[i], w = (t - s0.t) / (s1.t - s0.t);
    if (s1.t - s0.t > BREAK) {      // 在空中不見的那一截：照拋物線算的。畫面上也順著前後的方向接起來，飛出去就停在上緣，不會忽然跳到另一邊
      const gap = s1.t - s0.t, run = (k: "u" | "v", a: Spot | undefined, b: Spot) => (a && a !== b ? (b[k] - a[k]) / (b.t - a.t) : 0) * gap, two = b.spots[i - 3] ?? b.spots[0], six = b.spots[i + 2] ?? b.spots[b.spots.length - 1];
      if (s0.v + run("v", two, s0) > 0 || (s1 !== six && s1.v - ((six.v - s1.v) / (six.t - s1.t)) * gap > 0)) return { at: [p[0], p[1]], z: p[2], how: "guess" };      // 不是從上面飛出去的：不知道在畫面哪裡
      const [px, py] = (["u", "v"] as const).map((k) => s0[k] * (2 * w ** 3 - 3 * w * w + 1) + run(k, two, s0) * (w ** 3 - 2 * w * w + w) + s1[k] * (3 * w * w - 2 * w ** 3) + (s1 === six ? 0 : ((six[k] - s1[k]) / (six.t - s1.t)) * gap) * (w ** 3 - w * w));
      return { at: [p[0], p[1]], z: p[2], how: "guess", px: { u: px, v: Math.max(0, py) } };
    }
    return { at: [p[0], p[1]], z: p[2], how: "seen", px: { u: s0.u + (s1.u - s0.u) * w, v: s0.v + (s1.v - s0.v) * w } };
  }
  if (!a || !b) return null;
  const gap = b.from - a.to, p = a.pos(a.to), q = b.pos(b.from), apart = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const hold = a.end && b.start && a.end.no === b.start.no ? a.end.no : null;
  const same = apart <= STILL && gap <= STILL_FOR;
  if (hold !== null && gap <= HOLD) {
    const at = feet(hold, t);
    if (at && !(same && Math.hypot(at[0] - p[0], at[1] - p[1]) > STILL)) return { at, z: RADIUS, how: "feet", no: hold };      // 人走開了、球在原地再出現 = 球沒有跟著他走
  }
  if (same) { const s = a.spots.at(-1); return { at: [p[0], p[1]], z: RADIUS, how: "stay", px: s && { u: s.u, v: s.v } }; }
  if (gap > 1.5) return null;
  const w = (t - a.to) / gap;
  if (apart > FASTEST * gap + 3) return null;
  const from = a.end && feet(a.end.no, t);
  if (from) {
    const need = Math.min(gap, Math.hypot(q[0] - from[0], q[1] - from[1]) / KICK), late = need > 0 ? Math.max(0, 1 - (b.from - t) / need) : 0;
    if (late === 0) return { at: from, z: RADIUS, how: "near", no: a.end!.no };
    return { at: [from[0] + (q[0] - from[0]) * late, from[1] + (q[1] - from[1]) * late], z: RADIUS + (q[2] - RADIUS) * late, how: "guess" };
  }
  return { at: [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w], z: p[2] + (q[2] - p[2]) * w, how: "guess" };
}

/** 到第 t 秒為止，最近 n 次碰球（舊的在前面）。超過 window 秒以前的不算。 */
export const lastTouches = (play: BallPlay, t: number, n = 5, window = 20): Touch[] =>
  play.touches.filter((x) => x.from <= t && t - x.to <= window).slice(-n);



/** v3.5 可能的傳球、丟球、射門。只是「建議」：量過（docs/V3_5_PLAN.md）次數不夠準，要球隊管理員確認才能算數。 */
export type Suggestion<S extends string = "A" | "B"> = { t: number; kind: "pass" | "lost" | "shot"; no: number; to?: number; team: S };
const FLICK = 1, MOVED = 2, WAIT = 8;                       // 秒、公尺、秒
const SHOT_SPEED = 14, SHOT_RANGE = 35, SHOT_WIDE = 10;     // 公尺/秒；離底線；偏出門柱（放寬：寧可多問，不要漏）

export function suggestEvents<S extends string>(play: BallPlay, teamOf: (no: number, t: number) => S | null, size: Camera["size"]): Suggestion<S>[] {
  const out: Suggestion<S>[] = [];
  const hits = play.touches.flatMap((x) => { const team = teamOf(x.no, x.from); return team ? [{ ...x, team }] : []; });
  for (let i = 1; i + 1 < hits.length; ) {      // A→B→A 很快又回來：多半只是球從 B 旁邊經過
    const [a, b, c] = [hits[i - 1], hits[i], hits[i + 1]];
    if (a.no === c.no && b.no !== a.no && c.from - a.to < FLICK) hits.splice(i, 2); else i++;
  }
  hits.slice(1).forEach((b, i) => {
    const a = hits[i];
    if (a.no === b.no || b.from - a.to > WAIT) return;
    const moved = play.flights.some((f) => {
      if (f.from >= b.from + 0.5 || f.to <= a.to - 0.5) return false;
      const s = f.pos(Math.max(f.from, a.to - 0.2)), e = f.pos(Math.min(f.to, b.from + 0.2));
      return Math.hypot(e[0] - s[0], e[1] - s[1]) >= MOVED;
    });
    if (moved) out.push({ t: a.to, kind: a.team === b.team ? "pass" : "lost", no: a.no, to: b.no, team: a.team });
  });
  let last = -Infinity;
  for (const f of play.flights) {
    const dt = Math.min(f.to - f.from, 0.6);
    if (!f.start || f.to - f.from < 0.2 || f.from - last < 2) continue;
    const a = f.pos(f.from), b = f.pos(f.from + dt), vx = (b[0] - a[0]) / dt, vy = (b[1] - a[1]) / dt;
    if (!vx || Math.hypot(vx, vy) < SHOT_SPEED) continue;
    const goal = vx > 0 ? size.length : 0, team = teamOf(f.start.no, f.from);
    if (team && Math.abs(goal - a[0]) <= SHOT_RANGE && (goal - a[0]) / vx > 0 && Math.abs(a[1] + (vy * (goal - a[0])) / vx - size.width / 2) <= 3.66 + SHOT_WIDE) {
      out.push({ t: f.from, kind: "shot", no: f.start.no, team });
      last = f.from;
    }
  }
  return out.sort((x, y) => x.t - y.t);
}
