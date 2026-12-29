// v3.2 場地校正：在影片畫面上點幾個「場地上認得出來的點」，算出「畫面位置 ↔ 球場公尺」的換算（純計算，不 import React）。
//
// 白話：每個畫面上的點，對鏡頭來說都是一條「往外看的視線」。先把畫面位置變成視線（鏡頭模型），
// 再用一個 3×3 矩陣（單應矩陣）算那條視線打到地面的哪裡。
// 兩種鏡頭模型都試，留一個點當考題輪流考（leave-one-out），考得比較準的那個贏：
//   lens  = 一般相機、手機：直線幾乎是直的，加一個桶狀變形 k
//   sweep = 接起來的超寬全景（SoccerTrack 那種彎彎的畫面）：左右是角度，不是距離
//
// 球場座標：公尺，x 0～長（左 → 右），y 0～寬（靠鏡頭的邊線 = 0，遠的邊線 = 寬）。畫圖時 y 要反過來（寬 − y）。

export type Size = { length: number; width: number };
export const FULL_SIZE: Size = { length: 105, width: 68 };
export type XY = [number, number];

/** 場地上認得出來的點。near = 靠鏡頭那一邊。 */
export type Landmark = { id: string; name: string; at: (s: Size) => XY; main?: boolean };

const PA_DEEP = 16.5, PA_HALF = 20.16, GA_DEEP = 5.5, GA_HALF = 9.16, CIRCLE = 9.15;
const mid = (s: Size) => s.width / 2;

export const LANDMARKS: Landmark[] = [
  { id: "nl", name: "左邊、靠鏡頭的角球點", at: () => [0, 0], main: true },
  { id: "fl", name: "左邊、遠的角球點", at: (s) => [0, s.width], main: true },
  { id: "hf", name: "中線和遠的邊線交點", at: (s) => [s.length / 2, s.width], main: true },
  { id: "fr", name: "右邊、遠的角球點", at: (s) => [s.length, s.width], main: true },
  { id: "nr", name: "右邊、靠鏡頭的角球點", at: (s) => [s.length, 0], main: true },
  { id: "hn", name: "中線和靠鏡頭的邊線交點", at: (s) => [s.length / 2, 0], main: true },
  { id: "lpn", name: "左邊禁區的角（靠鏡頭）", at: (s) => [PA_DEEP, mid(s) - PA_HALF], main: true },
  { id: "lpf", name: "左邊禁區的角（遠的）", at: (s) => [PA_DEEP, mid(s) + PA_HALF], main: true },
  { id: "rpf", name: "右邊禁區的角（遠的）", at: (s) => [s.length - PA_DEEP, mid(s) + PA_HALF], main: true },
  { id: "rpn", name: "右邊禁區的角（靠鏡頭）", at: (s) => [s.length - PA_DEEP, mid(s) - PA_HALF], main: true },
  { id: "cf", name: "中圈和中線交點（遠的）", at: (s) => [s.length / 2, mid(s) + CIRCLE], main: true },
  { id: "cn", name: "中圈和中線交點（靠鏡頭）", at: (s) => [s.length / 2, mid(s) - CIRCLE], main: true },
  { id: "lpn0", name: "左邊禁區線和底線交點（靠鏡頭）", at: (s) => [0, mid(s) - PA_HALF] },
  { id: "lpf0", name: "左邊禁區線和底線交點（遠的）", at: (s) => [0, mid(s) + PA_HALF] },
  { id: "rpn0", name: "右邊禁區線和底線交點（靠鏡頭）", at: (s) => [s.length, mid(s) - PA_HALF] },
  { id: "rpf0", name: "右邊禁區線和底線交點（遠的）", at: (s) => [s.length, mid(s) + PA_HALF] },
  { id: "lgn", name: "左邊球門區的角（靠鏡頭）", at: (s) => [GA_DEEP, mid(s) - GA_HALF] },
  { id: "lgf", name: "左邊球門區的角（遠的）", at: (s) => [GA_DEEP, mid(s) + GA_HALF] },
  { id: "rgn", name: "右邊球門區的角（靠鏡頭）", at: (s) => [s.length - GA_DEEP, mid(s) - GA_HALF] },
  { id: "rgf", name: "右邊球門區的角（遠的）", at: (s) => [s.length - GA_DEEP, mid(s) + GA_HALF] },
];

