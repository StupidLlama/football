"use client";
// v3.3 上傳、開始分析前要勾的同意（Evan 2026-12-26）：影片裡的球員都同意；未滿 18 歲的已取得父母或法定代理人同意。
import { CONSENT_TEXT } from "@/lib/drive";

export function ConsentTick({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ marginTop: 4, flex: "none" }} />
      <span>{CONSENT_TEXT}</span>
    </label>
  );
}
