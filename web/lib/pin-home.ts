// 聊天室置頂：什麼時候算「原位看得到」、卡片飛到一半在哪裡（純計算）。畫面在 components/pin-stack.tsx。
export type Box = { x: number; y: number; w: number; h: number };

/** 原位在不在看得到的範圍（那一疊的下緣到輸入框的上緣）。進和出差 28 像素，停在邊邊才不會一直飛來飛去。 */
export function atHome(row: Box, view: { top: number; bottom: number }, was: boolean): boolean {
  const edge = was ? 8 : 36;
  return row.y + row.h > view.top + edge && row.y < view.bottom - edge;
}

/**
 * 從那一疊（from）飛到訊息（to）時，每一層各自最後的 transform：
 * bg 上下移動、高度縮放；cut 往左退，右邊緣對齊訊息的右邊；fill 反方向補回來，左邊緣對齊訊息的左邊（寬度 = 兩個框重疊的部分）；
 * clip、text 是字的裁切框和字，一樣一退一補，所以字只移動、不會變形。
 * pad = 兩邊留白的差。每一層用同一條時間曲線，任何一刻都對得準。
 */
export function flightOf(from: Box, to: Box, pad: [number, number]): { bg: string; cut: string; fill: string; clip: string; text: string } {
  const n = (v: number) => Number(v.toFixed(3)), dx = to.x - from.x, dy = to.y - from.y, less = Math.max(0, from.w - to.w);
  return {
    bg: `translateY(${n(dy)}px) scaleY(${n(to.h / from.h)})`,
    cut: `translateX(${n(dx - less)}px)`,
    fill: `translateX(${n(less)}px)`,
    clip: `translate(${n(dx - less)}px, ${n(dy)}px)`,
    text: `translate(${n(less + pad[0])}px, ${pad[1]}px)`,
  };
}
