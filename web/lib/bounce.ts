// 捲到底的彈回：一條彈簧（純計算）。x = 內容被拉開幾像素，v = 每秒幾像素；正的 = 往下（捲到最上面還往上捲）。
export const BOUNCE_MAX = 56;                 // 最多拉開這麼多
const K = 260, C = 27;                        // 彈簧和阻力：放開後約 0.3 秒回到原位，幾乎不會晃過頭
export type Pull = { x: number; v: number };

/** 又往外推了一下。已經拉開越多越推不動，所以一直捲也不會超過 BOUNCE_MAX。 */
export function push(p: Pull, by: number): Pull {
  const same = Math.sign(by) === Math.sign(p.x);
  const left = same ? Math.max(0, 1 - Math.abs(p.x) / BOUNCE_MAX) : 1;
  return { x: p.x, v: Math.max(-1300, Math.min(1300, p.v + by * 12 * left)) };
}

/** 過了 dt 秒。回到原位、也不動了就回傳 null。 */
export function step(p: Pull, dt: number): Pull | null {
  let { x, v } = p;
  for (let left = Math.min(dt, 0.05); left > 0; left -= 0.004) {
    const h = Math.min(left, 0.004);
    v += (-K * x - C * v) * h; x += v * h;
  }
  x = Math.max(-BOUNCE_MAX, Math.min(BOUNCE_MAX, x));
  return Math.abs(x) < 0.3 && Math.abs(v) < 12 ? null : { x, v };
}
