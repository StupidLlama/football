"use client";
// 選項列的滑動底框（v3.3）：放在一排選項（.seg、.tabs）的最前面，選到誰就滑到誰後面。
// 底框自己找 aria-checked／aria-selected 是 true 的那一顆，所以頁面不用多傳東西。
import { useLayoutEffect, useRef } from "react";
import { slidingBox } from "./motion-kit";

export function Glide() {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const layer = ref.current, row = layer?.parentElement;
    if (!layer || !row) return;
    const box = slidingBox([...layer.children] as HTMLElement[], false, 260);
    let el: HTMLElement | null = null;
    const place = () => {
      const on = row.querySelector<HTMLElement>("[aria-checked='true'], [aria-selected='true']");
      if (!on) { box.hide(); el = null; return; }
      if (!on.offsetWidth) return;
      // 換選項才滑；只是視窗變寬變窄就直接對齊
      box.put({ from: on.offsetLeft, to: on.offsetLeft + on.offsetWidth, cross: on.offsetTop, size: on.offsetHeight }, el !== on);
      el = on;
    };
    place();
    const seen = new MutationObserver(place);
    seen.observe(row, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "aria-selected"] });
    const size = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    size?.observe(row);
    return () => { seen.disconnect(); size?.disconnect(); };
  }, []);
  return <span ref={ref} className="glide" aria-hidden="true"><i /><i /><i /></span>;
}
