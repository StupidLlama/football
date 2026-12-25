// v3.3 「影片分析」頁（純計算）：列出哪些比賽、每一場現在到哪一步。
import type { Match } from "./api.ts";
import { splitGames } from "./matches.ts";
import { isActive, latestVideo, videoLabel, type MatchVideo } from "./video.ts";

/** 手機：螢幕短的那一邊不到 600（iPad mini 是 744）。看的是螢幕，不是視窗：電腦把視窗縮小還是可以用。 */
export const isSmallScreen = (width: number, height: number) => Math.min(width, height) < 600;

/** 球隊管理員：所有踢完的比賽；其他人：只有分析過的。最近的在前面。 */
export function rowsToAnalyse<T extends Pick<Match, "id" | "kickoff" | "our_score">>(matches: T[], videos: MatchVideo[], now: Date, manage: boolean): T[] {
  return splitGames(matches, now).done.filter((m) => manage || latestVideo(videos, m.id) !== null);
}

export type State = { text: string; tone: "ready" | "busy" | "todo" | "bad" };

/** 一場比賽旁邊的一句話 = 按下去會發生什麼。stored = 影片已經在 Drive（而且可以用雲端）。 */
export function analyseState(video: MatchVideo | null, stored: boolean, manage: boolean): State {
  if (isActive(video)) return { text: videoLabel(video), tone: "busy" };
  if (video?.status === "done" && video.grade !== "reject") return { text: "分析好了，看結果", tone: "ready" };
  if (video) return { text: videoLabel(video) || "分析失敗", tone: "bad" };
  if (!manage) return { text: "還沒有影片", tone: "todo" };
  return stored ? { text: "影片已經上傳，按了就開始分析", tone: "todo" } : { text: "上傳影片", tone: "todo" };
}

/** 選了這場要不要自己開始：影片已經在 Drive、而且從來沒分析過（失敗過的要自己按，才不會一直重跑花掉額度）。 */
export const startsAlone = (picked: boolean, cloud: boolean, stored: boolean, video: MatchVideo | null) => picked && cloud && stored && video === null;
