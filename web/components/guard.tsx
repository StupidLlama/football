"use client";
// 要登入才能看的頁面：還沒登入 → 登入頁；還沒同意目前版本的政策 → 同意頁。
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { forgetNext, rememberNext } from "@/lib/after-login";
import { useAuth } from "@/lib/auth";
import { needsConsent } from "@/lib/policies";
import { configured } from "@/lib/supabase";
import { Loading } from "./skeleton";
import { ErrorBox } from "./ui";

export function RequireLogin({ children, skipConsent = false, loading }: { children: ReactNode; skipConsent?: boolean; loading?: ReactNode }) {
  const { ready, session, teams, profile, error, reload } = useAuth();
  const router = useRouter();
  const path = usePathname() ?? "/";
  const was = useRef(false);
  const mustConsent = !skipConsent && !!profile && needsConsent(profile.policy_version);

  useEffect(() => {
    if (session) { was.current = true; return; }
    if (!configured || !ready) return;
    if (!was.current) rememberNext(path + window.location.search);   // 剛按了登出的人不用記：下一個登入的可能是別人
    router.replace("/login");
  }, [ready, session, router, path]);
  const inside = !!session && !!teams && !!profile && !mustConsent;
  useEffect(() => { if (inside) forgetNext(); }, [inside]);
  useEffect(() => {
    if (mustConsent) router.replace(`/consent?next=${encodeURIComponent(path)}`);
  }, [mustConsent, path, router]);

  if (!configured) return <div className="narrow"><ErrorBox text="網站還沒設定 Supabase（web/.env.local）。" /></div>;
  if (error) return <div className="narrow"><ErrorBox text={error} onRetry={reload} /></div>;
  if (!ready || !session || !teams || !profile || mustConsent) return <>{loading ?? <div className="narrow"><Loading /></div>}</>;
  return <>{children}</>;
}
