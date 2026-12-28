"use client";
// v3.3 Google 同意畫面跳回來的地方（跳出的小視窗）：把結果交給原本那一頁，馬上清掉網址裡的權杖，然後關掉。
import { useEffect, useRef, useState } from "react";
import { CALLBACK_PATH, CHANNEL, parseCallback } from "@/lib/drive";

export default function DriveCallback() {
  const sent = useRef(false);
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const answer = parseCallback(window.location.hash);
    window.history.replaceState(null, "", CALLBACK_PATH);
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(answer);
    channel.close();
    setOk(!!answer.token);
    setTimeout(() => window.close(), 300);
  }, []);
  return (
    <main className="stack" style={{ padding: 24, textAlign: "center" }}>
      <p>{ok === null ? "處理中…" : ok ? "完成了，可以關掉這個視窗，回到比賽頁。" : "沒有拿到權限。關掉這個視窗，回到比賽頁再試一次。"}</p>
    </main>
  );
}
