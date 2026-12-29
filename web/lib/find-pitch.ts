// 自動找場地線（v3.4，Evan 2026-12-29）：不用訓練模型。先在畫面上找「比兩旁草地白的細線」，
// 再撒很多種鏡頭位置，看哪一種把球場的線畫上去剛好蓋住最多白線，最後慢慢修準。
// 純計算（node --test 可以直接測）；找到的是「點好的點」，跟手動點的一樣可以檢查、可以改。
import { FULL_SIZE, LANDMARKS, pitchLines, toFrame, type Camera, type Click, type LensKind, type Size, type XY } from "./pitch.ts";

export type Picture = { data: Uint8ClampedArray; width: number; height: number };
export type Found = { clicks: Click[]; camera: Camera; /** 畫上去的線有幾成真的壓在白線上 */ share: number; score: number };

const BINS = 4, CAP = 40;                 // 線的方向分 4 種（橫、右下斜、直、左下斜）；離白線最遠算到幾個像素
const DIRS: XY[] = [[0, 1], [-0.7071, 0.7071], [1, 0], [0.7071, 0.7071]];      // 跟線垂直的方向：往這兩邊看是不是草地

/** 每個方向一張「離最近的白線幾個像素」的圖。 */
function whiteLines({ data, width: W, height: H }: Picture): { near: Uint8Array[]; count: number; W: number; H: number; grass: (u: number, v: number) => boolean; field: number } {
  const n = W * H, light = new Float32Array(n), green = new Float32Array(n);
  for (let i = 0; i < n; i++) { const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]; light[i] = 0.3 * r + 0.59 * g + 0.11 * b; green[i] = g - (r + b) / 2; }
  // 草地在哪：切成小格，一格裡大多是綠的才算；只留最大的一片（場邊的網子、綠色的牆不算）
  const C = 128, R = Math.max(32, Math.round((C * H) / W)), lawn = new Uint8Array(C * R);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    let g = 0, all = 0;
    for (let y = Math.floor((r * H) / R); y < Math.floor(((r + 1) * H) / R); y += 3) for (let x = Math.floor((c * W) / C); x < Math.floor(((c + 1) * W) / C); x += 3) { all++; if (green[y * W + x] > 6) g++; }
    if (g > all * 0.55) { lawn[r * C + c] = 1; }
  }
  let field = 0, keep = new Uint8Array(C * R);
  for (let start = 0; start < lawn.length; start++) {
    if (lawn[start] !== 1) continue;
    const part = [start]; lawn[start] = 2;
    for (let k = 0; k < part.length; k++) { const c = part[k] % C, r = (part[k] - c) / C; for (const [x, y] of [[c - 1, r], [c + 1, r], [c, r - 1], [c, r + 1]]) if (x >= 0 && x < C && y >= 0 && y < R && lawn[y * C + x] === 1) { lawn[y * C + x] = 2; part.push(y * C + x); } }
    if (part.length > field) { field = part.length; keep = new Uint8Array(C * R); for (const p of part) keep[p] = 1; }
  }
  const near = DIRS.map(() => new Uint8Array(n).fill(CAP));
  let count = 0;
  for (let y = 8; y < H - 8; y++) for (let x = 8; x < W - 8; x++) {
    if (!keep[Math.floor((y * R) / H) * C + Math.floor((x * C) / W)]) continue;
    const i = y * W + x;
    if (data[i * 4] > data[i * 4 + 1] + 8) continue;      // 偏紅的不是白線（場邊的磚、跑道）
    let best = 0, bin = -1;
    for (let k = 0; k < BINS; k++) for (const d of [2, 4, 7]) {
      const dx = Math.round(DIRS[k][0] * d), dy = Math.round(DIRS[k][1] * d), a = i + dy * W + dx, b = i - dy * W - dx;
      if (green[a] < 4 || green[b] < 4 || Math.abs(light[a] - light[b]) > 30) continue;      // 兩邊都要是草地、差不多亮
      const v = Math.min(light[i] - light[a], light[i] - light[b]), pale = Math.min(green[a], green[b]) - green[i];
      if (v > 7 && pale > 3 && v > best) { best = v; bin = k; }
    }
    if (bin >= 0) { near[bin][i] = 0; count++; }
  }
  for (const m of near) spread(m, W, H);
  // 差一格方向的也算（遠邊線的方向很難分得準），但算遠一點
  const out = near.map((m, k) => { const l = near[(k + 1) % BINS], r = near[(k + BINS - 1) % BINS], o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = Math.min(m[i], l[i] + 1, r[i] + 1); return o; });
  const grass = (u: number, v: number) => u >= 0 && u < 1 && v >= 0 && v < 1 && keep[Math.floor(v * R) * C + Math.floor(u * C)] === 1;
  return { near: out, count, W, H, grass, field: field / (C * R) };
}

