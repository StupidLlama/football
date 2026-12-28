"use client";
// 忘記密碼：輸入 Email，寄重設密碼的信。不管有沒有這個帳號，畫面都說一樣的話。
import { useState, type FormEvent } from "react";
import { AuthPage } from "@/components/auth-page";
import { useEmailWait } from "@/components/email-wait";
import { RobotCheckBox, useRobotCheck } from "@/components/robot-check";
import { ErrorBox } from "@/components/ui";
import { attempt, clock, resetReply } from "@/lib/auth-text";
import { configured, supabase } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const check = useRobotCheck();
  const wait = useEmailWait();
  const left = wait.left(email);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(""); setInfo(""); setBusy(true);
    const { error } = await attempt(() => supabase().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`, captchaToken: check.token,
    }));
    check.again();
    const r = resetReply(error);
    if (r.sent) { setInfo(r.text); wait.sent(email); } else setError(r.text);
    setBusy(false);
  }

  return (
    <AuthPage title="忘記密碼" intro="輸入註冊用的 Email，我們寄一個連結給你設定新密碼。用 Google 登入的人不需要密碼。">
      {error && <ErrorBox text={error} />}
      {info && <p className="status ok" role="status">{info}</p>}
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="label">Email
          <input className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <RobotCheckBox check={check} />
        <button type="submit" className="btn btn-main" disabled={busy || !configured || !check.ok || left > 0} style={{ minHeight: 48 }}>
          {busy ? "處理中…" : left > 0 ? `${clock(left)} 後可以再寄` : "寄重設密碼的信"}
        </button>
      </form>
    </AuthPage>
  );
}