/** 球場的線（公尺），一條線切成很多小段：鏡頭會把直線變彎，要一段一段畫。 */
export function pitchLines(s: Size, step = 2): XY[][] {
  const seg = (a: XY, b: XY): XY[] => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  };
  const L = s.length, W = s.width, m = mid(s);
  const box = (x0: number, x1: number, h: number): XY[] => [...seg([x0, m - h], [x1, m - h]), ...seg([x1, m - h], [x1, m + h]), ...seg([x1, m + h], [x0, m + h])];
  const circle: XY[] = Array.from({ length: 49 }, (_, i) => [L / 2 + CIRCLE * Math.cos((i * Math.PI) / 24), m + CIRCLE * Math.sin((i * Math.PI) / 24)]);
  return [
    [...seg([0, 0], [L, 0]), ...seg([L, 0], [L, W]), ...seg([L, W], [0, W]), ...seg([0, W], [0, 0])],
    seg([L / 2, 0], [L / 2, W]), circle,
    box(0, PA_DEEP, PA_HALF), box(L, L - PA_DEEP, PA_HALF), box(0, GA_DEEP, GA_HALF), box(L, L - GA_DEEP, GA_HALF),
  ];
}

/** 格線的位置：把場上本來就有的線（禁區、球門區）延長到整個球場，中線兩邊再各補一條（Evan 2026-12-29：要對齊原本的線）。
 *  x = 從左邊底線、y = 從靠鏡頭的邊線算起的公尺；中線本來就畫了，不重複。 */
export function gridMarks(s: Size): { x: number[]; y: number[] } {
  const m = mid(s), between = (PA_DEEP + s.length / 2) / 2;
  return { x: [PA_DEEP, between, s.length - between, s.length - PA_DEEP], y: [m - PA_HALF, m - GA_HALF, m + GA_HALF, m + PA_HALF] };
}

/** 格線，跟 pitchLines 一樣切成小段。 */
export function gridLines(s: Size, step = 2): XY[][] {
  const line = (n: number, at: (k: number) => XY) => Array.from({ length: Math.ceil(n / step) + 1 }, (_, i) => at(Math.min(n, i * step)));
  const { x, y } = gridMarks(s);
  return [...x.map((v) => line(s.width, (k) => [v, k])), ...y.map((v) => line(s.length, (k) => [k, v]))];
}

// ---------- 鏡頭模型 ----------

type V3 = [number, number, number];
export type LensKind = "lens" | "sweep";
export type Camera = { kind: LensKind; p: [number, number]; h: number[]; hInv: number[]; aspect: number; size: Size };

/** 畫面位置（0–1）→ 視線方向。a = 高 ÷ 寬。 */
function ray(kind: LensKind, p: readonly [number, number], a: number, u: number, v: number): V3 {
  const x = 2 * u - 1, y = (2 * v - 1) * a;
  if (kind === "lens") return [x, y, 1 + p[0] * (x * x + y * y)];
  const t = x * p[0], f = y * p[0] + p[1];
  return [Math.sin(t) * Math.cos(f), Math.sin(f), Math.cos(t) * Math.cos(f)];
}

/** 視線方向 → 畫面位置；看不到的方向回傳 null。 */
function unray(kind: LensKind, p: readonly [number, number], a: number, r: V3): XY | null {
  let x: number, y: number;
  if (kind === "lens") {
    if (r[2] <= 1e-9) return null;
    const X = r[0] / r[2], Y = r[1] / r[2], k = p[0], R2 = X * X + Y * Y;
    // x = X·(1 + k·r²)，r = R·(1 + k·r²)：二次方程式，取接近 R 的那個根
    let s = 1;
    if (Math.abs(k) * R2 > 1e-12) {
      const disc = 1 - 4 * k * R2;
      if (disc < 0) return null;
      const r2 = (1 - Math.sqrt(disc)) / (2 * k * Math.sqrt(R2));
      s = r2 / Math.sqrt(R2);
    }
    x = X * s; y = Y * s;
  } else {
    const t = Math.atan2(r[0], r[2]), f = Math.atan2(r[1], Math.hypot(r[0], r[2]));
    x = t / p[0]; y = (f - p[1]) / p[0];
  }
  return [(x + 1) / 2, (y / a + 1) / 2];
}

// ---------- 矩陣 ----------

const mul = (m: number[], r: V3): V3 => [
  m[0] * r[0] + m[1] * r[1] + m[2] * r[2], m[3] * r[0] + m[4] * r[1] + m[5] * r[2], m[6] * r[0] + m[7] * r[1] + m[8] * r[2]];