/** 距離圖：從左上掃一次、右下掃一次。 */
function spread(m: Uint8Array, W: number, H: number): void {
  for (let y = 1; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; m[i] = Math.min(m[i], m[i - 1] + 1, m[i - W] + 1, m[i - W - 1] + 1.4, m[i - W + 1] + 1.4); }
  for (let y = H - 2; y >= 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; m[i] = Math.min(m[i], m[i + 1] + 1, m[i + W] + 1, m[i + W - 1] + 1.4, m[i + W + 1] + 1.4); }
}

/** 鏡頭：站在哪（公尺，z = 離地）、往哪看（左右、上下、歪幾度）、鏡頭參數。 */
type Pose = [cx: number, cy: number, cz: number, yaw: number, tilt: number, roll: number, p0: number, p1: number];
const STEP: Pose = [6, 4, 2, 0.08, 0.05, 0.02, 0.1, 0.05];

export function poseCamera(kind: LensKind, q: Pose, aspect: number, size: Size): Camera {
  const [cx, cy, cz, yaw, tilt, roll, p0, p1] = q, k = size.length / 2;
  const cw = Math.cos(yaw), sw = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt), cr = Math.cos(roll), sr = Math.sin(roll);
  const fwd = [sw * ct, cw * ct, -st], right = [cw, -sw, 0], down = [-sw * st, -cw * st, -ct];
  const zoom = kind === "lens" ? p1 : 1;            // 一般鏡頭：p1 當焦距（半個畫面寬的幾倍）
  const rows = [right.map((v, i) => (v * cr + down[i] * sr) * zoom), right.map((v, i) => (-v * sr + down[i] * cr) * zoom), fwd];
  const hInv = rows.flatMap((r) => [r[0] * k, r[1] * k, r[0] * (k - cx) + r[1] * (size.width / 2 - cy) - r[2] * cz]);
  return { kind, p: kind === "lens" ? [p0, 0] : [p0, p1], h: [], hInv, aspect, size };
}

/** 球場的線切成小段：每段的中點和下一點（算方向和長度）。 */
function samples(size: Size, step: number): [XY, XY][] {
  const arc = (x: number, way: number): XY[] => Array.from({ length: 13 }, (_, i) => { const t = ((i - 6) / 6) * 0.925; return [x + way * 9.15 * Math.cos(t), size.width / 2 + 9.15 * Math.sin(t)]; });      // 禁區外的弧線（球場圖上沒有畫）
  return [...pitchLines(size, step), arc(11, 1), arc(size.length - 11, -1)].flatMap((l) => l.slice(1).map((b, i) => [l[i], b] as [XY, XY])).filter(([a, b]) => a[0] !== b[0] || a[1] !== b[1]);
}

type Lines = ReturnType<typeof whiteLines>;
/** 這個鏡頭畫出來的線壓到多少白線：每一段照畫面上的長度算，壓到加分、沒壓到扣分。 */
function rate(cam: Camera, segs: [XY, XY][], { near, W, H, grass }: Lines, soft: number): { score: number; share: number } {
  let score = 0, on = 0, all = 0;
  for (const [a, b] of segs) {
    const p = toFrame(cam, a[0], a[1]), q = toFrame(cam, b[0], b[1]);
    if (!p || !q) continue;
    const x = ((p[0] + q[0]) / 2) * W, y = ((p[1] + q[1]) / 2) * H, dx = (q[0] - p[0]) * W, dy = (q[1] - p[1]) * H, len = Math.min(60, Math.hypot(dx, dy));
    if (!(x >= 0 && x < W && y >= 0 && y < H)) continue;
    const bin = ((Math.round((Math.atan2(dy, dx) / Math.PI) * BINS) % BINS) + BINS) % BINS, d = near[bin][(y | 0) * W + (x | 0)];
    const hit = grass(x / W, y / H) || soft > 6 ? Math.exp((-d * d) / (2 * soft * soft)) : 0, w = Math.sqrt(len);      // 遠的線在畫面上很短，不要被近的蓋過去
    score += w * (hit - 0.35); on += hit * w; all += w;
  }
  return { score, share: all ? on / all : 0 };
}

