"use client";
// 讀取中的樣子（v3.3）：先畫出版面的輪廓，跟底色一起出現；資料到了內容再浮出來（.fade），不會跳來跳去。
// 等超過 6 秒會說明還在讀，不讓人猜是不是壞了。閃動在「減少動態效果」時關掉（globals.css）。
import { useEffect, useState, type CSSProperties } from "react";
import { useEnterAfter } from "./motion";

function Bone({ w = "100%", h = 16, style }: { w?: number | string; h?: number; style?: CSSProperties }) {
  return <span className="bone" aria-hidden="true" style={{ width: w, height: h, ...style }} />;
}

/** 給報讀軟體聽的文字；等太久時大家都看得到。 */
function Waiting({ text }: { text: string }) {
  const [slow, setSlow] = useState(false);
  useEnterAfter();
  useEffect(() => { const t = setTimeout(() => setSlow(true), 6000); return () => clearTimeout(t); }, []);
  return <p role="status" className={slow ? "faint" : "sr-only"} style={slow ? { margin: 0, fontSize: 14 } : undefined}>{slow ? `${text}網路有點慢，還在讀，不用重新整理。` : text}</p>;
}

/** 一般清單、文字的讀取中。 */
export function Loading({ text = "讀取中…" }: { text?: string }) {
  return (
    <div className="stack" style={{ gap: 16, padding: "16px 0" }}>
      <Waiting text={text} />
      <Bone w="45%" h={26} />
      {[88, 72, 80].map((w) => <Bone key={w} w={`${w}%`} />)}
    </div>
  );
}

/** 聊天室：輸入框和幾則貼文。 */
export function ChatSkeleton() {
  return (
    <div className="stack" style={{ gap: 16 }}>
      <Waiting text="讀取聊天室…" />
      {[62, 84, 48].map((w) => (
        <div key={w} style={{ display: "flex", gap: 10, paddingTop: 16, borderTop: "1px solid var(--line)" }}><Bone w={40} h={40} style={{ borderRadius: 20, flex: "none" }} /><div className="stack" style={{ flex: 1 }}><Bone w={120} h={18} /><Bone w={`${w}%`} /></div></div>
      ))}
      <Bone h={104} />
    </div>
  );
}

/** 球隊頁：側邊欄＋主畫面，跟 TeamShell 的版面一樣。 */
export function TeamSkeleton() {
  return (
    <>
      <div className="mobilebar"><Bone w={24} h={24} style={{ margin: "0 10px" }} /><Bone w="40%" h={20} /></div>
      <div className="app">
        <div className="sidebar">
          <div style={{ padding: "0 8px 16px" }}><Bone h={30} w="80%" /></div>
          <Bone h={52} style={{ margin: "0 4px 16px", width: "auto" }} />
          {[52, 40, 40, 58, 40, 40, 64, 58, 40, 64].map((w, n) => <Bone key={n} h={18} w={`${w}%`} style={{ margin: "12px 16px" }} />)}
        </div>
        <main className="main">
          <div className="stack" style={{ gap: 28 }}>
            <Waiting text="讀取球隊資料…" />
            <div className="stack" style={{ gap: 14, padding: 16, background: "var(--panel-2)", borderRadius: 6, minHeight: 200 }}><Bone w={90} h={16} /><Bone w="45%" h={34} /><Bone w="60%" /><Bone w="100%" h={52} style={{ marginTop: "auto" }} /></div>
            <div className="stack" style={{ gap: 20 }}><Bone w={120} h={24} />{[70, 58, 82, 64].map((w) => <Bone key={w} w={`${w}%`} />)}</div>
          </div>
        </main>
      </div>
    </>
  );
}
