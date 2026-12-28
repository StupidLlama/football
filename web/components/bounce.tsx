"use client";
// 用滑鼠滾輪或觸控板捲到整頁的最上面／最下面時，內容被拉開一點再彈回來（計算在 lib/bounce.ts）。
// 手機和 Mac 的瀏覽器本來就會彈，不重複做。整頁的捲動還是瀏覽器自己的，這裡只在到底之後移動內容（transform）。
import { useEffect } from "react";
import { push, step, type Pull } from "@/lib/bounce";
import { isCalm } from "./motion-kit";

const APPLE = /Mac|iPhone|iPad/;

/** 要移動的那一塊：側邊欄、上下的工具列、聊天室的輸入框和置頂都不動。 */
const target = () => document.querySelector(".split") ? null : document.querySelector<HTMLElement>(".main.chat .cm-list, .main:not(.chat), .page, .narrow") ?? document.querySelector<HTMLElement>(".footer")?.parentElement ?? document.querySelector<HTMLElement>("main");

/** 滑鼠下面是自己會捲的東西（選單、視窗、側邊欄）：不是在捲整頁。 */
function inner(el: Element | null): boolean {
  if (el?.closest(".sidebar, .drawer, dialog, [role=dialog], [role=listbox], video")) return true;
  for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return true;
  }
  return false;
}

export function EdgeBounce() {
  useEffect(() => {
    if (APPLE.test(navigator.platform)) return;
    const root = document.documentElement;
    let p: Pull = { x: 0, v: 0 }, el: HTMLElement | null = null, raf = 0, then = 0;
    let wheel = { at: -1e9, dir: 0 }, was = { y: window.scrollY, at: 0 };

    const stop = () => { cancelAnimationFrame(raf); raf = 0; p = { x: 0, v: 0 }; if (el) el.style.transform = ""; el = null; };
    const frame = (now: number) => {
      const next = step(p, (now - then) / 1000);
      then = now;
      if (!next || !el?.isConnected) { stop(); return; }
      p = next;
      el.style.transform = `translateY(${p.x.toFixed(2)}px)`;
      raf = requestAnimationFrame(frame);
    };
    const hit = (by: number) => {
      if (!raf) {
        // 有視窗打開（整頁鎖住）、或置頂攤開時不彈
        if (isCalm() || document.querySelector("dialog[open], [aria-modal=true], .pins.open") || document.body.style.overflow === "hidden") return;
        el = target();
        if (!el) return;
        then = performance.now(); raf = requestAnimationFrame(frame);
      }
      p = push(p, by);
    };
    const top = () => window.scrollY <= 0, end = () => window.scrollY + window.innerHeight >= root.scrollHeight - 1;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.buttons || e.defaultPrevented || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || inner(e.target as Element)) { wheel = { at: -1e9, dir: 0 }; return; }
      const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1);
      wheel = { at: performance.now(), dir: Math.sign(d) };
      if (d < 0 ? top() : end()) hit(-Math.max(-110, Math.min(110, d)));
    };
    // 滾輪放開後還在滑、滑到底的那一刻：照當時的速度彈
    const onScroll = () => {
      const now = performance.now(), y = window.scrollY, dy = y - was.y, ms = Math.max(8, now - was.at);
      was = { y, at: now };
      if (raf || !dy || now - wheel.at > 400 || Math.sign(dy) !== wheel.dir || ms > 100) return;
      if (dy < 0 ? top() : end()) hit(-Math.sign(dy) * Math.min(90, (Math.abs(dy) / ms) * 40));
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("wheel", onWheel); window.removeEventListener("scroll", onScroll); stop(); };
  }, []);
  return null;
}
