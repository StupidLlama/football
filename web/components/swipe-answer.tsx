"use client";
// 比賽列表：手機往左滑一列，露出「出席／請假」直接回覆（v3.3）。電腦和鍵盤不用這個，點進去就有大按鈕。
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AttendanceAnswer } from "@/lib/api";

const OPEN = "fap-swipe-open";   // 同一時間只開一列：開了一列，其他的就收回去

export function SwipeAnswer({ label, answer, onAnswer, children }: {
  label: string; answer: AttendanceAnswer | null; onAnswer: (next: AttendanceAnswer) => void; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const front = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const drag = useRef<{ x: number; y: number; from: number; on: boolean; dx: number } | null>(null);
  const moved = useRef(false);
  const width = () => (box.current?.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
  const put = (x: number, slide: boolean) => {
    const el = front.current;
    if (el) { el.style.transition = slide ? "" : "none"; el.style.transform = x ? `translateX(${x}px)` : ""; }
  };
  const settle = (next: boolean) => {
    setOpen(next); put(next ? -width() : 0, true);
    if (next) window.dispatchEvent(new CustomEvent(OPEN, { detail: box.current }));
  };

  useEffect(() => {
    if (!open) return;
    const shut = () => { setOpen(false); put(0, true); };
    const other = (e: Event) => { if ((e as CustomEvent).detail !== box.current) shut(); };
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) shut(); };
    window.addEventListener(OPEN, other);
    document.addEventListener("pointerdown", away);
    return () => { window.removeEventListener(OPEN, other); document.removeEventListener("pointerdown", away); };
  }, [open]);

  return (
    <div ref={box} className={open ? "swipe open" : "swipe"}>
      <div className="swipe-acts" aria-hidden={!open}>
        {([["in", "出席"], ["out", "請假"]] as const).map(([k, text]) => (
          <button key={k} type="button" tabIndex={open ? 0 : -1} className={k === "in" ? "btn btn-main" : "btn btn-line"} aria-label={`${label}：${text}`}
            onClick={() => { if (answer !== k) onAnswer(k); settle(false); }}>{text}</button>
        ))}
      </div>
      <div ref={front} className="swipe-front"
        onTouchStart={(e) => { const t = e.touches[0]; moved.current = false; drag.current = { x: t.clientX, y: t.clientY, from: open ? -width() : 0, on: false, dx: 0 }; }}
        onTouchMove={(e) => {
          const g = drag.current, t = e.touches[0];
          if (!g) return;
          const dx = t.clientX - g.x, dy = t.clientY - g.y;
          if (!g.on) {
            if (Math.hypot(dx, dy) < 8) return;
            if (Math.abs(dx) < Math.abs(dy) * 1.3) { drag.current = null; return; }   // 往上下捲頁面
            g.on = true; moved.current = true;
          }
          const w = width(), at = g.from + dx;
          g.dx = dx;
          put(at > 0 ? 0 : at < -w ? -w + (at + w) * 0.3 : at, false);   // 拉過頭會越拉越緊
        }}
        onTouchEnd={() => { const g = drag.current; drag.current = null; if (g?.on) settle(g.from + g.dx < -width() / 2); }}
        onTouchCancel={() => { if (drag.current?.on) settle(open); drag.current = null; }}
        onClickCapture={(e) => { if (moved.current || open) { e.preventDefault(); e.stopPropagation(); moved.current = false; if (open) settle(false); } }}>
        {children}
      </div>
    </div>
  );
}