/** 球場要蓋在草地上，而且要蓋住大半片草地：不然縮成一小塊、壓在場邊的字上面分數也很高。回傳 0–1。 */
function onGrass(cam: Camera, { grass, field }: Lines): number {
  let green = 0, seen = 0, area = 0;
  const grid: (XY | null)[][] = [];
  for (let i = 0; i <= 10; i++) { grid.push([]); for (let j = 0; j <= 7; j++) {
    const f = toFrame(cam, (cam.size.length * i) / 10, (cam.size.width * j) / 7), at = f && f[0] >= 0 && f[0] < 1 && f[1] >= 0 && f[1] < 1 ? f : null;
    grid[i].push(at);
    if (at) { seen++; if (grass(at[0], at[1])) green++; }
  } }
  if (seen < 12) return 0;
  for (let i = 0; i < 10; i++) for (let j = 0; j < 7; j++) {
    const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
    if (a && b && c && d) area += Math.abs((c[0] - a[0]) * (d[1] - b[1]) - (d[0] - b[0]) * (c[1] - a[1])) / 2;
  }
  // 遠邊線再往上一點通常就不是草地了：上面還有一大片草地 = 遠邊線畫得太近
  const far = grid.flatMap((g) => g[7] ?? []), above = grid.filter((g) => g[7] && grass(g[7][0], g[7][1] - 0.035)).length;
  return (far.length ? 1 - (0.6 * above) / (far.length / 2) : 0.7) * Math.min(1, green / seen / 0.85) * Math.min(1, area / (0.55 * field));
}