function invert(m: number[]): number[] | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-14) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}

/** 對稱矩陣最小特徵值的向量：Jacobi 旋轉（9×9，幾輪就收斂）。 */
function smallestEigenvector(M: number[][]): number[] {
  const n = M.length, A = M.map((r) => [...r]);
  const V: number[][] = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 30; sweep++) {
    let off = 0, diag = 0;
    for (let i = 0; i < n; i++) { diag += A[i][i] ** 2; for (let j = i + 1; j < n; j++) off += A[i][j] ** 2; }
    if (off <= 1e-26 * diag) break;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      if (A[p][q] === 0) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - s * b; A[k][q] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - s * b; A[q][k] = s * a + c * b; }
      for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - s * b; V[k][q] = s * a + c * b; }
    }
  }
  let best = 0;
  for (let i = 1; i < n; i++) if (A[i][i] < A[best][best]) best = i;
  return V.map((r) => r[best]);
}

// ---------- 校正 ----------

/** 使用者點的一個點：場地上哪裡（landmark id）＋畫面位置（0–1）。 */
export type Click = { id: string; u: number; v: number };
export const MIN_CLICKS = 6;

type Pair = { u: number; v: number; X: number; Y: number };   // X、Y 是公尺

const metres = (m: number[], r: V3, s: Size): XY | null => {
  const q = mul(m, r);
  if (Math.abs(q[2]) < 1e-12) return null;
  const k = s.length / 2;
  return [(q[0] / q[2]) * k + k, (q[1] / q[2]) * k + s.width / 2];
};

/** 固定鏡頭參數，解 3×3 矩陣（最小平方）。 */
function solveH(kind: LensKind, p: [number, number], a: number, pts: Pair[], s: Size): number[] {
  const M = Array.from({ length: 9 }, () => new Array<number>(9).fill(0)), k = s.length / 2;
  for (const pt of pts) {
    const r = ray(kind, p, a, pt.u, pt.v), X = (pt.X - k) / k, Y = (pt.Y - s.width / 2) / k;
    for (const row of [[...r, 0, 0, 0, -X * r[0], -X * r[1], -X * r[2]], [0, 0, 0, ...r, -Y * r[0], -Y * r[1], -Y * r[2]]]) {
      for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) M[i][j] += row[i] * row[j];
    }
  }
  return smallestEigenvector(M);
}

/** 誤差平方和（公尺，封頂：一個點錯得離譜時不要拖垮全部）。 */
function cost(kind: LensKind, p: [number, number], a: number, pts: Pair[], s: Size): number {
  const h = solveH(kind, p, a, pts, s);
  let sum = 0;
  for (const pt of pts) {
    const q = metres(h, ray(kind, p, a, pt.u, pt.v), s);
    const d2 = q ? (q[0] - pt.X) ** 2 + (q[1] - pt.Y) ** 2 : 1e6;
    sum += 2 * (Math.sqrt(1 + d2) - 1);
  }
  return sum;
}

/** 找鏡頭參數：先撒格子，再一直縮小範圍。 */
function fitLens(kind: LensKind, a: number, pts: Pair[], s: Size): { p: [number, number]; c: number } {
  let best: { p: [number, number]; c: number } = { p: [0, 0], c: Infinity };
  const tryAt = (x: number, y: number) => {
    const c = cost(kind, [x, y], a, pts, s);
    if (c < best.c) best = { p: [x, y], c };
  };
  if (kind === "lens") {
    for (let x = -0.45; x <= 0.2501; x += 0.05) tryAt(x, 0);
    for (let w = 0.025; w > 0.0004; w /= 2) { const x = best.p[0]; tryAt(x - w, 0); tryAt(x + w, 0); }
    return best;
  }
  for (let x = 0.4; x <= 2.01; x += 0.2) for (let y = -0.3; y <= 0.301; y += 0.1) tryAt(x, y);
  for (let wx = 0.1, wy = 0.05; wx > 0.001; wx /= 2, wy /= 2) {
    for (let again = 0; again < 4; again++) {
      const [x, y] = best.p, before = best.c;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
        if (x + dx * wx > 0.1) tryAt(x + dx * wx, y + dy * wy);
      }
      if (best.c >= before) break;
    }
  }
  return best;
}

export type Fit = {
  camera: Camera;
  /** 每個點差幾公尺（照點的順序） */
  errors: { id: string; metres: number }[];
  mean: number;
  /** 最可能點錯的點（拿掉它其他點會變準很多）；沒有就 null */
  suspect: string | null;
};

