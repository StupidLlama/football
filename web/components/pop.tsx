"use client";
// 跳出視窗（v3.3）：從按下去的那顆按鈕長出來，關掉時淡出。原生 <dialog>：Esc 可以關、焦點留在視窗裡。
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Pop({ from, onClose, labelledBy, width = 420, children }: {
  /** 按下去的那顆按鈕（視窗從它的位置長出來） */
  from?: HTMLElement | null; onClose: () => void; labelledBy: string; width?: number;
  /** close(做完之後)：先播關掉的動畫，再做事 */
  children: (close: (then?: () => void) => void) => ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [out, setOut] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) { try { d.showModal(); } catch { d.setAttribute("open", ""); } }
    if (from) {
      const a = from.getBoundingClientRect(), w = d.offsetWidth, h = d.offsetHeight;
      const left = (window.innerWidth - w) / 2, top = (window.innerHeight - h) / 2;
      d.style.setProperty("--ox", `${a.left + a.width / 2 - left}px`);
      d.style.setProperty("--oy", `${a.top + a.height / 2 - top}px`);
    }
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (then?: () => void) => {
    if (out) return;
    setOut(true);
    timer.current = setTimeout(() => { ref.current?.close(); onClose(); then?.(); if (from?.isConnected) from.focus({ preventScroll: true }); }, 150);
  };
  return (
    <dialog ref={ref} className={out ? "update-pop out" : "update-pop"} aria-labelledby={labelledBy} style={{ width: `min(${width}px, calc(100vw - 32px))` }}
      onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { e.stopPropagation(); if (e.target === ref.current) close(); }}>
      {children(close)}
    </dialog>
  );
}
