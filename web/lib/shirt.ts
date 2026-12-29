// v3.2 選「哪一隊是我們」時顯示的球衣顏色：用小圖裡草地的顏色，把光線造成的偏差扣掉。
// 只用在畫面上那一格顏色，不影響 AI 怎麼分隊、怎麼追蹤。
// 為什麼要修：
// - video_tracks.color 是整個方框上半的中間值，混到草地，米白色的球衣會變成深綠色。
// - 大家多半背光，陰影裡的球衣被藍天照著，會偏暗、偏藍。同一張小圖裡腳邊的草地也在同一個光線下，
//   草地「看起來」和「應該」差多少，球衣就差不多差多少。
// 純計算（不碰 canvas、React），node --test 可以直接測。

export type RGB = [number, number, number];
/** 一張小圖的像素（canvas 的 ImageData 就是這個形狀） */
export type Pixels = { data: ArrayLike<number>; width: number; height: number };

/** 一般光線下的草地（線性光，0～1）；只拿來比，不會顯示。 */
const GRASS: RGB = [0.1, 0.19, 0.05];
/** 小圖裡的人在正中間（infra/video/thumbs.py）：上衣、腳邊草地大概的範圍（佔寬、高的比例）。 */
const TORSO = { x0: 28 / 64, x1: 37 / 64, y0: 32 / 106, y1: 48 / 106 };
const FEET = { x0: 0, x1: 1, y0: 72 / 106, y1: 104 / 106 };
const MIN_SHIRT = 0.1;      // 上衣範圍裡至少這麼多不是草地
const MIN_GRASS = 0.05;     // 腳邊至少這麼多是草地，不然不知道光線
const LIFT = 2;             // 陰影裡的草地也偏暗，補亮的倍數
const MAX_LIFT = 2.6;
const BRIGHT = 0.72;        // 最亮的顏色補到這裡就停；本來就亮的球衣不動
const EDGE = 8 / 64;        // 小圖左右兩邊這麼寬的地方一定不是這個人，看得到草地長什麼樣
const NEAR = 42;            // 跟淡草地差多少（RGB 距離）以內也算草地
const MIN_PICS = 3;         // 一隊至少幾張小圖才算得準

const toLight = (v: number) => (v / 255) ** 2.2;
const toScreen = (v: number) => Math.round(Math.min(1, Math.max(0, v)) ** (1 / 2.2) * 255);
const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const medianOf = (cs: RGB[]): RGB => [0, 1, 2].map((k) => median(cs.map((c) => c[k]))) as RGB;

/** 是不是草地的綠色（色相 60～180 度、夠飽和；跟 infra/video/tracker.py 去草地的想法一樣）。 */
export function isGrass(r: number, g: number, b: number): boolean {
  const hi = Math.max(r, g, b), d = hi - Math.min(r, g, b);
  return g === hi && d > 0 && d / hi > 60 / 255;
}

/** v3.4：褪色、反光的淡草地（132831：飽和度只有一成）isGrass 認不出來 → 拿小圖兩邊的顏色當這片草地的樣子。
 *  不是這種草地（平常的綠、跑道、看台）就 null，照原本的方法。 */
export function paleGround(p: Pixels): RGB | null {
  const side: RGB[] = [];
  for (let y = Math.round(FEET.y0 * p.height); y < Math.round(FEET.y1 * p.height); y++) for (let x = 0; x < p.width; x++) {
    if (x >= EDGE * p.width && x < (1 - EDGE) * p.width) continue;
    const i = (y * p.width + x) * 4;
    side.push([p.data[i], p.data[i + 1], p.data[i + 2]]);
  }
  const [r, g, b] = medianOf(side);
  return !isGrass(r, g, b) && g > r + 3 && g > b + 3 ? [r, g, b] : null;
}

type Is = (r: number, g: number, b: number) => boolean;

function pick(p: Pixels, box: typeof TORSO, grass: boolean, is: Is): { colors: RGB[]; share: number } {
  const colors: RGB[] = [];
  let all = 0;
  for (let y = Math.round(box.y0 * p.height); y < Math.round(box.y1 * p.height); y++) {
    for (let x = Math.round(box.x0 * p.width); x < Math.round(box.x1 * p.width); x++) {
      const i = (y * p.width + x) * 4, r = p.data[i], g = p.data[i + 1], b = p.data[i + 2];
      all++;
      if (is(r, g, b) === grass) colors.push([toLight(r), toLight(g), toLight(b)]);
    }
  }
  return { colors, share: all ? colors.length / all : 0 };
}

