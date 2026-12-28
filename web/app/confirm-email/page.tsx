"use client";
// 註冊的確認信：打開後按一下才算確認（有些信箱會先自動打開連結檢查）。換一台裝置打開也可以。
import Link from "next/link";
import { useState } from "react";
import { AuthPage } from "@/components/auth-page";
import { useLinkToken } from "@/components/link-token";
import { Loading } from "@/components/skeleton";
import { ErrorBox } from "@/components/ui";
import { attempt, authMessage } from "@/lib/auth-text";
import { forgetDriveHere } from "@/lib/drive-account";
import { forgetDrive } from "@/lib/drive-client";
import { configured, supabase } from "@/lib/supabase";

export default function ConfirmEmailPage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dead, setDead] = useState(false);

  const token = useLinkToken(() => { setDead(false); setError(""); setBusy(false); });

  async function confirm() {
    if (!token) return;
    setError(""); setBusy(true);
    const { error } = await attempt(() => supabase().auth.verifyOtp({ token_hash: token, type: "email" }));
    if (error) {
      setBusy(false);
      if (error.code === "otp_expired") setDead(true); else setError(authMessage(error));
      return;
    }
    forgetDrive(); forgetDriveHere();   // 這台電腦可能原本是別人登入的
    window.location.replace("/");       // 整頁重新載入：畫面上不會留著前一個人的球隊；首頁會帶到要去的那一頁
  }

  if (token === undefined) return <div className="narrow"><Loading /></div>;
  if (!token || dead) {
    return (
      <AuthPage announce title="這個連結不能用" intro="連結過期了、已經用過，或沒有複製完整。已經確認過的話直接登入就好；還沒確認的話，用 Email 登入一次，就可以重寄確認信。">
        <Link className="btn btn-main btn-wide" href="/login" style={{ minHeight: 48 }}>去登入</Link>
      </AuthPage>
    );
  }
  return (
    <AuthPage title="確認 Email" intro="按下面的按鈕，就完成註冊並登入。">
      {error && <ErrorBox text={error} />}
      <button type="button" className="btn btn-main btn-wide" onClick={confirm} disabled={busy || !configured} style={{ minHeight: 48 }}>
        {busy ? "處理中…" : "確認並登入"}
      </button>
    </AuthPage>
  );
}
