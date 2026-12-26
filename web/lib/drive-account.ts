// v3.3 上次放影片的 Google 帳號：只記在這個瀏覽器，只用來告訴 Google 要用哪一個（有好幾個帳號的人才不用每次先選）。登出就清掉。
const KEY = "fap.drive.account";

export function driveAccount(): string {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}
/** 空字串 = 忘掉。無痕模式存不了就算了，下次再選一次。 */
export function setDriveAccount(email: string): void {
  try { if (email) localStorage.setItem(KEY, email); else localStorage.removeItem(KEY); } catch { /* 無痕模式 */ }
}
/** 登出：忘掉 Google 帳號，和每場比賽記住的那支影片（檔名、檔案編號；之後可以從 Drive 找回來）。 */
export function forgetDriveHere(): void {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("fap.drive.")) localStorage.removeItem(k); } catch { /* 無痕模式 */ }
}
