"use client";
// 選項列的滑動底框（v3.3）：放在一排選項（.seg、.tabs）的最前面，選到誰就滑到誰後面。
// 底框自己找 aria-checked／aria-selected 是 true 的那一顆，所以頁面不用多傳東西。
// 用 clip-path 動，不改大小、不重新排版，圓角也不會變形；前面那一邊先到、後面那一邊再跟上。
import { useLayoutEffect, useRef } from "react";

type Box = { l: number; t: number; r: number; b: number };
const R = 4;
const clip = (x: Box, w: number, h: number, inner: number) =>
  `inset(${x.t + inner}px ${w - x.r + inner}px ${h - x.b + inner}px ${x.l + inner}px round ${R - inner}px)`;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export function Glide() {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const layer = ref.current, row = layer?.parentElement;
    if (!layer || !row) return;
    const parts = [...layer.children] as HTMLElement[];
    let last: Box | null = null, el: HTMLElement | null = null;

    const place = () => {
      const on = row.querySelector<HTMLElement>("[aria-checked='true'], [aria-selected='true']");
      if (!on) { layer.style.opacity = "0"; last = null; el = null; return; }
      const w = row.scrollWidth, h = row.scrollHeight;
      const to: Box = { l: on.offsetLeft, t: on.offsetTop, r: on.offsetLeft + on.offsetWidth, b: on.offsetTop + on.offsetHeight };
      if (!on.offsetWidth) return;
      layer.style.width = `${w}px`; layer.style.height = `${h}px`; layer.style.opacity = "1";
      const from = last;
      const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      parts.forEach((p, i) => {
        p.style.clipPath = clip(to, w, h, i);
        // 換選項才滑；只是視窗變寬變窄就直接對齊
        if (!from || el === on || calm || !p.animate) return;
        const lead = (a: number, b: number, front: boolean) => mix(a, b, front ? 0.92 : 0.35);
        const right = to.l > from.l, down = to.t > from.t;
        const mid: Box = { l: lead(from.l, to.l, !right), r: lead(from.r, to.r, right), t: lead(from.t, to.t, !down), b: lead(from.b, to.b, down) };
        p.animate([{ clipPath: clip(from, w, h, i) }, { clipPath: clip(mid, w, h, i), offset: 0.5 }, { clipPath: clip(to, w, h, i) }],
          { duration: 240, easing: "cubic-bezier(.4,0,.2,1)" });
      });
      last = to; el = on;
    };
    place();
    const seen = new MutationObserver(place);
    seen.observe(row, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected"] });
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    size?.observe(row);
    return () => { seen.disconnect(); size?.disconnect(); };
  }, []);
  return <span ref={ref} className="glide" aria-hidden="true"><i /><i /></span>;
}
