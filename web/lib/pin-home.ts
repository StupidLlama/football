// 聊天室置頂：什麼時候算「原位看得到」、卡片飛到一半在哪裡（純計算）。畫面在 components/pin-stack.tsx。
export type Box = { x: number; y: number; w: number; h: number };

/** 原位在不在看得到的範圍（那一疊的下緣到輸入框的上緣）。進和出差 28 像素，停在邊邊才不會一直飛來飛去。 */
export function atHome(row: Box, view: { top: number; bottom: number }, was: boolean): boolean {
  const edge = was ? 8 : 36;
  return row.y + row.h > view.top + edge && row.y < view.bottom - edge;
}

/** 飛到一半的樣子：p = 0 在那一疊、1 在原位。先縮成泡泡、再落下去，八成的時候就到位，剩下的時間拿來換成真的訊息（字才不會疊成兩份）；r = 圓角（中間最圓）。 */
export function flightAt(from: Box, to: Box, p: number): Box & { r: number } {
  const ease = (n: number) => { const k = Math.max(0, Math.min(1, n)); return k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; };
  const move = ease(p / 0.82), shrink = ease(p / 0.72), mix = (a: number, b: number, k: number) => a + (b - a) * k;
  return { x: mix(from.x, to.x, shrink), y: mix(from.y, to.y, move), w: mix(from.w, Math.min(from.w, to.w), shrink), h: mix(from.h, to.h, shrink), r: 16 + 10 * Math.sin(Math.PI * p) - 10 * p };
}
