"use client";
// 管理員碼：藏著和顯示時一樣寬（每個字一格），用裡面的眼睛按鈕切換。
import { useState } from "react";
import { tapped } from "./icon-button";

/** 顯示／藏起來的眼睛（管理員碼、密碼共用）。 */
export function EyeButton({ show, label, onClick }: { show: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className="eye-btn" {...tapped} aria-pressed={show} aria-label={show ? `把${label}藏起來` : `顯示${label}`} onClick={onClick}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" aria-hidden="true">
        <path d="M2 12c2.6-4.4 6-6.6 10-6.6s7.4 2.2 10 6.6c-2.6 4.4-6 6.6-10 6.6S4.6 16.4 2 12z" /><circle cx="12" cy="12" r="3" /><path className="slash" d="M4 4l16 16" />
      </svg><i className="ib-ring" aria-hidden="true" />
    </button>
  );
}

export function SecretCode({ code, label }: { code: string; label: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="code-box">
      <span className="code-cells num" role="text" aria-label={show ? code : `${label}，藏起來了`}>
        {[...code].map((c, i) => <i key={i} className={c === "-" ? "gap" : show ? "" : "hid"} aria-hidden="true">{c !== "-" && show ? c : ""}</i>)}
      </span>
      <EyeButton show={show} label={label} onClick={() => setShow(!show)} />
    </span>
  );
}
