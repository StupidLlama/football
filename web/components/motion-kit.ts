// 整站共用的動畫零件（v3.3.2）：不綁 React，直接在畫面上的元素播。規則見 CLAUDE.md 的「動畫」。
// 只動 transform、scale、opacity；使用者打開「減少動態效果」時全部不播（isCalm）。
export const EASE = "cubic-bezier(.4, 0, .2, 1)";
export const isCalm = () => typeof window === "undefined" || !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate;
/** 先快後慢再快一點的時間曲線，給需要自己算每一格的動畫用。 */
export const ease = (n: number) => { const p = Math.max(0, Math.min(1, n)); return p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2; };

// ---------- 換頁：先照真正的版面畫灰色的框，內容再由上到下慢慢出現 ----------
const WAIT = 40, SPREAD = 220, FADE = 240;   // 最上面等 40ms，最下面再晚 220ms，每一塊淡入 240ms
const SPLIT = ".page-stack, .stack, .grid2, .sec, .list, .mates, .tbl, .cm-list, .cards, .cal-layout, section, [data-split]";
const SOLID = "button, .btn, .field, .sel, .seg, .tabs, .av, .cal-cell, .attend-bar, .tag, .rate, .badge, .sc, svg, canvas, video, input, textarea";
let layer: HTMLElement | null = null;
let last: { el: Element; at: number } | null = null;

/** 頁面換好、或讀取中的灰框換成內容的那一刻呼叫（在瀏覽器畫出來之前）。 */
export function enter() {
  const main = document.querySelector(".main, .narrow, main");
  if (!main || main.querySelector(".bone, .robot-check")) return;                  // 還在讀：灰框本來就在畫面上
  if (last?.el === main && performance.now() - last.at < 60) return;
  last = { el: main, at: performance.now() };
  layer?.remove(); layer = null;
  if (isCalm()) return;

  const low = window.innerHeight + 80, sx = window.scrollX, sy = window.scrollY;
  const parts: { el: HTMLElement; box: DOMRect }[] = [];
  const split = (el: Element, deep: number) => {
    for (const k of el.children) {
      if (!(k instanceof HTMLElement) || k.tagName === "DIALOG") continue;
      const box = k.getBoundingClientRect();
      if (box.top > low || box.bottom < 0) continue;
      if (deep < 6 && (k.childElementCount && (k.matches(SPLIT) || el.childElementCount === 1 || !box.height))) split(k, deep + 1);
      else if (box.height) parts.push({ el: k, box });
    }
  };
  split(main, 0);

  const bones = document.createElement("div");
  bones.className = "enter-bones"; bones.setAttribute("aria-hidden", "true");
  let n = 0;
  const wait = (top: number) => WAIT + SPREAD * Math.max(0, Math.min(1, top / window.innerHeight));
  const out: [HTMLElement, number][] = [];
  const bone = (q: { left: number; top: number; width: number; height: number }, delay: number, round: string) => {
    if (q.width < 6 || q.height < 4 || q.top > low || n > 140) return;
    n++;
    const i = document.createElement("i");
    i.style.cssText = `left:${q.left + sx}px;top:${q.top + sy}px;width:${q.width}px;height:${q.height}px;border-radius:${round}`;
    bones.appendChild(i); out.push([i, delay]);
  };
  const draw = (e: Element, delay: number) => {
    if (n > 140) return;
    const c = getComputedStyle(e);
    if (c.display === "none" || c.visibility === "hidden" || c.opacity === "0" || c.position === "fixed") return;
    if (e.matches(SOLID)) { bone(e.getBoundingClientRect(), delay, c.borderRadius); return; }
    if ([...e.childNodes].some((t) => t.nodeType === 3 && t.textContent?.trim())) {
      const r = document.createRange(); r.selectNodeContents(e);
      const q = r.getBoundingClientRect(), h = parseFloat(c.fontSize) || 16;
      bone({ left: q.left, top: q.top + (Math.min(q.height, h * 1.65) - h * 0.8) / 2, width: q.width, height: h * 0.8 }, delay, "4px");
      return;
    }
    for (const k of e.children) draw(k, delay);
  };
  const timed = parts.map((p) => ({ ...p, delay: wait(p.box.top) }));
  timed.forEach((p) => draw(p.el, p.delay));
  // 到這裡都只有讀位置，下面才開始改畫面，所以不會反覆重新排版
  document.body.appendChild(bones); layer = bones;
  const opt = (delay: number, fill: FillMode) => ({ duration: FADE, delay, easing: "ease-in-out", fill });
  timed.forEach((p) => p.el.animate([{ opacity: 0 }, {}], opt(p.delay, "backwards")));
  out.forEach(([i, delay]) => i.animate([{ opacity: 1 }, { opacity: 0 }], opt(delay, "both")));
  setTimeout(() => { bones.remove(); if (layer === bones) layer = null; }, WAIT + SPREAD + FADE + 40);
}

