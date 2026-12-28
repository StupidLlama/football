// 記住「這個人在這台裝置同意過目前的政策」：下次打開球隊頁，可以跟個人資料同時開始讀球隊資料，不用排隊。
// 只是為了快，不是權限：個人資料讀到以後還是以資料庫的為準（lib/team.tsx、components/guard.tsx），看不看得到資料由 RLS 決定。
import { needsConsent, POLICY_VERSION } from "./policies.ts";

const KEY = "fap.policyOk";

export function rememberPolicy(userId: string, version: string | null) {
  try { if (!needsConsent(version)) localStorage.setItem(KEY, `${userId} ${POLICY_VERSION}`); else localStorage.removeItem(KEY); } catch { /* 無痕模式：就照順序讀 */ }
}
export function agreedHere(userId: string | null): boolean {
  try { return !!userId && localStorage.getItem(KEY) === `${userId} ${POLICY_VERSION}`; } catch { return false; }
}
export function forgetPolicy() {
  try { localStorage.removeItem(KEY); } catch { /* 沒有就算了 */ }
}
