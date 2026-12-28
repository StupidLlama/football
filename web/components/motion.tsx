"use client";
// 整站共用的動畫（v3.3.2）：換頁淡入、按鈕彈一下、展開收合、清單補位、下拉更新、數字變了彈一下。
// 放在 app/providers.tsx 的 <Motions />，頁面不用一個一個接。
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { bump, EASE, enter, fold, isCalm, pop } from "./motion-kit";

/** 登入後的頁面才播換頁動畫；登入、重設密碼、首頁有自己的畫面。 */
const INSIDE = /^\/(t\/|teams|settings|updates|feedback|join)/;

export function Motions() {
  const path = usePathname() ?? "";
  useLayoutEffect(() => { if (INSIDE.test(path)) enter(); }, [path]);
  useEffect(() => {
    const on = (e: MouseEvent) => {
      const at = e.target as Element | null;
      const sum = at?.closest?.("summary"), d = sum?.parentElement;
      if (sum && d instanceof HTMLDetailsElement && !e.defaultPrevented && !isCalm()) { e.preventDefault(); fold(d); return; }
      const tab = at?.closest?.(".bottombar a");
      if (tab) { bump(tab.querySelector(".bi"), 1.18); return; }
      const b = at?.closest?.("button.btn, button.chip, button.card-btn, button.cal-cell");
      if (b && !(b as HTMLButtonElement).disabled) pop(b);
    };
    document.addEventListener("click", on);
    return () => document.removeEventListener("click", on);
  }, []);
  return null;
}

/** 灰框換成內容的那一刻，內容由上到下出現（放在每一種讀取中的畫面裡）。 */
export function useEnterAfter() {
  useLayoutEffect(() => () => { queueMicrotask(enter); }, []);
}

/** 數字變了就放大一下（第一次出現不動）。 */
export function Bump({ value, className, style }: { value: number | string; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLSpanElement | null>(null), was = useRef(value);
  useEffect(() => { if (was.current !== value) { was.current = value; bump(ref.current); } }, [value]);
  return <span ref={ref} className={className ? `bump ${className}` : "bump"} style={style}>{value}</span>;
}

/** 清單：少掉的那一列往左滑出去、其他的滑過去補位，新的一列浮上來。每一列要有固定的 key。 */
export function FlowList({ className, style, children, role, "aria-label": label }: {
  className?: string; style?: CSSProperties; children: ReactNode; role?: string; "aria-label"?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const old = useRef<Map<HTMLElement, { t: number; l: number; w: number }> | null>(null);
  const size = useRef(0);
  const rows = () => [...(ref.current?.children ?? [])].filter((x): x is HTMLElement => x instanceof HTMLElement && !x.dataset.ghost);
  const snap = () => {
    const el = ref.current;
    if (!el) return;
    old.current = new Map(rows().map((x) => [x, { t: x.offsetTop, l: x.offsetLeft, w: x.offsetWidth }]));
    size.current = el.offsetHeight;
  };
  useLayoutEffect(() => {
    const el = ref.current, was = old.current;
    if (!el || !was || isCalm()) { snap(); return; }
    const now = rows(), gone = [...was.keys()].filter((x) => !now.includes(x)), added = now.filter((x) => !was.has(x));
    const moved = now.filter((x) => { const o = was.get(x); return o && (o.t !== x.offsetTop || o.l !== x.offsetLeft); });
    const opt = { duration: 240, easing: EASE };
    if (gone.length || added.length || moved.length) {
      const high = window.innerHeight + 200, top = el.getBoundingClientRect().top;
      const near = (t: number) => top + t < high && top + t > -300;
      for (const x of gone) {
        const o = was.get(x)!;
        if (!near(o.t)) continue;
        const c = x.cloneNode(true) as HTMLElement;
        c.dataset.ghost = "1"; c.setAttribute("aria-hidden", "true"); c.inert = true;
        c.style.cssText += `;position:absolute;pointer-events:none;margin:0;width:${o.w}px;left:${o.l}px;top:${o.t}px`;
        el.appendChild(c);
        c.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-24px)" }], opt).onfinish = () => c.remove();
      }
      for (const x of added) if (near(x.offsetTop)) x.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { ...opt, delay: gone.length ? 80 : 0, fill: "backwards" });
      for (const x of moved) {
        const o = was.get(x)!;
        if (near(o.t) || near(x.offsetTop)) x.animate([{ transform: `translate(${o.l - x.offsetLeft}px, ${o.t - x.offsetTop}px)` }, { transform: "none" }], opt);
      }
      // 清單變短：下面的東西也滑上來，不要用跳的
      const d = size.current - el.offsetHeight;
      if (d) for (let n = el.nextElementSibling; n; n = n.nextElementSibling) if (n.tagName !== "DIALOG") n.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], opt);
    }
    snap();
  });
  return <div ref={ref} className={className ? `flow ${className}` : "flow"} style={style} role={role} aria-label={label}>{children}</div>;
}

