"use client";
// 圖表動畫：數字從舊值平滑變到新值（第一次從 0 長出來）。
// 使用者開了「減少動態效果」（手機或電腦的系統設定）時，直接顯示結果、不跑動畫。
import { useEffect, useRef, useState } from "react";
import { easeOutCubic, lerpArray, progress, sameValues } from "@/lib/anim";

/** 系統有沒有開「減少動態效果」。 */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    setReduce(mq.matches);
    const on = (e: MediaQueryListEvent) => setReduce(e.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduce;
}

/**
 * 一組數字的動畫：target 變了就從「現在畫面上的值」補間到新值。
 * from：第一次出現時從哪裡開始（預設全部 0 = 從中心長出來）。
 */
export function useTween(target: number[], { duration = 420, delay = 0, from }: { duration?: number; delay?: number; from?: number[] } = {}): number[] {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState<number[]>(() => from ?? target.map(() => 0));
  const shownRef = useRef(shown);
  const frame = useRef<number | null>(null);
  const key = target.join(",");

  useEffect(() => {
    const goal = key ? key.split(",").map(Number) : [];
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (reduce || sameValues(shownRef.current, goal)) {
      shownRef.current = goal;
      setShown(goal);
      return;
    }
    const start = shownRef.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = easeOutCubic(progress(now - t0, duration, delay));
      const v = lerpArray(start, goal, t);
      shownRef.current = v;
      setShown(v);
      frame.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    frame.current = requestAnimationFrame(step);
    return () => { if (frame.current !== null) cancelAnimationFrame(frame.current); };
  }, [key, reduce, duration, delay]);

  return shown.length === target.length ? shown : lerpArray(shown, target, 1);
}

/** 上次顯示過的數字：再回到這一頁時不從 0 重跑，只有數字真的變了才從舊的數到新的。 */
const shownBefore = new Map<string, number>();

/** 數字跳到最終值，例如平均能力 0.00 → 3.48。id：記住上次的值（同一個數字給同一個 id）。 */
export function AnimatedNumber({ value, digits = 2, duration = 480, prefix = "", signed = false, id }: {
  value: number; digits?: number; duration?: number; prefix?: string; signed?: boolean; id?: string;
}) {
  const goal = Number.isFinite(value) ? value : 0;
  const [v] = useTween([goal], { duration, from: [(id && shownBefore.get(id)) || 0] });
  useEffect(() => { if (id) shownBefore.set(id, goal); }, [id, goal]);
  if (!Number.isFinite(value)) return <>—</>;
  const text = v.toFixed(digits);
  return <>{prefix}{signed && value > 0 ? "+" : ""}{text === `-${(0).toFixed(digits)}` ? (0).toFixed(digits) : text}</>;
}
