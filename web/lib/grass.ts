// v3.5 每支影片的草地看起來都差不多的綠（Evan 2026-12-29：有的片子曝光太亮，人眼很難看）。
// 只改畫面（SVG 濾鏡），分析和讀顏色照原本的影片。用 gamma：全黑、全白不變，球衣不會整件變色。純計算。
const GRASS = [90, 130, 74];

/** rgba = 影片中間那一帶（大部分是草地）的小圖 → 紅綠藍各自的 gamma；看起來不是草地回傳 null（不調）。 */
export function grassGamma(rgba: ArrayLike<number>): [number, number, number] | null {
  const mid = [0, 1, 2].map((c) => {
    const v: number[] = [];
    for (let i = c; i < rgba.length; i += 4) v.push(rgba[i]);
    return v.sort((a, b) => a - b)[v.length >> 1] ?? 0;
  });
  const [r, g, b] = mid;
  if (g < 30 || g < r - 8 || g < b - 8) return null;
  return mid.map((m, i) => Math.min(3, Math.max(0.6, Math.log(GRASS[i] / 255) / Math.log(Math.min(250, Math.max(8, m)) / 255)))) as [number, number, number];
}
