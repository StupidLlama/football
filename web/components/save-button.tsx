"use client";
// 儲存、送出的按鈕（全站共用）：綠色；存的時候寫「儲存中…」，真的存成功才畫出打勾。
// 三種字疊在同一格，按鈕的寬度從頭到尾一樣，旁邊的東西不會動。
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

const SHOW = 1400, LOOK = 650;   // 毫秒：打勾留多久；會關掉的視窗要先等多久，才看得到打勾

/** 存成功之後叫 flash()。表單存完會關掉的話，先 await flash() 再關。 */
export function useSaved(): [boolean, () => Promise<void>] {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const flash = () => {
    if (timer.current) clearTimeout(timer.current);
    setSaved(true);
    timer.current = setTimeout(() => setSaved(false), SHOW);
    return new Promise<void>((done) => setTimeout(done, LOOK));
  };
  return [saved, flash];
}

export function SaveButton({ label = "儲存", busyLabel = "儲存中…", doneLabel = "已儲存", busy = false, saved = false, disabled = false, onClick, size, className = "", style }: {
  label?: string; busyLabel?: string; doneLabel?: string;
  busy?: boolean; saved?: boolean; disabled?: boolean;
  /** 沒有 onClick 就是表單的送出鍵 */
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  size?: "sm" | "lg"; className?: string; style?: CSSProperties;
}) {
  const now = saved ? 2 : busy ? 1 : 0;
  return (
    <button type={onClick ? "button" : "submit"} onClick={onClick} disabled={disabled || busy} style={style}
      className={`btn btn-save${size ? ` btn-${size}` : ""}${now ? " now" : ""} ${className}`.trimEnd()}>
      <span className="sv">
        {[label, busyLabel, doneLabel].map((text, i) => (
          <span key={i} className={i === now ? "on" : undefined} aria-hidden={i !== now}>
            {i === 2 && <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} /></svg>}
            {text}
          </span>
        ))}
      </span>
    </button>
  );
}
