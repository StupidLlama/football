// v3.5 重播和特寫：沿著身體輪廓描邊（Evan 2026-12-29）。鏡頭裡的人很小，不用模型：
// 他框裡跟四周地板顏色差很多、又連到框中間的那一塊就是他。純計算。
// shortcut: 旁邊的人貼在一起時會一起圈到、白線可能黏上去；要更準就得在分析時做切割模型。

/** rgba = 以他為中心的小圖（寬 w、高 h）。回傳描邊的像素（1 = 畫），看不出人形就是全 0。 */
export function outlineOf(rgba: Uint8ClampedArray, w: number, h: number, thick = 2, thin = 2): Uint8Array {
  const border: number[][] = [[], [], []];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= w * 0.12 && x < w * 0.88 && y >= h * 0.08) continue;
    for (let c = 0; c < 3; c++) border[c].push(rgba[(y * w + x) * 4 + c]);
  }
  const ground = border.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
  const off = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) off[i] = [0, 1, 2].reduce((s, c) => s + Math.abs(rgba[i * 4 + c] - ground[c]), 0) > 60 ? 1 : 0;
  /** 四周 r 格內有 v 的格子改成 v */
  const spread = (from: Uint8Array, v: 0 | 1, r: number) => from.map((was, i) => {
    const x = i % w, y = (i / w) | 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && from[(y + dy) * w + x + dx] === v) return v;
    return was;
  });
  const raw = off.slice();
  off.set(spread(spread(off, 0, thin), 1, thin));      // 先縮再放：細的白線、邊線就不會黏在人身上
  // 從中間出發，留下最大的一塊
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  for (let y = Math.round(h * 0.2); y < h * 0.8; y++) for (let x = Math.round(w * 0.3); x < w * 0.7; x++) {
    const start = y * w + x;
    if (!off[start] || seen[start]) continue;
    const blob = [start];
    seen[start] = 1;
    for (let k = 0; k < blob.length; k++) {
      const i = blob[k], col = i % w;
      for (const j of [i - w, i + w, col > 0 ? i - 1 : -1, col < w - 1 ? i + 1 : -1]) {
        if (j >= 0 && j < w * h && off[j] && !seen[j]) { seen[j] = 1; blob.push(j); }
      }
    }
    if (blob.length > best.length) best = blob;
  }
  const body = new Uint8Array(w * h), out = new Uint8Array(w * h);
  if (best.length < w * h * 0.04 || best.length > w * h * 0.7) return out;
  for (const i of best) body[i] = 1;
  for (let step = 0; step < 6; step++) {      // 腳很細，剛剛被一起縮掉：從身體往外長回幾格
    const edge = body.slice();
    for (let i = 0; i < w * h; i++) if (!body[i] && raw[i]) {
      const col = i % w;
      if (edge[i - w] || edge[i + w] || (col > 0 && edge[i - 1]) || (col < w - 1 && edge[i + 1])) body[i] = 1;
    }
  }
  for (let i = 0; i < w * h; i++) {
    if (body[i]) continue;
    const x = i % w, y = (i / w) | 0;
    for (let dy = -thick; dy <= thick && !out[i]; dy++) for (let dx = -thick; dx <= thick; dx++) {
      if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && body[(y + dy) * w + x + dx]) { out[i] = 1; break; }
    }
  }
  return out;
}
