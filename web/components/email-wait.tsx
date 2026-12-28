"use client";
// 寄信之後的倒數（只管剛剛寄的那個 Email，打錯字改成別的可以馬上寄）：同一個人要隔一段時間才能再寄（真正的限制在 Supabase，這裡只是先說）。
import { useEffect, useState } from "react";
import { waitLeft } from "@/lib/auth-text";

export function useEmailWait(): { left: (email: string) => number; sent: (email: string) => void } {
  const [last, setLast] = useState<{ email: string; at: number } | null>(null);
  const [now, setNow] = useState(0);
  const left = waitLeft(last?.at ?? null, now);
  useEffect(() => {
    if (!last || left === 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [last, left]);
  const same = (email: string) => email.trim().toLowerCase();
  return {
    left: (email) => (last && last.email === same(email) ? left : 0),
    sent: (email) => { const t = Date.now(); setLast({ email: same(email), at: t }); setNow(t); },
  };
}
