// v3.3 上次放影片的 Google 帳號：只記在這個瀏覽器，只用來告訴 Google 要用哪一個（有好幾個帳號的人才不用每次先選）。登出就清掉。
const KEY = "fap.drive.account";

export function driveAccount(): string {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
}
/** 空字串 = 忘掉。無痕模式存不了就算了，下次再選一次。 */
export function setDriveAccount(email: string): void {
  try { if (email) localStorage.setItem(KEY, email); else localStorage.removeItem(KEY); } catch { /* 無痕模式 */ }
}