/** 固定的亂數：同一張圖每次找到的都一樣。 */
function dice(seed: number): () => number {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 把線吸到白線上：每一小段往兩旁找最近的白線，一次調整全部的數字（高斯－牛頓法），找的範圍越來越窄。 */
function snap(from: number[], camOf: (q: number[]) => Camera, STEP: number[], segs: [XY, XY][], { near, W, H }: Lines, reaches: number[]): number[] {
  let q = [...from];
  const free = from.length;
  for (const reach of reaches) {
    const cam = camOf(q), moved = STEP.map((d, k) => { const p = [...q]; p[k] += d * 0.01; return camOf(p); });
    const A = Array.from({ length: free }, () => new Array<number>(free + 1).fill(0));
    let used = 0;
    for (const [a, b] of segs) {
      const p = toFrame(cam, a[0], a[1]), r = toFrame(cam, b[0], b[1]);
      if (!p || !r) continue;
      const dx = (r[0] - p[0]) * W, dy = (r[1] - p[1]) * H, len = Math.hypot(dx, dy), x = ((p[0] + r[0]) / 2) * W, y = ((p[1] + r[1]) / 2) * H;
      if (len < 0.3 || !(x > 1 && x < W - 1 && y > 1 && y < H - 1)) continue;
      const nx = -dy / len, ny = dx / len, map = near[((Math.round((Math.atan2(dy, dx) / Math.PI) * BINS) % BINS) + BINS) % BINS];
      let off = NaN;
      for (let d = 0; d <= reach && Number.isNaN(off); d += 0.5) for (const e of [d, -d]) {
        const X = Math.round(x + nx * e), Y = Math.round(y + ny * e);
        if (X >= 0 && X < W && Y >= 0 && Y < H && map[Y * W + X] < 1) { off = e; break; }
      }
      if (Number.isNaN(off)) continue;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, m0 = toFrame(cam, mx, my);
      if (!m0) continue;
      const J = moved.map((c, k) => { const m = toFrame(c, mx, my); return m ? ((m[0] - m0[0]) * W * nx + (m[1] - m0[1]) * H * ny) / 0.01 : 0; });
      const w = Math.sqrt(Math.min(60, len)) / (1 + (off / (reach * 0.4)) ** 2);
      for (let i = 0; i < free; i++) { for (let j = 0; j < free; j++) A[i][j] += w * J[i] * J[j]; A[i][free] += w * J[i] * off; }
      used++;
    }
    if (used < 30) return from;
    for (let i = 0; i < free; i++) A[i][i] += 1e-3 * A[i][i] + 0.5;
    const step = solve(A);
    if (!step) break;
    q = q.map((v, k) => v + STEP[k] * Math.max(-1.5, Math.min(1.5, step[k])));
  }
  return q;
}

/** 解一次方程式（高斯消去法），最後一欄是答案那邊。 */
function solve(A: number[][]): number[] | null {
  const n = A.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}

/** 一次算完（測試用）。 */
export function findPitch(...args: Parameters<typeof search>): Found | null {
  const run = search(...args);
  for (;;) { const r = run.next(); if (r.done) return r.value; }
}

/** 一段一段算，中間讓畫面動一下（一次約 6 秒，一口氣算完網頁會卡住）。gone() = 使用者離開了就停。 */
export async function findPitchGently(pic: Picture, size: Size, gone: () => boolean): Promise<Found | null> {
  let best: Found | null = null;
  for (let seed = 7; seed < 10; seed++) {            // 偶爾會卡在錯的地方（6 次裡約 1 次）：沒把握就換一組亂數再找，最多 3 次
    const run = search(pic, size, 30000, 200, seed);
    for (let began = performance.now(); ;) {
      if (gone()) return null;
      const r = run.next();
      if (r.done) { if (!r.value) return best; if (!best || r.value.score > best.score) best = r.value; break; }
      if (performance.now() - began > 24) { await new Promise((ok) => setTimeout(ok, 0)); began = performance.now(); }
    }
    if (best.share >= SURE) break;
  }
  return best;
}

/** 多有把握：畫上去的線有幾成壓在白線上（118577：對的 0.55 以上，錯的 0.51 以下）。 */
export const SURE = 0.55, MAYBE = 0.5;

function* search(pic: Picture, size: Size = FULL_SIZE, tries = 30000, hops = 200, seed = 7, sharp = 3): Generator<void, Found | null> {
  const lines = whiteLines(pic), aspect = pic.width / pic.height, unit = pic.width / 1600;
  if (lines.count < 200) return null;
  const rand = dice(seed), between = (a: number, b: number) => a + (b - a) * rand(), rough = samples(size, 6), mid = samples(size, 3), fine = samples(size, 1.5);
  type Try = { kind: LensKind; q: Pose; s: number };
  const best: Try[] = [];
  const note = (t: Try, keep: number) => { if (best.length < keep || t.s > best[best.length - 1].s) { best.push(t); best.sort((a, b) => b.s - a.s); if (best.length > keep) best.pop(); } };
  yield;
  for (let i = 0; i < tries; i++) {
    if (i % 200 === 0) yield;
    const kind: LensKind = aspect > 2.2 || i % 2 ? "sweep" : "lens", tilt = between(0.02, 0.55);
    const q: Pose = [between(30, 75), between(-32, -2), between(3, 20), between(-0.3, 0.3), tilt, between(-0.06, 0.06),
      kind === "lens" ? between(-0.25, 0.05) : aspect > 2.2 ? between(0.8, 1.6) : between(0.4, 1), kind === "lens" ? between(0.6, 1.8) : between(-0.2, 0.2)];
    const cam = poseCamera(kind, q, aspect, size), ok = onGrass(cam, lines);
    if (ok > 0.45) note({ kind, q, s: rate(cam, rough, lines, 14 * unit).score * ok }, 60);
  }
  const mark = (t: Try, segs: [XY, XY][], soft: number) => { const cam = poseCamera(t.kind, t.q, aspect, size), r = rate(cam, segs, lines, soft).score; return r > 0 ? r * onGrass(cam, lines) : r; };
  /** 往上爬：每次隨便動幾個數字，變好就留下。 */
  const climb = (t: Try, soft: number, reach: number, rounds: number, segs: [XY, XY][]): Try => {
    let cur = { ...t, s: mark(t, segs, soft) }, r = reach;
    for (let i = 0; i < rounds; i++) {
      const q = cur.q.map((v, k) => (rand() < 0.5 ? v + STEP[k] * r * (rand() + rand() + rand() - 1.5) : v)) as Pose;
      if (q[2] < 1.5) continue;
      const s = mark({ ...cur, q }, segs, soft);
      if (s > cur.s) cur = { ...cur, q, s }; else r = Math.max(reach / 60, r * 0.997);
    }
    return cur;
  };
  const pull = (kind: LensKind, q: Pose) => snap(q, (v) => poseCamera(kind, v as Pose, aspect, size), STEP, mid, lines, [28, 28, 22, 18, 14, 12, 9, 7, 6, 5, 4, 4, 3, 3].map((r) => r * unit)) as Pose;
  let pool: Try[] = [];
  for (const t of best) { pool.push(climb(t, 14 * unit, 1, 250, rough)); yield; }
  pool = pool.sort((a, b) => b.s - a.s).slice(0, 24);
  const next: Try[] = [];
  for (const t of pool) { next.push(climb(t, 9 * unit, 0.6, 400, rough)); yield; }
  pool = next.sort((a, b) => b.s - a.s).slice(0, 12);
  pool = pool.map((t) => ({ ...t, q: pull(t.kind, t.q) })).map((t) => ({ ...t, s: mark(t, fine, sharp * unit) }));
  pool = pool.sort((a, b) => b.s - a.s).slice(0, 5);
  // 近的線先對上、遠的還差一點：晃一下再吸一次，變好就換成新的
  for (let i = 0; i < hops; i++) {
    yield;
    const k = i < hops * 0.6 ? i % pool.length : 0, t = pool[k], big = i % 3 === 0 ? 1.6 : i % 3 === 1 ? 0.8 : 0.3;
    const q = pull(t.kind, t.q.map((v, j) => v + STEP[j] * big * (rand() + rand() - 1)) as Pose), n = { ...t, q, s: 0 };
    n.s = mark(n, fine, sharp * unit);
    if (n.s > t.s) pool[k] = n;
    if (i === Math.floor(hops * 0.6)) pool.sort((a, b) => b.s - a.s);
  }
  const top = pool.sort((a, b) => b.s - a.s)[0];
  // 接起來的全景跟真的鏡頭差一點點：最後放開 3×3 矩陣，再吸近一點
  const base = poseCamera(top.kind, top.q, aspect, size), bend = (e: number[]): Camera => {
    const m = [1 + e[0], e[1], e[2], e[3], 1 + e[4], e[5], e[6], e[7], 1], b = base.hInv;
    return { ...base, p: [base.p[0] + e[8], base.p[1] + (base.kind === "sweep" ? e[9] : 0)], hInv: [0, 3, 6].flatMap((i) => [0, 1, 2].map((j) => b[i] * m[j] + b[i + 1] * m[j + 3] + b[i + 2] * m[j + 6])) };
  };
  const loose = [0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.05, 0.03], worth = (e: number[]) => { const cam = bend(e); return rate(cam, fine, lines, sharp * unit).score * onGrass(cam, lines); };
  let e = new Array<number>(10).fill(0), most = worth(e);
  for (let i = 0; i < hops; i++) {
    yield;
    const big = i === 0 ? 0 : [1.5, 0.7, 0.3, 0.1][i % 4], n = snap(e.map((v, k) => v + loose[k] * big * (rand() + rand() - 1)), bend, loose, i % 8 ? mid : fine, lines, [14, 12, 10, 8, 6, 5, 4, 3, 3, 3].map((r) => r * unit)), w = worth(n);
    if (w > most) { most = w; e = n; }
  }
  const camera = bend(e), { share, score } = rate(camera, fine, lines, 3 * unit);
  const clicks = LANDMARKS.flatMap((l) => { const f = toFrame(camera, ...l.at(size)); return f && f[0] >= 0 && f[0] <= 1 && f[1] >= 0 && f[1] <= 1 ? [{ id: l.id, u: f[0], v: f[1] }] : []; });
  return clicks.length >= 6 ? { clicks, camera, share, score } : null;
}
