// 登入和選球隊頁右邊的球場：藍隊一直傳球，沒有射門、比分、時間（純計算）。
// 座標：105×68 公尺，x 往右是進攻方向，y 從近邊線往遠邊線。每一圈頭尾接得起來，所以可以一直重播。
export type Spot = [number, number];
type Man = { no: number; ours: boolean; keeper?: boolean; base: Spot };

const OURS: [number, Spot][] = [[4, [51, 23]], [5, [51, 46]], [6, [61, 34]], [2, [67, 9]], [3, [67, 59]], [8, [70, 23]], [10, [75, 44]], [7, [85, 11]], [11, [85, 57]], [9, [89, 35]]];
const THEIRS: [number, Spot][] = [[1, [101, 34]], [2, [92, 16]], [4, [95, 27]], [3, [95, 42]], [5, [92, 53]], [6, [81, 33]], [8, [77, 16]], [7, [77, 53]], [10, [66, 41]], [9, [58, 28]], [11, [59, 54]]];
export const MEN: Man[] = [...OURS.map(([no, base]) => ({ no, ours: true, base })), ...THEIRS.map(([no, base]) => ({ no: no + 100, ours: false, keeper: no === 1, base }))];

const ORDER = [4, 6, 8, 7, 2, 8, 10, 11, 3, 10, 9, 6, 5];   // 傳球順序，最後一個再傳回第一個
const HOLD = 0.75, SPEED = 17;                               // 拿球幾秒、球每秒幾公尺
const at0 = (no: number) => OURS.find((o) => o[0] === no)![1];
const LEGS = ORDER.map((from, i) => { const to = ORDER[(i + 1) % ORDER.length], a = at0(from), b = at0(to); return { from, to, fly: Math.hypot(a[0] - b[0], a[1] - b[1]) / SPEED + 0.15 }; });
export const LOOP = LEGS.reduce((n, l) => n + HOLD + l.fly, 0);
const wrap = (t: number) => ((t % LOOP) + LOOP) % LOOP;

/** 藍隊跑位：在自己的位置附近慢慢繞，一圈剛好整數次。 */
function run(no: number, t: number): Spot {
  const b = at0(no), w = (2 * Math.PI * wrap(t)) / LOOP, k = no * 1.7;
  return [b[0] + 2.4 * Math.sin(3 * w + k), b[1] + 2.2 * Math.cos(2 * w + k * 1.3)];
}
type Leg = { from: number; to: number; start: number; fly: number };
function legAt(t: number): Leg & { since: number } {
  let s = 0; const w = wrap(t);
  for (const l of LEGS) { if (w < s + HOLD + l.fly) return { ...l, start: s, since: w - s }; s += HOLD + l.fly; }
  return { ...LEGS[0], start: 0, since: 0 };
}
/** 球在拿球的人腳邊，踢出去就直直滾到接球的人那裡。 */
const foot = ([x, y]: Spot): Spot => [x + 2.1, y - 1.2];
export function ballOf(t: number): Spot {
  const l = legAt(t), w = wrap(t);
  if (l.since < HOLD) return foot(run(l.from, w));
  const p = Math.min(1, (l.since - HOLD) / l.fly), k = 1 - (1 - p) ** 1.6;
  const a = foot(run(l.from, l.start + HOLD)), b = foot(run(l.to, l.start + HOLD + l.fly));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

/** 這一刻每個人的位置，順序跟 MEN 一樣。橘隊整隊往球的方向靠（看最近一秒多的平均，所以是慢慢移動），但不會疊到藍隊身上。 */
export function menAt(t: number): Spot[] {
  let bx = 0, by = 0;
  for (let i = 0; i < 13; i++) { const [x, y] = ballOf(t - i * 0.12); bx += x / 13; by += y / 13; }
  const ours = OURS.map(([no]) => run(no, t));
  const theirs = THEIRS.map(([no, [x, y]]): Spot => {
    if (no === 1) return [x, y + (by - 34) * 0.12];
    const near = Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / 320);
    let p: Spot = [x + (bx - 74) * 0.06 + (bx - x) * near * 0.28, y + (by - 34) * 0.12 + (by - y) * near * 0.28];
    for (const o of ours) {
      const dx = p[0] - o[0], dy = p[1] - o[1], d = Math.hypot(dx, dy) || 0.01, push = Math.max(0, 6.4 - d);
      p = [p[0] + (dx / d) * push, p[1] + (dy / d) * push];
    }
    return p;
  });
  return [...ours, ...theirs];
}

/** 剛剛那一腳和正在傳的這一腳（箭頭）。 */
export function passesOf(t: number): { key: string; from: Spot; to: Spot; air: boolean }[] {
  const l = legAt(t);
  if (l.since < HOLD) {
    const i = LEGS.findIndex((x) => x.from === l.from && x.to === l.to), b = LEGS[(i + LEGS.length - 1) % LEGS.length], s = l.start - b.fly;
    return l.since > 0.35 ? [] : [{ key: `${b.from}-${b.to}-${i}`, from: foot(run(b.from, s)), to: foot(run(b.to, l.start)), air: false }];
  }
  return [{ key: `${l.from}-${l.to}`, from: foot(run(l.from, l.start + HOLD)), to: ballOf(t), air: false }];
}
