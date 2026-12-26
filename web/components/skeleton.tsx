"use client";
// 讀取中的樣子（v3.3）：先畫出版面的輪廓，資料到了直接換上，不會跳來跳去。
// 等超過 6 秒會說明還在讀，不讓人猜是不是壞了。閃動在「減少動態效果」時關掉（globals.css）。
import { useEffect, useState, type CSSProperties } from "react";

function Bone({ w = "100%", h = 16, style }: { w?: number | string; h?: number; style?: CSSProperties }) {
  return <span className="bone" aria-hidden="true" style={{ width: w, height: h, ...style }} />;
}

/** 給報讀軟體聽的文字；等太久時大家都看得到。 */
function Waiting({ text }: { text: string }) {
  const [slow, setSlow] = useState(false);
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
      <Bone h={140} style={{ borderRadius: 16 }} />
      {[62, 84, 48].map((w) => (
        <div key={w} className="panel pad stack"><Bone w={120} h={18} /><Bone w={`${w}%`} /></div>
      ))}
    </div>
  );
}

/** 球隊頁：側邊欄＋主畫面，跟 TeamShell 的版面一樣。 */
export function TeamSkeleton() {
  return (
    <>
      <div style={{ height: 4, background: "var(--line)" }} />
      <div className="mobilebar"><Bone w={48} h={44} /><Bone w="50%" h={20} style={{ marginRight: "auto" }} /></div>
      <div className="app">
        <div className="sidebar">
          <Bone h={30} style={{ marginBottom: 16 }} />
          <Bone h={64} style={{ marginBottom: 8, borderRadius: 16 }} />
          {[1, 2, 3, 4, 5, 6].map((n) => <Bone key={n} h={24} w="70%" style={{ margin: "10px 12px" }} />)}
        </div>
        <main className="main">
          <div className="stack" style={{ gap: 16 }}>
            <Waiting text="讀取球隊資料…" />
            <Bone w={160} h={34} />
            <div className="panel pad stack" style={{ gap: 14, minHeight: 180 }}><Bone w={90} h={18} /><Bone w="55%" h={34} /><Bone w="75%" /><Bone w="40%" /></div>
            <div className="panel pad stack" style={{ gap: 20 }}>{[70, 58, 82, 64].map((w) => <Bone key={w} w={`${w}%`} />)}</div>
          </div>
        </main>
      </div>
    </>
  );
}
