// v3.3 上次放影片的 Google 帳號：只記在這個瀏覽器，只用來告訴 Google 要用哪一個（有好幾個帳號的人才不用每次先選）。登出就清掉。
const KEY = "fap.drive.account";

export function driveAccount(): string {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}
/** 空字串 = 忘掉。無痕模式存不了就算了，下次再選一次。 */
export function setDriveAccount(email: string): void {
  try { if (email) localStorage.setItem(KEY, email); else localStorage.removeItem(KEY); } catch { /* 無痕模式 */ }
}
// 用 Google 登入網站的人，第一次放影片就先建議同一個帳號，不用再選一次。只在記憶體；真的用了哪一個，由 Google 回報後才記。
let siteGoogle = "";
export function setSiteGoogle(email: string): void { siteGoogle = email; }
/** 告訴 Google 先選哪個帳號：上次放影片的優先，再來是登入網站的 Google 帳號；用 Email 登入的人就讓他自己選。 */
export function accountHint(): string { return driveAccount() || siteGoogle; }

/** 登出：忘掉 Google 帳號，和每場比賽記住的那支影片（檔名、檔案編號；之後可以從 Drive 找回來）。 */
export function forgetDriveHere(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("fap.drive.")) localStorage.removeItem(k); } catch { /* 無痕模式 */ }
}