const toPairs = (clicks: Click[], s: Size): Pair[] => clicks.flatMap((c) => {
  const at = LANDMARKS.find((l) => l.id === c.id)?.at(s);
  return at ? [{ u: c.u, v: c.v, X: at[0], Y: at[1] }] : [];
});

const gap = (h: number[], kind: LensKind, p: [number, number], a: number, pt: Pair, s: Size): number => {
  const q = metres(h, ray(kind, p, a, pt.u, pt.v), s);
  return q ? Math.hypot(q[0] - pt.X, q[1] - pt.Y) : 999;
};

/** 每次藏一個點、用其他的算、再考它：平均差幾公尺。 */
function examine(kind: LensKind, a: number, pts: Pair[], s: Size): number[] {
  return pts.map((held, i) => {
    const rest = pts.filter((_, j) => j !== i), { p } = fitLens(kind, a, rest, s);
    return gap(solveH(kind, p, a, rest, s), kind, p, a, held, s);
  });
}

/** 算校正。點不夠、或點擠在一條線上算不出來時回傳 null。aspect = 寬 ÷ 高。 */
export function calibrate(clicks: Click[], aspect: number, s: Size = FULL_SIZE): Fit | null {
  const pts = toPairs(clicks, s), a = 1 / aspect;
  if (pts.length < MIN_CLICKS || !Number.isFinite(a) || a <= 0) return null;
  const spread = (f: (p: Pair) => number) => Math.max(...pts.map(f)) - Math.min(...pts.map(f));
  if (spread((p) => p.X) < 10 || spread((p) => p.Y) < 10) return null;
  const tests = (["lens", "sweep"] as const).map((kind) => {
    const ex = examine(kind, a, pts, s);
    return { kind, score: ex.map((e) => Math.min(e, 20)).reduce((x, y) => x + y, 0) / ex.length };
  });
  const kind = tests[1].score < tests[0].score ? tests[1].kind : tests[0].kind;
  const { p } = fitLens(kind, a, pts, s), h = solveH(kind, p, a, pts, s), hInv = invert(h);
  if (!hInv) return null;
  const errors = clicks.filter((c) => LANDMARKS.some((l) => l.id === c.id)).map((c, i) => ({ id: c.id, metres: gap(h, kind, p, a, pts[i], s) }));
  const mean = errors.reduce((x, e) => x + e.metres, 0) / errors.length;
  let suspect: string | null = null;
  if (mean > 1 && pts.length > MIN_CLICKS) {   // 點錯一個：拿掉它，剩下的會突然變準
    let best = mean * 0.4;
    pts.forEach((_, i) => {
      const rest = pts.filter((__, j) => j !== i), q = fitLens(kind, a, rest, s).p, hh = solveH(kind, q, a, rest, s);
      const m = rest.reduce((x, pt) => x + gap(hh, kind, q, a, pt, s), 0) / rest.length;
      if (m < best) { best = m; suspect = errors[i].id; }
    });
  }
  // 3×3 矩陣整個乘負號結果一樣；挑「視線往前打到地面」的那個方向，反推回畫面才不會跑到背後
  const c = mul(h, ray(kind, p, a, pts[0].u, pts[0].v))[2] < 0 ? -1 : 1;
  return { camera: { kind, p, h: h.map((v) => v * c), hInv: hInv.map((v) => v * c), aspect, size: s }, errors, mean, suspect };
}

/** 畫面位置（0–1）→ 視線方向（鏡頭自己的座標；球的高度用，lib/ball.ts）。 */
export const rayAt = (cam: Camera, u: number, v: number): V3 => ray(cam.kind, cam.p, 1 / cam.aspect, u, v);

/** 畫面位置（0–1）→ 球場公尺；天空（地平線以上）回傳 null。 */
export function toPitch(cam: Camera, u: number, v: number): XY | null {
  const r = ray(cam.kind, cam.p, 1 / cam.aspect, u, v);
  return mul(cam.h, r)[2] <= 1e-9 ? null : metres(cam.h, r, cam.size);
}

/** 球場公尺 → 畫面位置（0–1）；在鏡頭後面回傳 null。 */
export function toFrame(cam: Camera, X: number, Y: number): XY | null {
  const k = cam.size.length / 2;
  return unray(cam.kind, cam.p, 1 / cam.aspect, mul(cam.hInv, [(X - k) / k, (Y - cam.size.width / 2) / k, 1]));
}