/** 手機在最上面往下拉：越拉越緊，拉過頭放開就重讀最新的資料。 */
export function PullRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const fresh = useRef(onRefresh);
  fresh.current = onRefresh;
  useEffect(() => {
    const el = ref.current, body = el?.parentElement, FULL = 60;
    if (!el || !body || !window.matchMedia("(pointer: coarse)").matches) return;
    let g: { x: number; y: number; d: number; on: boolean } | null = null, busy = false, alive = true;
    const paint = (d: number, slide: boolean) => {
      body.style.transition = slide ? `transform 240ms ${EASE}` : "none";
      body.style.transform = d ? `translateY(${d}px)` : "";
      el.style.setProperty("--p", String(Math.min(1, d / FULL)));
    };
    const start = (e: TouchEvent) => {
      const inside = (e.target as Element).closest?.("dialog, textarea, input, .turf, .cal-tip");
      g = !busy && !inside && e.touches.length === 1 && window.scrollY <= 0 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, d: 0, on: false } : null;
    };
    const move = (e: TouchEvent) => {
      if (!g) return;
      const dx = e.touches[0].clientX - g.x;
      let dy = e.touches[0].clientY - g.y;
      if (!g.on) {
        if (Math.hypot(dx, dy) < 8) return;
        if (dy < Math.abs(dx) * 1.3 || window.scrollY > 0) { g = null; return; }
        g.on = true; g.y += 8; dy -= 8;
      }
      if (e.cancelable) e.preventDefault();
      g.d = dy <= 0 ? 0 : 110 * (1 - Math.exp(-dy / 130));
      paint(g.d, false); el.classList.toggle("ready", g.d >= FULL);
    };
    const end = (e: TouchEvent) => {
      const was = g; g = null;
      if (!was?.on) return;
      if (e.type !== "touchend" || was.d < FULL) { el.classList.remove("ready"); paint(0, !isCalm()); return; }
      busy = true; el.classList.add("spin"); paint(FULL, !isCalm());
      Promise.all([fresh.current().catch(() => {}), new Promise((f) => setTimeout(f, 500))]).then(() => {
        busy = false;
        if (alive) { el.classList.remove("spin", "ready"); paint(0, !isCalm()); }
      });
    };
    body.addEventListener("touchstart", start, { passive: true });
    body.addEventListener("touchmove", move, { passive: false });
    body.addEventListener("touchend", end); body.addEventListener("touchcancel", end);
    document.documentElement.style.overscrollBehaviorY = "contain";
    return () => {
      alive = false; body.style.transform = ""; body.style.transition = ""; document.documentElement.style.overscrollBehaviorY = "";
      body.removeEventListener("touchstart", start); body.removeEventListener("touchmove", move);
      body.removeEventListener("touchend", end); body.removeEventListener("touchcancel", end);
    };
  }, []);
  return (
    <div ref={ref} className="ptr" aria-hidden="true">
      <svg width="26" height="26" viewBox="0 0 40 40" fill="none" strokeWidth="4"><circle cx="20" cy="20" r="15.9" stroke="var(--fill-2)" /><circle className="arc" cx="20" cy="20" r="15.9" stroke="var(--blue)" /></svg>
    </div>
  );
}

/** 分頁的內容：換到右邊的分頁就從右邊進來，換到左邊的就從左邊。at = 現在是第幾個分頁。 */
export function Swap({ at, children, className, style }: { at: number; children: ReactNode; className?: string; style?: CSSProperties }) {
  const was = useRef(at), dir = useRef("");
  if (was.current !== at) { dir.current = at > was.current ? "in-r" : "in-l"; was.current = at; }
  return <div key={at} data-split="" className={[className, dir.current].filter(Boolean).join(" ") || undefined} style={style}>{children}</div>;
}