/** 一張小圖 → 扣掉光線之後的球衣顏色（線性光）；看不到球衣或草地就回傳 null。 */
export function shirtLight(p: Pixels): RGB | null {
  const pale = paleGround(p), is: Is = pale ? (r, g, b) => isGrass(r, g, b) || Math.hypot(r - pale[0], g - pale[1], b - pale[2]) < NEAR : isGrass;
  const shirt = pick(p, TORSO, false, is), grass = pick(p, FEET, true, is);
  if (shirt.share < MIN_SHIRT || grass.share < MIN_GRASS) return null;
  const s = medianOf(shirt.colors), g = medianOf(grass.colors);
  if (pale) return s;      // 草地本來就淡：不知道光線偏多少，看到什麼就是什麼（硬扣的話藍球衣會變綠）
  // 草地偏藍 → 光偏藍，把藍扣掉；只扣不加（有些草皮、轉播本來就沒什麼藍色，加了白球衣會變紫）。
  const red = clamp(GRASS[0] / GRASS[1] / (g[0] / g[1]), 0.67, 1.8);
  const blue = clamp(GRASS[2] / GRASS[1] / (Math.max(g[2], 1e-4) / g[1]), 0.5, 1);
  const c: RGB = [s[0] * red, s[1], s[2] * blue];
  const keep = luma(s) / Math.max(luma(c), 1e-6);      // 先保持原本的亮度
  const top = Math.max(...c) * keep;
  const lift = Math.min(clamp(LIFT * luma(GRASS) / luma(g), 1, MAX_LIFT), Math.max(1, BRIGHT / Math.max(top, 1e-6)));
  return c.map((v) => v * keep * lift) as RGB;
}

/** 一隊好幾張小圖 → 這隊的球衣顏色（#rrggbb）。取中間值，混進來的裁判、別隊的人不會影響。 */
export function teamShirt(pics: Pixels[]): string | null {
  const cs = pics.map(shirtLight).filter((c): c is RGB => c !== null);
  if (cs.length < MIN_PICS) return null;
  return `#${medianOf(cs).map((v) => toScreen(v).toString(16).padStart(2, "0")).join("")}`;
}

/** v3.5 兩個編號的球衣明顯不同色（紅和藍）→ 一定不是同一個人，不要問球隊管理員（Evan 2026-12-29）。
 *  只看上衣範圍裡顏色鮮明的像素的色相（小圖很糊，取中間值會混成灰）；一邊鮮明、另一邊明顯是白衣也算不同；看不清楚的不下結論。 */
export function differentShirts(a: Pixels[], b: Pixels[]): boolean {
  const look = (pics: Pixels[]) => {
    const found: number[] = [];
    let all = 0, white = 0;
    for (const p of pics) {
      const pale = paleGround(p);
      for (let y = Math.round((28 / 106) * p.height); y < Math.round((52 / 106) * p.height); y++) {
        for (let x = Math.round((24 / 64) * p.width); x < Math.round((40 / 64) * p.width); x++) {
          const i = (y * p.width + x) * 4, r = p.data[i], g = p.data[i + 1], bl = p.data[i + 2], hi = Math.max(r, g, bl), d = hi - Math.min(r, g, bl);
          all++;
          if (isGrass(r, g, bl) || (pale && Math.hypot(r - pale[0], g - pale[1], bl - pale[2]) < NEAR)) continue;
          if (hi >= 150 && d / hi < 0.2) white++;
          if (hi < 60 || d / hi < 0.35) continue;
          found.push(60 * (hi === r ? ((g - bl) / d + 6) % 6 : hi === g ? (bl - r) / d + 2 : (r - g) / d + 4));
        }
      }
    }
    const color = all ? found.length / all : 0;
    // 色相是一圈（359 度和 1 度很近）：用向量平均
    const turn = (f: (x: number) => number) => found.reduce((n, h) => n + f((h * Math.PI) / 180), 0);
    return { color, hue: color < 0.08 ? null : (Math.atan2(turn(Math.sin), turn(Math.cos)) * 180) / Math.PI, white: color < 0.08 && white >= all * 0.35 };
  };
  const p = look(a), q = look(b), x = p.hue, y = q.hue;
  if ((p.white && q.color >= 0.15) || (q.white && p.color >= 0.15)) return true;
  return x !== null && y !== null && Math.abs(((x - y + 540) % 360) - 180) > 60;
}
