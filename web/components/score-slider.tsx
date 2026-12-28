"use client";
// 能力表的滑桿：手指滑到哪、圓點就到哪，放開才慢慢靠到最近的分數（1–5 的整數）。
// 還沒選的時候圓點是空心的；按下面的數字也可以。
import { useEffect, useRef } from "react";
import { bump, ease, isCalm } from "./motion-kit";

const MIN = 1, MAX = 5;
const near = (v: number) => Math.max(MIN, Math.min(MAX, Math.round(v)));

export function ScoreSlider({ label, words, value, onChange, onHold, onLive }: {
  label: string; words: string[]; value: number | null; onChange: (v: number) => void;
  /** 手指按著滑桿（true）、放開（false）；按數字、用鍵盤改也會各叫一次 */
  onHold?: (on: boolean) => void;
  /** 圓點現在的位置（可以是小數）：拉的時候和放開後靠過去的每一格都會叫 */
  onLive?: (v: number) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const raf = useRef(0);
  const touching = useRef(false);
  const paint = (v: number) => { input.current?.style.setProperty("--f", `${((v - MIN) / (MAX - MIN)) * 100}%`); onLive?.(v); };
  /** 圓點慢慢靠到那一分。 */
  const settle = (to: number) => {
    const el = input.current;
    if (!el) return;
    cancelAnimationFrame(raf.current);
    const from = Number(el.value), t0 = performance.now();
    const put = (v: number) => { el.value = String(v); paint(v); };
    if (from === to || isCalm()) { put(to); return; }
    const step = (now: number) => {
      const k = (now - t0) / 180;
      put(from + (to - from) * ease(k));
      if (k < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  useEffect(() => { if (!touching.current) settle(value ?? 3); }, [value]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const pick = (v: number) => { if (v !== value) onChange(v); };
  const tap = (v: number) => { onHold?.(true); pick(v); onHold?.(false); };
  const done = () => { touching.current = false; onHold?.(false); const v = near(Number(input.current?.value)); pick(v); settle(v); };
  const word = useRef<HTMLSpanElement | null>(null), before = useRef(value);
  useEffect(() => { if (before.current !== value) { before.current = value; bump(word.current, 1.12); } }, [value]);

  return (
    <div className="qrow">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <b style={{ fontSize: 17 }}>{label}</b>
        <span ref={word} className={value ? "bump" : "bump faint"} style={{ transformOrigin: "100% 50%", fontSize: 14 }}>{value ? <><b className="num" style={{ fontSize: 18 }}>{value}</b> {words[value - 1]}</> : "還沒選"}</span>
      </div>
      <input ref={input} type="range" className={value ? "slide" : "slide none"} min={MIN} max={MAX} step={0.01} defaultValue={value ?? 3}
        aria-label={label} aria-valuetext={value ? `${value} 分（${words[value - 1]}）` : "還沒選"}
        onPointerDown={() => { touching.current = true; onHold?.(true); cancelAnimationFrame(raf.current); }}
        onInput={(e) => { const v = Number(e.currentTarget.value); cancelAnimationFrame(raf.current); paint(v); pick(near(v)); }}
        onPointerUp={done} onPointerCancel={done}
        onKeyDown={(e) => {
          const cur = value ?? 3;
          const to = { ArrowRight: cur + 1, ArrowUp: cur + 1, ArrowLeft: cur - 1, ArrowDown: cur - 1, Home: MIN, End: MAX, Enter: cur, " ": cur }[e.key];
          if (to === undefined) return;
          e.preventDefault(); tap(near(to));
        }} />
      <div className="slide-nums" aria-hidden="true">
        {words.map((w, i) => <button key={w} type="button" tabIndex={-1} className={value === i + 1 ? "on" : ""} onClick={() => tap(i + 1)}>{i + 1}</button>)}
      </div>
    </div>
  );
}
