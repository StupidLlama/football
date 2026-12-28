"use client";
// 機器人檢查（Cloudflare Turnstile）：Email 登入、註冊、忘記密碼、重寄確認信都要。
// 真正擋人的是 Supabase（沒有通過的 token 就不收）；這裡只負責拿 token。沒設定 NEXT_PUBLIC_TURNSTILE_SITE_KEY 就不出現。
import { useCallback, useEffect, useRef, useState } from "react";

const SITE_KEY = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();
const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type Turnstile = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

let loading: Promise<void> | null = null;
function load(): Promise<void> {
  if (turnstile()) return Promise.resolve();
  loading ??= new Promise<void>((ok, fail) => {
    const s = document.createElement("script");
    s.src = SRC; s.async = true;
    s.onload = () => (turnstile() ? ok() : fail(new Error("turnstile")));
    s.onerror = () => { s.remove(); fail(new Error("turnstile")); };
    document.head.appendChild(s);
  }).catch((e) => { loading = null; throw e; });   // 下次還可以再試
  return loading;
}

export type RobotCheck = {
  /** 要放進 Supabase 的 options.captchaToken */
  token: string | undefined;
  /** 可以送出了嗎（沒設定機器人檢查 = 一直可以） */
  ok: boolean;
  /** 每送出一次就要重來：一個 token 只能用一次 */
  again: () => void;
  box: (el: HTMLDivElement | null) => void;
  failed: boolean;
  retry: () => void;
};

export function useRobotCheck(): RobotCheck {
  const [token, setToken] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [round, setRound] = useState(0);
  const id = useRef<string | null>(null);

  useEffect(() => {
    if (!SITE_KEY || !el) return;
    let gone = false;
    setFailed(false);
    load().then(() => {
      if (gone) return;
      id.current = turnstile()!.render(el, {
        sitekey: SITE_KEY, theme: "dark", size: "flexible", language: "zh-tw",
        callback: (t: string) => { setToken(t); setFailed(false); },
        "expired-callback": () => setToken(undefined),
        "timeout-callback": () => setToken(undefined),
        "error-callback": () => { setToken(undefined); setFailed(true); },
        "unsupported-callback": () => setFailed(true),
      });
    }).catch(() => { if (!gone) setFailed(true); });
    return () => {
      gone = true;
      if (id.current) { turnstile()?.remove(id.current); id.current = null; }
      setToken(undefined);
    };
  }, [el, round]);

  const again = useCallback(() => { setToken(undefined); if (id.current) turnstile()?.reset(id.current); }, []);
  const retry = useCallback(() => setRound((n) => n + 1), []);
  return { token, ok: !SITE_KEY || !!token, again, box: setEl, failed, retry };
}

export function RobotCheckBox({ check }: { check: RobotCheck }) {
  if (!SITE_KEY) return null;
  return (
    <div>
      <div ref={check.box} className={check.failed ? undefined : "robot-check"} />
      {check.failed && (
        <p className="status warn" role="alert" style={{ margin: "8px 0 0" }}>
          機器人檢查沒有載入成功（可能被瀏覽器的擋廣告功能擋住）。可以改用 Google 登入，或
          <button type="button" className="btn btn-text" onClick={check.retry}>再試一次</button>
        </p>
      )}
    </div>
  );
}
