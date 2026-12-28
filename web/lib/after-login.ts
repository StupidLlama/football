// 還沒登入就打開某一頁（例如 Discord 通知裡的連結）：先記住，登入後直接回到那一頁。只記在這個分頁。
import { homeFor, safeNext } from "./nav.ts";
import type { SeasonTeam } from "./seasons.ts";

const KEY = "fap.next";

export function rememberNext(path: string): void {
  try { sessionStorage.setItem(KEY, path); } catch { /* 無痕模式：登入後回首頁 */ }
}
export function forgetNext(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* 無痕模式 */ }
}
/** 登入後要去哪一頁：本來要看的那一頁，沒有就照球隊決定。還沒加入球隊的人一定先去加入。 */
export function afterLogin(teams: SeasonTeam[]): string {
  if (teams.length === 0) return homeFor(teams);
  try { return safeNext(sessionStorage.getItem(KEY)) ?? homeFor(teams); } catch { return homeFor(teams); }
}