// ---------- 按鈕 ----------
/** 按下去輕輕彈一下。 */
export function pop(el: Element, size = 1.03) {
  if (!isCalm()) el.animate([{ scale: 1 }, { scale: 0.95, offset: 0.3 }, { scale: size, offset: 0.7 }, { scale: 1 }], { duration: 280, easing: "ease-in-out" });
}
/** 數字、圖示換了：放大一下再回來，讓人注意到。 */
export function bump(el: Element | null, size = 1.22) {
  if (el && !isCalm()) el.animate([{ scale: 1 }, { scale: size, offset: 0.4 }, { scale: 1 }], { duration: 280, easing: EASE });
}
/** 從按的地方散開一小把點。只給很少做的大事（送出能力表）。 */
export function burst(x: number, y: number) {
  if (isCalm()) return;
  const box = document.createElement("div");
  box.className = "burst"; box.setAttribute("aria-hidden", "true"); box.style.left = `${x}px`; box.style.top = `${y}px`;
  document.body.appendChild(box);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.2, far = i % 2 ? 84 : 56, z = i % 3 ? 8 : 11;
    const o = document.createElement("i"), dot = document.createElement("i");
    dot.style.cssText = `width:${z}px;height:${z}px;margin:-${z / 2}px;border-radius:50%;background:var(--${["acc", "blue", "text"][i % 3]})`;
    o.appendChild(dot); box.appendChild(o);
    // 左右和上下分開動，走的是弧線
    o.animate([{ transform: "none" }, { transform: `translateX(${Math.cos(a) * far}px)` }], { duration: 420, easing: "ease-out", fill: "both" });
    dot.animate([{ transform: "none", opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: `translateY(${Math.sin(a) * far - 26}px) scale(.6)`, opacity: 0 }], { duration: 420, easing: EASE, fill: "both" });
  }
  setTimeout(() => box.remove(), 460);
}

// ---------- 展開、收合（<details>）----------
/** 打開或收起一個 <details>：內容平順地拉開，中途再按一次會從現在的高度折返。 */
export function fold(d: HTMLDetailsElement) {
  const head = d.querySelector(":scope > summary") as HTMLElement | null;
  if (!head) return;
  const was = d.offsetHeight, closing = d.open && d.dataset.fold !== "out";
  d.getAnimations().forEach((a) => a.id === "fold" && a.cancel());
  if (closing) d.dataset.fold = "out"; else { delete d.dataset.fold; d.open = true; }
  const css = getComputedStyle(d), edge = d.offsetHeight - d.clientHeight + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
  const to = closing ? head.offsetHeight + edge : d.offsetHeight;
  d.style.overflow = "clip";
  const run = d.animate([{ height: `${was}px` }, { height: `${to}px` }], { duration: 240, easing: EASE, id: "fold" });
  for (const k of d.children) {
    if (k !== head) k.animate(closing ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE, fill: closing ? "forwards" : "none", id: "fold" });
  }
  run.onfinish = () => {
    d.style.overflow = "";
    if (closing) { d.open = false; delete d.dataset.fold; for (const k of d.children) k.getAnimations().forEach((a) => a.id === "fold" && a.cancel()); }
  };
}

// ---------- 會滑的底框（選項列、選單）----------
export type Spot = { from: number; to: number; cross: number; size: number };   // 沿著移動方向的頭尾、另一個方向的位置和大小
/**
 * 三片拼成一個框：兩端是圓角、中間拉長，所以外框和圓角不會變形。
 * 往哪邊滑，那一邊的邊緣先走、另一邊再跟上。只動 transform，頁面正在換內容時也不會卡。
 */
export function slidingBox(bits: HTMLElement[], down: boolean, ms: number) {
  let at: Spot | null = null, run: { t0: number; f: (t: number) => Spot } | null = null, anims: Animation[] = [];
  const xy = (along: number, cross: number) => (down ? `translate(${cross}px, ${along}px)` : `translate(${along}px, ${cross}px)`);
  const tf = [
    (q: Spot) => xy(q.from, q.cross),
    (q: Spot) => `${xy(q.from + 7, q.cross)} ${down ? "scaleY" : "scaleX"}(${Math.max(0, q.to - q.from - 14) / 100})`,
    (q: Spot) => xy(q.to - 8, q.cross),
  ];
  return {
    hide() { at = null; run = null; anims.forEach((a) => a.cancel()); anims = []; bits.forEach((b) => { b.style.opacity = "0"; }); },
    put(to: Spot, slide: boolean) {
      const now = performance.now(), from = run && now - run.t0 < ms ? run.f(now - run.t0) : at;
      if (at && at.from === to.from && at.to === to.to && at.cross === to.cross && at.size === to.size) return;   // 已經在（或正要去）那裡
      anims.forEach((a) => a.cancel()); anims = []; run = null; at = to;
      bits.forEach((b, i) => { b.style.opacity = "1"; b.style[down ? "width" : "height"] = `${to.size}px`; b.style.transform = tf[i](to); });
      if (!slide || !from || isCalm()) return;
      const ahead = to.from > from.from, lead = ms * 0.7, lag = ms * 0.25;
      const f = (t: number): Spot => {
        const a = ease(t / lead), b = ease((t - lag) / (ms - lag)), mix = (x: number, y: number, k: number) => x + (y - x) * k;
        return { from: mix(from.from, to.from, ahead ? b : a), to: mix(from.to, to.to, ahead ? a : b), cross: mix(from.cross, to.cross, a), size: to.size };
      };
      run = { t0: now, f };
      const steps = Array.from({ length: 21 }, (_, k) => f((k * ms) / 20));
      anims = bits.map((b, i) => b.animate(steps.map((q) => ({ transform: tf[i](q) })), { duration: ms }));
    },
  };
}
