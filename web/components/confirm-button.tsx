"use client";
// 危險動作的按鈕：按了跳出視窗，寫清楚會發生什麼事，再按一次才真的做。
import { useId, useState, type ReactNode } from "react";
import { IconButton } from "./icon-button";
import type { IconName } from "./icons";
import { Pop } from "./pop";

export function ConfirmButton({ label, confirm, title, detail, onConfirm, className = "btn btn-danger btn-sm", disabled = false, safe = false, icon }: {
  label: ReactNode; confirm: string; onConfirm: () => void; className?: string; disabled?: boolean;
  /** 視窗的標題（預設用 confirm）、說明（刪掉的是什麼、救不救得回來） */
  title?: string; detail?: ReactNode;
  /** 不是刪除這類危險動作：確認鍵用藍色 */
  safe?: boolean;
  /** 只放圖示：label 變成滑鼠停著時浮出來的名字 */
  icon?: IconName;
}) {
  const [from, setFrom] = useState<HTMLElement | null>(null);
  const id = useId();
  return (
    <>
      {icon ? <IconButton icon={icon} say={String(label)} red={!safe} disabled={disabled} aria-haspopup="dialog" onClick={(e) => setFrom(e.currentTarget)} />
        : <button type="button" className={className} disabled={disabled} aria-haspopup="dialog" onClick={(e) => setFrom(e.currentTarget)}>{label}</button>}
      {from && (
        <Pop from={from} onClose={() => setFrom(null)} labelledBy={id}>
          {(close) => (
            <div className="stack" style={{ gap: 14, textAlign: "left", whiteSpace: "normal" }}>
              <h2 id={id} style={{ margin: 0, fontSize: 20 }}>{title ?? confirm}</h2>
              {detail && <div className="muted">{detail}</div>}
              <div className="pop-acts">
                <button type="button" className="btn btn-line" autoFocus onClick={() => close()}>取消</button>
                <button type="button" className={safe ? "btn btn-main" : "btn btn-danger-fill"} onClick={() => close(onConfirm)}>{title ? confirm : "確定"}</button>
              </div>
            </div>
          )}
        </Pop>
      )}
    </>
  );
}
