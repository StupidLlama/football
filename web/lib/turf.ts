// v3.3 每一個球場都用同一張草地（未登入首頁、影片分析、組隊、位置圖）：草皮條紋和白線只在這裡畫，要改就一起改。
// 純文字的 SVG，下載陣容圖片時也用同一份。單位：公尺，(0,0) 是球場的一個角，長邊往右。
export const GRASS = "#0E1A14", STRIPE = "#13241B", CHALK = "rgba(233,237,243,.34)";
const BANDS = 14;

const n = (v: number) => String(Math.round(v * 100) / 100);

/** length×width 的球場；pad = 線外面留幾公尺的草。 */
export function turfMarkup(length: number, width: number, pad = 0): string {
  const mid = width / 2, box = (deep: number, half: number) =>
    `<path d="M0 ${n(mid - half)}H${n(deep)}V${n(mid + half)}H0M${n(length)} ${n(mid - half)}H${n(length - deep)}V${n(mid + half)}H${n(length)}"/>`;
  const band = length / BANDS;
  let stripes = "";
  for (let i = 1; i < BANDS; i += 2) stripes += `<rect x="${n(i * band)}" y="${n(-pad)}" width="${n(band)}" height="${n(width + 2 * pad)}"/>`;
  const reach = Math.sqrt(9.15 ** 2 - 5.5 ** 2);      // 罰球弧：以 11 公尺的點為圓心，只畫禁區外面那一段
  return `<rect x="${n(-pad)}" y="${n(-pad)}" width="${n(length + 2 * pad)}" height="${n(width + 2 * pad)}" fill="${GRASS}"/><g fill="${STRIPE}">${stripes}</g>`
    + `<g fill="none" stroke="${CHALK}" stroke-width=".35"><rect width="${n(length)}" height="${n(width)}"/><path d="M${n(length / 2)} 0V${n(width)}"/><circle cx="${n(length / 2)}" cy="${n(mid)}" r="9.15"/>`
    + box(16.5, 20.16) + box(5.5, 9.16)
    + `<path d="M16.5 ${n(mid - reach)}A9.15 9.15 0 0 1 16.5 ${n(mid + reach)}M${n(length - 16.5)} ${n(mid - reach)}A9.15 9.15 0 0 0 ${n(length - 16.5)} ${n(mid + reach)}"/></g>`
    + `<g fill="${CHALK}">${[length / 2, 11, length - 11].map((x) => `<circle cx="${n(x)}" cy="${n(mid)}" r=".45"/>`).join("")}</g>`;
}
