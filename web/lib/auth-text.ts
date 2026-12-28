// 登入、註冊、忘記密碼：把 Supabase 的錯誤翻成看得懂的話，和信裡連結的格式。
// 純計算，不 import React / Supabase（node --test 可以直接測）。

export const MIN_PASSWORD = 8;
/** 同一個人兩封信最少隔幾秒。要跟 Supabase 的「Minimum interval per user」一樣（docs/V3_3_2_SETUP.md）。 */
export const EMAIL_WAIT_SECONDS = 300;

const OFFLINE = /failed to fetch|network|load failed/i;

export type AuthErr = { message?: string; code?: string; status?: number } | null | undefined;

/** 登入、註冊的錯誤 → 中文 */
export function authMessage(e: AuthErr): string {
  const m = e?.message ?? "", c = e?.code ?? "";
  if (c === "captcha_failed" || /captcha/i.test(m)) return "機器人檢查沒有通過，請再試一次";
  if (c === "over_email_send_rate_limit" || /email rate limit|you can only request this after/i.test(m))
    return "信剛剛寄過，或這個小時寄的信已經到上限。請晚一點再試，或改用 Google 登入";
  if (c === "invalid_credentials" || /invalid login credentials/i.test(m)) return "Email 或密碼不對";
  if (c === "email_not_confirmed" || /email not confirmed/i.test(m)) return "這個 Email 還沒確認，請到信箱點確認連結";
  if (c === "user_already_exists" || c === "email_exists" || /already registered|already been registered/i.test(m)) return "這個 Email 已經註冊過了，請直接登入";
  if (c === "same_password" || /should be different from the old/i.test(m)) return "新密碼不能跟舊的一樣";
  if (/password should be at least/i.test(m)) return `密碼至少要 ${MIN_PASSWORD} 個字`;
  if (c === "weak_password") return "這個密碼太好猜，或曾經在別的網站外洩過，請換一個";
  if (c === "otp_expired" || /expired or is invalid/i.test(m)) return "這個連結過期了，或已經用過";
  if (/rate limit|too many/i.test(m) || e?.status === 429) return "嘗試太多次了，請稍後再試";
  if (/provider is not enabled/i.test(m)) return "這個登入方式還沒開啟，請找網站管理員";
  if (c === "email_address_invalid" || c === "validation_failed") return "這個 Email 的格式不對，請檢查一下";
  if (c === "email_address_not_authorized" || /sending .*email/i.test(m)) return "寄信的服務暫時有問題，請晚一點再試，或改用 Google 登入";
  if (OFFLINE.test(m)) return "連不上網路，請檢查網路後再試一次";
  return `沒有成功：${m || "請再試一次"}`;
}

/**
 * 忘記密碼送出後要說什麼。不管這個 Email 有沒有帳號，都說一樣的話。
 * 沒有帳號時 Supabase 一定回成功；寄信那一段的錯誤（太快、到上限、寄不出去）只有真的有帳號才會發生，
 * 所以只有跟帳號無關的錯誤才說沒送出去，其他一律說一樣的話。
 */
export function resetReply(e: AuthErr): { sent: boolean; text: string } {
  const c = e?.code ?? "", m = e?.message ?? "";
  const unrelated = c === "captcha_failed" || c === "over_request_rate_limit" || c === "validation_failed" || c === "email_address_invalid" || OFFLINE.test(m);
  if (e && unrelated) return { sent: false, text: authMessage(e) };
  return { sent: true, text: "如果這個 Email 有帳號，重設密碼的信會寄到信箱。沒收到的話看一下垃圾郵件，或過一陣子再試；一直沒收到，可以改用同一個 Email 的 Google 帳號登入。" };
}

/**
 * 信裡的連結長這樣：/reset-password#t=xxxx。放在 # 後面，不會送到網站主機，也就不會留在連線紀錄裡。
 * 格式不對就當作沒有。
 */
export function linkToken(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, "")).get("t") ?? "";
  return /^[A-Za-z0-9_-]{20,200}$/.test(t) ? t : null;
}

/** 還要等幾秒才能再寄一次 */
export function waitLeft(sentAt: number | null, now: number): number {
  if (sentAt === null) return 0;
  return Math.max(0, Math.ceil(EMAIL_WAIT_SECONDS - (now - sentAt) / 1000));
}

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 執行一個登入動作；supabase-js 丟出來的例外也變成一般的錯誤，按鈕才不會卡在「處理中」。 */
export async function attempt<T extends { error: AuthErr }>(run: () => Promise<T>): Promise<T | { error: NonNullable<AuthErr>; data?: undefined }> {
  try { return await run(); } catch (e) { return { error: { message: e instanceof Error ? e.message : String(e) } }; }
}
