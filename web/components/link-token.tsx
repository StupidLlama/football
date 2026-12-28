"use client";
// 信裡連結的 token（網址 # 後面）。同一個分頁再貼一個新連結，網頁不會重新載入，所以要聽 hashchange。
import { useEffect, useState } from "react";
import { linkToken } from "@/lib/auth-text";

/** undefined = 還沒看網址；null = 沒有或格式不對。onNew：換了新的連結，要從頭來。 */
export function useLinkToken(onNew: () => void): string | null | undefined {
  const [token, setToken] = useState<string | null | undefined>();
  useEffect(() => {
    const read = () => setToken(linkToken(window.location.hash));
    const changed = () => { read(); onNew(); };
    read();
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
    // onNew 只用到 setState，不用跟著更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return token;
}
