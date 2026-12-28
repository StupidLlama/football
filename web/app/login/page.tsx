"use client";
// 登入：Google 或 Email。第一次用 Google 登入會自動建立帳號；Email 要先註冊、到信箱點確認。
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth";
import { afterLogin } from "@/lib/after-login";
import { configured, supabase } from "@/lib/supabase";
import { attempt, authMessage, clock, MIN_PASSWORD } from "@/lib/auth-text";
import { AuthPage } from "@/components/auth-page";
import { useEmailWait } from "@/components/email-wait";
import { RobotCheckBox, useRobotCheck } from "@/components/robot-check";
import { Icon } from "@/components/icons";
import { ErrorBox } from "@/components/ui";

/** 填對了：框裡右邊浮出一個勾。 */
const OkMark = ({ on }: { on: boolean }) => <span className={on ? "ok-mark on" : "ok-mark"} aria-hidden="true"><Icon name="check" size={20} width={2.5} /></span>;

export default function LoginPage() {
  const { session, teams } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [unconfirmed, setUnconfirmed] = useState("");   // 註冊了還沒點確認信的 Email：可以重寄
  const check = useRobotCheck();
  const wait = useEmailWait();
  const left = wait.left(unconfirmed);

  useEffect(() => {
    if (session && teams) router.replace(afterLogin(teams));
  }, [session, teams, router]);

  async function google() {
    setError(""); setBusy(true);
    const { error } = await supabase().auth.signInWithOAuth({
      provider: "google",
      // 每次都讓使用者選要用哪個 Google 帳號（有好幾個帳號的人才不會自動登入錯的）
      options: { redirectTo: `${window.location.origin}/`, queryParams: { prompt: "select_account" } },
    });
    if (error) { setError(authMessage(error)); setBusy(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(""); setInfo("");
    if (mode === "signup" && password.length < MIN_PASSWORD) { setError(`密碼至少要 ${MIN_PASSWORD} 個字`); return; }
    setBusy(true); setUnconfirmed("");
    const auth = supabase().auth, to = email.trim(), captchaToken = check.token;
    if (mode === "login") {
      const { error } = await attempt(() => auth.signInWithPassword({ email: to, password, options: { captchaToken } }));
      if (error) { setError(authMessage(error)); if (error.code === "email_not_confirmed") setUnconfirmed(to); }
    } else {
      const { data, error } = await attempt(() => auth.signUp({
        email: to, password, options: { emailRedirectTo: `${window.location.origin}/`, captchaToken },
      }));
      if (error) setError(authMessage(error));
      else if (!data?.session) {
        setInfo(`確認信會寄到 ${to}，點信裡的連結就完成註冊。沒收到的話看一下垃圾郵件；如果這個 Email 以前註冊過，不會再寄，請直接登入或按「忘記密碼」。`);
        setUnconfirmed(to); wait.sent(to);
      }
    }
    check.again();
    setBusy(false);
  }

  async function resend() {
    setError(""); setInfo(""); setBusy(true);
    const { error } = await attempt(() => supabase().auth.resend({
      type: "signup", email: unconfirmed, options: { emailRedirectTo: `${window.location.origin}/`, captchaToken: check.token },
    }));
    check.again();
    if (error) setError(authMessage(error));
    else { setInfo(`如果 ${unconfirmed} 還沒確認，確認信會再寄一次。以前就註冊過的不會寄，請直接登入或按「忘記密碼」。`); wait.sent(unconfirmed); }
    setBusy(false);
  }

  return (
    <AuthPage title={mode === "login" ? "登入" : "用 Email 註冊"} back="/" backText="回首頁"
      intro={mode === "login" ? "第一次用 Google 登入會自動建立帳號。" : "註冊後到信箱點確認連結，就可以登入。"}>
      {!configured && <ErrorBox text="網站還沒設定 Supabase（web/.env.local）。" />}
      {error && <div className="shake"><ErrorBox text={error} /></div>}
      {info && <p className="status ok" role="status">{info}</p>}
      {unconfirmed && (
        <button type="button" className="btn btn-line btn-wide" onClick={resend} disabled={busy || !check.ok || left > 0} style={{ marginBottom: 16 }}>
          {left > 0 ? `${clock(left)} 後可以重寄確認信` : "重寄確認信"}
        </button>
      )}

      <button type="button" className="btn btn-wide" onClick={google} disabled={busy || !configured}
        style={{ minHeight: 52, background: "var(--text)", color: "var(--ink)", fontSize: 16, fontWeight: 700 }}>
        用 Google 登入
      </button>
      <div className="faint" style={{ display: "flex", alignItems: "center", gap: 12, margin: "24px 0", fontSize: 13 }}>
        <span style={{ flex: 1, height: 1, background: "var(--line)" }} />或用 Email<span style={{ flex: 1, height: 1, background: "var(--line)" }} />
      </div>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="label ok-box">Email
          <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <OkMark on={/^\S+@\S+\.\S+$/.test(email.trim())} />
        </label>
        <label className="label ok-box">密碼{mode === "signup" && `（至少 ${MIN_PASSWORD} 個字）`}
          <input className="field" type="password" required minLength={mode === "signup" ? MIN_PASSWORD : undefined}
            autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
          <OkMark on={mode === "signup" && password.length >= MIN_PASSWORD} />
        </label>
        <RobotCheckBox check={check} />
        <button type="submit" className="btn btn-main" disabled={busy || !configured || !check.ok} style={{ minHeight: 48 }}>
          {busy ? "處理中…" : mode === "login" ? "用 Email 登入" : "註冊"}
        </button>
      </form>
      {mode === "login" && <Link className="btn btn-text" href="/forgot-password" style={{ margin: "8px 0 0 -6px", fontSize: 14 }}>忘記密碼？</Link>}
      <p className="faint" style={{ marginTop: 24, fontSize: 14 }}>
        登入後會請你看過並同意 <Link className="law" href="/privacy">隱私權政策</Link> 和 <Link className="law" href="/terms">服務條款</Link>。
      </p>
      <p className="faint" style={{ marginTop: 8, fontSize: 14 }}>
        {mode === "login" ? "還沒有帳號？" : "已經有帳號？"}
        <button type="button" className="btn btn-text" style={{ fontSize: 14 }}
          onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); setInfo(""); setUnconfirmed(""); }}>
          {mode === "login" ? "用 Email 註冊" : "回到登入"}
        </button>
      </p>
    </AuthPage>
  );
}
