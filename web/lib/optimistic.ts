// 先改畫面、再等資料庫（v3.3）：這裡只算「改完之後長什麼樣子」，不碰畫面和資料庫。
// 用法在 lib/team.tsx 的 optimistic()：存成功就留著，失敗就拿掉那一筆，畫面回到原本的樣子。
import type { AttendanceAnswer, TeamData } from "./api.ts";
import { cleanJersey, type RosterInput } from "./roster.ts";

export type Change = (d: TeamData) => TeamData;
export type Pending = { id: number; change: Change };

/** 資料庫的內容＋還在存的修改 = 畫面要顯示的。 */
export const withPending = (d: TeamData, pending: Pending[]): TeamData => pending.reduce((x, p) => p.change(x), d);

const stamp = (d: TeamData, status: AttendanceAnswer) =>
  ({ team_id: d.team.id, status, note: "", updated_by: d.me.user_id, updated_at: new Date().toISOString() });

/** 登記一場比賽；null = 清掉。 */
export const answerMatch = (match: string, player: string, next: AttendanceAnswer | null): Change => (d) => {
  const rest = d.attendance.filter((a) => a.match_id !== match || a.player_id !== player);
  return { ...d, attendance: next ? [...rest, { match_id: match, player_id: player, ...stamp(d, next) }] : rest };
};

/** 登記一次練習；null = 清掉。 */
export const answerPractice = (practice: string, player: string, next: AttendanceAnswer | null): Change => (d) => {
  const rest = d.practiceAttendance.filter((a) => a.practice_id !== practice || a.player_id !== player);
  return { ...d, practiceAttendance: next ? [...rest, { practice_id: practice, player_id: player, ...stamp(d, next) }] : rest };
};

const rosterFields = (f: RosterInput) => ({ name: f.name.trim(), jersey_number: cleanJersey(f.jersey), badge: f.badge });

export const editRoster = (player: string, f: RosterInput): Change => (d) =>
  ({ ...d, players: d.players.map((p) => (p.id === player ? { ...p, ...rosterFields(f) } : p)) });

/** 我改自己的暱稱、話、位置、弱腳。 */
export const editMine = (player: string, f: Partial<Pick<TeamData["players"][number], "nickname" | "message" | "good_positions" | "bad_positions" | "weak_side">>): Change => (d) =>
  ({ ...d, players: d.players.map((p) => (p.id === player ? { ...p, ...f } : p)) });

export const removeFromRoster = (player: string): Change => (d) =>
  ({ ...d, players: d.players.filter((p) => p.id !== player) });

/** 讀過聊天室了：紅點馬上消失，不用重讀整支球隊。 */
export const chatRead = (at: string): Change => (d) => ({ ...d, chat: { lastReadAt: at, unread: 0, newPinned: false } });

/** 同一個東西連續按好幾次：一個一個送，資料庫最後留下的才會是最後按的那一個。 */
export function inOrder() {
  const last = new Map<string, Promise<unknown>>();
  return <T>(key: string, send: () => Promise<T>): Promise<T> => {
    const run = (last.get(key) ?? Promise.resolve()).then(send, send);
    last.set(key, run);
    const done = () => { if (last.get(key) === run) last.delete(key); };
    run.then(done, done);
    return run;
  };
}
