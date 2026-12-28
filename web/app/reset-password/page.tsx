"use client";
// 設定新密碼：從信裡的連結打開。按下按鈕才會用掉連結（有些信箱會先自動打開連結檢查，不能一打開就用掉）。
import Link from "next/link";
import { SaveButton, useSaved } from "@/components/save-button";
import { useEffect, useState, type FormEvent } from "react";
import { AuthPage } from "@/components/auth-page";
import { useLinkToken } from "@/components/link-token";
import { Loading } from "@/components/skeleton";
import { ErrorBox } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { attempt, authMessage, MIN_PASSWORD } from "@/lib/auth-text";
import { forgetDriveHere } from "@/lib/drive-account";
import { forgetDrive } from "@/lib/drive-client";
import { configured, supabase } from "@/lib/supabase";

// 連結用掉了、新密碼還沒存好的人（只記在這個分頁）：重新整理後可以接著設定
const HALF = "fap.resetting";
const half = {
  get: () => { try { return sessionStorage.getItem(HALF); } catch { return null; } },
  set: (id: string) => { try { sessionStorage.setItem(HALF, id); } catch { /* 無痕模式：重新整理後要再寄一次 */ } },
  clear: () => { try { sessionStorage.removeItem(HALF); } catch { /* 無痕模式 */ } },
};

export default function ResetPasswordPage() {
  const { ready, userId } = useAuth();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, flash] = useSaved();
  const [error, setError] = useState("");
  const [dead, setDead] = useState(false);
  const [done, setDone] = useState(false);
  const [used, setUsed] = useState(false);   // 連結已經用掉（已登入）、只差存新密碼
  const token = useLinkToken(() => { half.clear(); setUsed(false); setDead(false); setDone(false); setError(""); setBusy(false); });

  useEffect(() => { if (ready && token === null && userId && half.get() === userId) setUsed(true); }, [ready, token, userId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) { setError(`密碼至少要 ${MIN_PASSWORD} 個字`); return; }
    setError(""); setBusy(true);
    const auth = supabase().auth;
    if (!used) {
      if (!token) { setBusy(false); return; }
      const { data, error } = await attempt(() => auth.verifyOtp({ token_hash: token, type: "recovery" }));
      if (error) {
        setBusy(false);
        if (error.code === "otp_expired") setDead(true); else setError(authMessage(error));
        return;
      }
      setUsed(true); half.set(data?.user?.id ?? "");
      forgetDrive(); forgetDriveHere();   // 這台電腦可能原本是別人登入的
      window.history.replaceState(null, "", window.location.pathname);
    }
    // 換密碼時 Supabase 會把其他裝置都登出
    const { error } = await attempt(() => auth.updateUser({ password }));
    if (error) { setBusy(false); setError(authMessage(error)); return; }
    half.clear();
    await flash();
    setBusy(false); setDone(true);
  }

  async function leave() {
    setBusy(true); half.clear();
    await attempt(() => supabase().auth.signOut({ scope: "local" }));
    window.location.replace("/login");
  }

  if (done) {
    return (
      <AuthPage announce title="密碼換好了" intro="這台裝置已經登入，其他裝置要用新密碼重新登入。" back="/" backText="回首頁">
        {/* 用 <a> 整頁重新載入：畫面上不會留著前一個人的球隊 */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="btn btn-main btn-wide" href="/" style={{ minHeight: 48 }}>進入網站</a>
      </AuthPage>
    );
  }
  if (token === undefined || (!token && !used && !ready)) return <div className="narrow"><Loading /></div>;
  if ((!token && !used) || dead) {
    return (
      <AuthPage announce title="這個連結不能用" intro="連結過期了、已經用過，或沒有複製完整。再寄一次就好。">
        <Link className="btn btn-main btn-wide" href="/forgot-password" style={{ minHeight: 48 }}>再寄一次</Link>
      </AuthPage>
    );
  }
  return (
    <AuthPage title="設定新密碼" intro="存好之後，其他裝置都會登出。">
      {error && <ErrorBox text={error} />}
      {used && !busy && (
        <p className="status warn" role="status">
          這台裝置已經登入，但<b>密碼還沒換</b>。換一個密碼再存，或
          <button type="button" className="btn btn-text" onClick={leave}>先登出</button>
        </p>
      )}
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="label">新密碼（至少 {MIN_PASSWORD} 個字）
          <input className="field" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <SaveButton label="存新密碼" busyLabel="處理中…" doneLabel="存好了" busy={busy} saved={saved} disabled={!configured} style={{ minHeight: 48 }} />
      </form>
    </AuthPage>
  );
}
