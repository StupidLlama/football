// 資料存取：所有跟 Supabase 的溝通都在這裡（翻譯層）。
// 讀資料用一般查詢（RLS 決定看得到哪些列）；加入、認領、送出能力表這類「動作」呼叫資料庫函式（rpc）。
// 注意：不用 PostgREST 的 embed（例如 teams(*)），每張表分開查再在這裡合併，比較好懂也好測。
import { supabase } from "./supabase";
import { everyRow } from "./pages";
import type { RpcResult } from "./status";
import type { Scores } from "./rating";
import type { CareerResult } from "./career";
import type { ProgressResult, TeamProgressResult } from "./progress";
import type { PracticeRow } from "./practice-import";
import type { CloudQuota } from "./cloud";
import type { MatchVideo, OurSide, VideoHint, VideoThumb, VideoTrack } from "./video";

export type Role = "player" | "coach";
export type Team = {
  id: string; code: string; name: string; season: string | null; league_name: string | null;
  /** v2.8：同一支隊伍的各個賽季共用 lineage_id；archived_at 有值 = 舊賽季（只能看） */
  lineage_id: string; prev_team_id: string | null; archived_at: string | null; created_at: string;
};
export type Membership = {
  team_id: string; user_id: string; role: Role; player_id: string | null; joined_at: string; career_shared: boolean;
  claim_player_id: string | null; claim_new_name: string | null; claim_at: string | null;
};
export type Player = {
  id: string; team_id: string; name: string; nickname: string; jersey_number: string | null; badge: "C" | "VC" | null;
  good_positions: string[]; bad_positions: string[]; weak_side: "" | "left" | "right"; message: string;
};
export type Rating = { player_id: string; scores: Scores; submitted_at: string; source: string };
export type Profile = { user_id: string; display_name: string; is_admin: boolean; policy_version: string | null; policy_accepted_at: string | null };
export type Guard = { team_id: string; user_id: string; failures: number; banned_at: string | null };
export type CoachCode = {
  id: string; hint: string; created_at: string; expires_at: string; revoked_at: string | null; uses: number;
  last_used_at: string | null;
};
export type Fixture = {
  id: string; day: string; start_time: string | null; end_time: string | null; home: string; away: string;
  round: number | null; match_no: number | null; home_score: number | null; away_score: number | null;
  referee: string; linesmen: string[]; note: string;
};
export type Duty = { id: string; fixture_id: string; role: "主審" | "邊審"; slot: number; player_id: string | null };
export type MyTeam = { team: Team; membership: Membership; banned: boolean };

// 球隊自己的比賽（v2.5 F7）：跟系際聯賽賽程（Fixture，上面）是兩件事，不要搞混。
// 狀態（即將進行／已結束）不存在這裡，用 kickoff 和 our_score 算（見 lib/matches.ts）。
export type Match = {
  id: string; team_id: string; opponent: string; kickoff: string; meet_at: string | null;
  location: string; jersey: string; size: 8 | 11; note: string;
  our_score: number | null; their_score: number | null; fixture_id: string | null;
  created_by: string | null; created_at: string; updated_at: string;
};
export type AttendanceAnswer = "in" | "out";
export type Attendance = {
  match_id: string; player_id: string; team_id: string; status: AttendanceAnswer; note: string;
  updated_by: string | null; updated_at: string;
};

// 練習行事曆（v2.7 F11）：固定練習在建立時就展開成一筆一筆，同一批共用 series_id。
// 狀態（即將進行／已結束）不存在這裡，用 starts_at 算（見 lib/practices.ts）。
export type Practice = {
  id: string; team_id: string; starts_at: string; ends_at: string; meet_at: string | null;
  location: string; title: string; content: string; note: string; series_id: string | null;
  created_by: string | null; created_at: string; updated_at: string;
};
export type PracticeAttendance = {
  practice_id: string; player_id: string; team_id: string; status: AttendanceAnswer; note: string;
  updated_by: string | null; updated_at: string;
};

// 隊伍聊天室（v2.6 F6）：parent_id 空的是主貼文；deleted_at 有值代表已刪除（body 清空、留下殼）。
export type MessageKind = "general" | "note" | "tactic";
export type Message = {
  id: string; team_id: string; author_id: string | null; parent_id: string | null; kind: MessageKind;
  body: string; lineup_id: string | null; pinned_at: string | null; edited_at: string | null;
  deleted_at: string | null; created_at: string;
};
// 讀到哪裡（未讀紅點、首頁「有新的置頂訊息」）：只看得到自己的那一列（RLS），沒有＝從來沒讀過。
export type ChatMeta = { lastReadAt: string | null; unread: number; newPinned: boolean };

export type TeamData = {
  team: Team; me: Membership; members: Membership[]; profiles: Profile[]; players: Player[]; ratings: Rating[];
  fixtures: Fixture[]; duties: Duty[]; guards: Guard[]; matches: Match[]; attendance: Attendance[];
  practices: Practice[]; practiceAttendance: PracticeAttendance[]; chat: ChatMeta;
  /** v3.0 比賽影片分析 */
  videos: MatchVideo[];
};

// 只選需要的欄位（coach_codes 的 salt、code_hash 根本沒有開放，select * 會被拒絕）
const COLS = {
  team: "id, code, name, season, league_name, lineage_id, prev_team_id, archived_at, created_at",
  membership: "team_id, user_id, role, player_id, joined_at, career_shared, claim_player_id, claim_new_name, claim_at",
  player: "id, team_id, name, nickname, jersey_number, badge, good_positions, bad_positions, weak_side, message",
  rating: "player_id, scores, submitted_at, source",
  profile: "user_id, display_name, is_admin, policy_version, policy_accepted_at",
  guard: "team_id, user_id, failures, banned_at",
  code: "id, hint, created_at, expires_at, revoked_at, uses, last_used_at",
  fixture: "id, day, start_time, end_time, home, away, round, match_no, home_score, away_score, referee, linesmen, note",
  duty: "id, fixture_id, role, slot, player_id",
  contact: "id, user_id, category, body, page, status, created_at, version, device, reply, replied_at, reply_read_at",
  match: "id, team_id, opponent, kickoff, meet_at, location, jersey, size, note, our_score, their_score, fixture_id, created_by, created_at, updated_at",
  attendance: "match_id, player_id, team_id, status, note, updated_by, updated_at",
  practice: "id, team_id, starts_at, ends_at, meet_at, location, title, content, note, series_id, created_by, created_at, updated_at",
  practiceAttendance: "practice_id, player_id, team_id, status, note, updated_by, updated_at",
  message: "id, team_id, author_id, parent_id, kind, body, lineup_id, pinned_at, edited_at, deleted_at, created_at",
  video: "id, team_id, match_id, file_name, status, progress, grade, reasons, width, height, fps, seconds, error, our_side, runner, created_at, updated_at",
  track: "id, video_id, team_id, track_no, team_side, color, first_s, last_s, seen_s, x, y, player_id, assigned_at, role, split_from, split_at",
  hint: "id, video_id, team_id, a_no, b_no, kind, t, score, answer, answered_by, answered_at",
  thumb: "video_id, track_no, idx, t, jpeg",
};

// 欄位清單是變數（COLS），supabase-js 沒辦法從字串推出型別，所以在這裡統一轉成我們自己定義的型別。
function must<T>(r: { data: unknown; error: { message: string } | null }, what: string): T {
  if (r.error) throw new Error(`讀取${what}失敗：${r.error.message}`);
  return (r.data ?? []) as T;
}

// ---------- 自己 ----------
export async function getProfile(userId: string): Promise<Profile> {
  const r = await supabase().from("profiles").select(COLS.profile).eq("user_id", userId).maybeSingle();
  if (r.error) throw new Error(`讀取個人資料失敗：${r.error.message}`);
  return (r.data as Profile | null) ?? { user_id: userId, display_name: "", is_admin: false, policy_version: null, policy_accepted_at: null };
}

export async function setDisplayName(userId: string, name: string): Promise<void> {
  const r = await supabase().from("profiles").update({ display_name: name }).eq("user_id", userId);
  if (r.error) throw new Error(r.error.message);
}

/** 我加入的球隊（照加入時間）。 */
export async function getMyTeams(userId: string): Promise<MyTeam[]> {
  const db = supabase();
  const ms = must<Membership[]>(await db.from("memberships").select(COLS.membership).eq("user_id", userId)
    .order("joined_at", { ascending: true }), "球隊");
  if (!ms.length) return [];
  const ids = ms.map((m) => m.team_id);
  const [teams, guards] = await Promise.all([
    db.from("teams").select(COLS.team).in("id", ids),
    db.from("coach_code_guard").select(COLS.guard).eq("user_id", userId),
  ]);
  const byId = new Map(must<Team[]>(teams, "球隊").map((t) => [t.id, t]));
  const banned = new Set(must<Guard[]>(guards, "封鎖狀態").filter((g) => g.banned_at).map((g) => g.team_id));
  return ms.filter((m) => byId.has(m.team_id))
    .map((m) => ({ team: byId.get(m.team_id)!, membership: m, banned: banned.has(m.team_id) }));
}

// ---------- 一支球隊的全部資料 ----------
export async function getTeamData(teamId: string, userId: string): Promise<TeamData | null> {
  const db = supabase();
  const chatMeta = getChatMeta(teamId, userId);   // 跟下面同時開始，不用排隊
  chatMeta.catch(() => {});                       // 錯誤在下面 await 時才處理
  const [team, members, players, ratings, fixtures, duties, guards, matches, attendance, practices, practiceAttendance, videos] = await Promise.all([
    db.from("teams").select(COLS.team).eq("id", teamId).maybeSingle(),
    db.from("memberships").select(COLS.membership).eq("team_id", teamId).order("joined_at", { ascending: true }),
    db.from("players").select(COLS.player).eq("team_id", teamId).order("name", { ascending: true }),
    everyRow((a, b) => db.from("ability_ratings").select(COLS.rating).eq("team_id", teamId).order("submitted_at", { ascending: false }).order("id").range(a, b)),
    db.from("fixtures").select(COLS.fixture).eq("team_id", teamId).order("day", { ascending: true }),
    db.from("duties").select(COLS.duty).eq("team_id", teamId),
    db.from("coach_code_guard").select(COLS.guard).eq("team_id", teamId),
    db.from("matches").select(COLS.match).eq("team_id", teamId).order("kickoff", { ascending: true }),
    everyRow((a, b) => db.from("attendance").select(COLS.attendance).eq("team_id", teamId).order("match_id").order("player_id").range(a, b)),
    db.from("practices").select(COLS.practice).eq("team_id", teamId).order("starts_at", { ascending: true }),
    everyRow((a, b) => db.from("practice_attendance").select(COLS.practiceAttendance).eq("team_id", teamId).order("practice_id").order("player_id").range(a, b)),
    db.from("match_videos").select(COLS.video).eq("team_id", teamId).order("created_at", { ascending: true }),
  ]);
  if (team.error) throw new Error(`讀取球隊失敗：${team.error.message}`);
  if (!team.data) return null;   // 不存在，或不是這一隊的成員（RLS 看不到）
  const ms = must<Membership[]>(members, "成員");
  const me = ms.find((m) => m.user_id === userId);
  if (!me) return null;
  const ids = ms.map((m) => m.user_id);
  const [names, chat] = await Promise.all([db.from("profiles").select(COLS.profile).in("user_id", ids), chatMeta]);
  const profiles = must<Profile[]>(names, "成員名稱");
  return {
    team: team.data as unknown as Team, me, members: ms, profiles,
    players: must<Player[]>(players, "球員"), ratings: must<Rating[]>(ratings, "能力自評"),
    fixtures: must<Fixture[]>(fixtures, "賽程"), duties: must<Duty[]>(duties, "裁判任務"),
    guards: must<Guard[]>(guards, "封鎖狀態"),
    matches: must<Match[]>(matches, "比賽"), attendance: must<Attendance[]>(attendance, "出席登記"),
    practices: must<Practice[]>(practices, "練習"),
    practiceAttendance: must<PracticeAttendance[]>(practiceAttendance, "練習出席"),
    videos: must<MatchVideo[]>(videos, "影片分析"),
    chat,
  };
}

/** 未讀數和「有沒有新置頂」：給側邊欄紅點、首頁待辦用（不用載整個聊天室才知道）。 */
async function getChatMeta(teamId: string, userId: string): Promise<ChatMeta> {
  const db = supabase();
  const readRes = await db.from("chat_reads").select("last_read_at").eq("team_id", teamId).eq("user_id", userId).maybeSingle();
  if (readRes.error) throw new Error(`讀取聊天室已讀狀態失敗：${readRes.error.message}`);
  const lastReadAt = (readRes.data as { last_read_at: string } | null)?.last_read_at ?? null;
  const since = lastReadAt ?? "1970-01-01T00:00:00Z";
  const [unreadRes, pinnedRes] = await Promise.all([
    db.from("messages").select("id", { count: "exact", head: true })
      .eq("team_id", teamId).is("deleted_at", null).neq("author_id", userId).gt("created_at", since),
    db.from("messages").select("id", { count: "exact", head: true })
      .eq("team_id", teamId).is("deleted_at", null).not("pinned_at", "is", null).gt("pinned_at", since),
  ]);
  if (unreadRes.error) throw new Error(`讀取聊天室未讀數失敗：${unreadRes.error.message}`);
  if (pinnedRes.error) throw new Error(`讀取聊天室置頂狀態失敗：${pinnedRes.error.message}`);
  return { lastReadAt, unread: unreadRes.count ?? 0, newPinned: (pinnedRes.count ?? 0) > 0 };
}

// ---------- 隊伍聊天室（v2.6 F6）----------
export const CHAT_POSTS = 30;      // 一次讀幾則貼文
const RECENT_REPLIES = 50;
const IDS = 100;                   // 網址長度有限，id 一次最多放這麼多

/**
 * 聊天室最新的 posts 則貼文。另外一定會有：全部的置頂、最近有人回覆的舊貼文，和這些貼文底下全部的回覆，
 * 所以新的內容不會因為貼文比較舊就看不到。hasMore = 還有更早的貼文。照時間舊到新（含已刪除的殼）。
 */
export async function getMessages(teamId: string, posts = CHAT_POSTS): Promise<{ messages: Message[]; hasMore: boolean }> {
  const db = supabase();
  const all = () => db.from("messages").select(COLS.message).eq("team_id", teamId);
  const newest = (from: number, to: number) => all().is("parent_id", null)
    .order("created_at", { ascending: false }).order("id").range(from, Math.min(to, posts));
  const [postRes, pinRes, replyRes] = await Promise.all([
    everyRow(newest),              // 多讀一則，才知道還有沒有更早的
    everyRow((a, b) => all().is("parent_id", null).not("pinned_at", "is", null).order("id").range(a, b)),
    all().not("parent_id", "is", null).order("created_at", { ascending: false }).order("id").limit(RECENT_REPLIES),
  ]);
  const latest = must<Message[]>(postRes, "聊天室訊息");
  const recent = must<Message[]>(replyRes, "聊天室訊息");
  const byId = new Map([...latest.slice(0, posts), ...must<Message[]>(pinRes, "聊天室訊息")].map((m) => [m.id, m]));
  const answered = [...new Set(recent.map((m) => m.parent_id!))];
  const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / IDS) }, (_, k) => ids.slice(k * IDS, (k + 1) * IDS));
  const wanted = [...new Set([...byId.keys(), ...answered])];
  const rest = await Promise.all([
    ...chunks(answered.filter((id) => !byId.has(id))).map((ids) => all().in("id", ids).order("id")),
    ...chunks(wanted).map((ids) => everyRow((a, b) => all().in("parent_id", ids).order("created_at").order("id").range(a, b))),
  ]);
  for (const r of rest) for (const m of must<Message[]>(r, "聊天室訊息")) byId.set(m.id, m);
  const messages = [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  return { messages, hasMore: latest.length > posts };
}

/** 即時訂閱這一隊的訊息變化（新發文、編輯、刪除、置頂）；回傳取消訂閱的函式。 */
export function subscribeMessages(teamId: string, onChange: () => void): () => void {
  const channel = supabase().channel(`messages-${teamId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `team_id=eq.${teamId}` }, onChange)
    .subscribe();
  return () => { supabase().removeChannel(channel); };
}

export async function postMessage(team: string, body: string, kind: MessageKind = "general",
  parent?: string | null, lineup?: string | null): Promise<RpcResult & { id?: string }> {
  return (await rpc("post_message", { team, body, kind, parent: parent ?? null, lineup: lineup ?? null })) as RpcResult & { id?: string };
}

export async function editMessage(message: string, body: string): Promise<RpcResult> {
  return rpc("edit_message", { message, body });
}

export async function deleteMessage(message: string): Promise<RpcResult> {
  return rpc("delete_message", { message });
}

export async function setPinned(message: string, pinned: boolean): Promise<RpcResult> {
  return rpc("set_pinned", { message, pinned });
}

export async function markChatRead(team: string): Promise<RpcResult> {
  return rpc("mark_chat_read", { team });
}

/** 球隊管理員：有沒有設定 Discord 通知（網址本身永遠不會傳到瀏覽器）。 */
export async function getChatDiscord(team: string): Promise<RpcResult & { configured?: boolean; updated_at?: string | null }> {
  return (await rpc("get_chat_discord", { team })) as RpcResult & { configured?: boolean; updated_at?: string | null };
}

/** url 傳空字串 = 關掉通知。 */
export async function setChatDiscord(team: string, url: string): Promise<RpcResult & { configured?: boolean }> {
  return (await rpc("set_chat_discord", { team, url })) as RpcResult & { configured?: boolean };
}

/** 管理專區「在聊天室提醒還沒填能力表的人」：發一則置頂筆記，列出名字（F9）。 */
export async function remindMissingRatings(team: string, names: string[]): Promise<RpcResult & { id?: string }> {
  if (!names.length) return { status: "invalid", detail: "目前沒有人還沒填能力表" };
  const body = `能力表還沒填的人：${names.join("、")}。記得抽空填一下，謝謝！`;
  const posted = await postMessage(team, body, "note");
  if (posted.status !== "ok" || !posted.id) return posted;
  const pinned = await setPinned(posted.id, true);
  return pinned.status === "ok" ? posted : { ...pinned, id: posted.id };
}

export async function getCoachCodes(teamId: string): Promise<CoachCode[]> {
  return must<CoachCode[]>(await supabase().from("coach_codes").select(COLS.code).eq("team_id", teamId)
    .order("created_at", { ascending: false }), "管理員碼");
}

/** 球員改自己的介紹（暱稱、給球隊的話、位置、弱腳）。名字、背號、隊長標記資料庫會擋。 */
export async function updateMyPlayer(playerId: string, fields: Partial<Pick<Player,
  "nickname" | "message" | "good_positions" | "bad_positions" | "weak_side">>): Promise<void> {
  const r = await supabase().from("players").update(fields).eq("id", playerId).select("id");
  if (r.error) throw new Error(isArchivedError(r.error.message) ? ARCHIVED_TEXT : r.error.message);
  if (!r.data || r.data.length === 0) throw new Error("沒有權限修改這位球員");
}

/** 球隊管理員新增名單上的球員（v2.6.1）。背號空白 = 還沒決定；badge 是 "C" / "VC" / null。 */
export async function addPlayer(team: string, name: string, jersey: string, badge: "C" | "VC" | null): Promise<RpcResult & { id?: string }> {
  return (await rpc("add_player", { team, name, jersey, badge })) as RpcResult & { id?: string };
}

/** 球隊管理員改球員的姓名、背號、隊長／副隊長（v2.6.1）。同隊背號、隊長、副隊長不能重複，資料庫會擋。 */
export async function editPlayer(player: string, name: string, jersey: string, badge: "C" | "VC" | null): Promise<RpcResult> {
  return rpc("edit_player", { player, name, jersey, badge });
}

// ---------- 動作（資料庫函式）----------
const ARCHIVED_TEXT = "這是舊賽季，只能看、不能修改；請到最新的賽季";

/** 舊賽季的守門員（資料庫 season_guard）擋下來的錯誤。 */
export function isArchivedError(msg: string): boolean {
  return msg.includes("season_archived");
}

export async function rpc(name: string, args: Record<string, unknown>): Promise<RpcResult> {
  const r = await supabase().rpc(name, args);
  if (r.error) {
    if (isArchivedError(r.error.message)) return { status: "archived" };
    return { status: "error", detail: `連線或權限錯誤：${r.error.message}` };
  }
  return (r.data ?? { status: "error" }) as RpcResult;
}

export const actions = {
  join: (code: string) => rpc("join_team", { team_code: code }),
  leave: (team: string) => rpc("leave_team", { team }),
  redeem: (team: string, code: string) => rpc("redeem_coach_code", { team, code }),
  claimPlayer: (team: string, player: string) => rpc("request_claim", { team, player }),
  claimNewName: (team: string, newName: string) => rpc("request_claim", { team, new_name: newName }),
  decideClaim: (team: string, member: string, approve: boolean) => rpc("decide_claim", { team, member, approve }),
  createCoachCode: (team: string, validDays = 7) => rpc("create_coach_code", { team, valid_days: validDays }),
  revokeCoachCode: (codeId: string) => rpc("revoke_coach_code", { code_id: codeId }),
  resetTeamCode: (team: string) => rpc("reset_team_code", { team }),
  unban: (team: string, member: string) => rpc("unban_coach_code", { team, member }),
  removeMember: (team: string, member: string) => rpc("remove_member", { team, member }),
  demoteCoach: (team: string, member: string) => rpc("demote_coach", { team, member }),
  createTeam: (name: string, season: string | null, leagueName: string | null) =>
    rpc("admin_create_team", { team_name: name, season, league_name: leagueName }),
  acceptPolicies: (version: string) => rpc("accept_policies", { version }),
  deleteMyAccount: () => rpc("delete_my_account", {}),
  deleteUnlinkedPlayer: (player: string) => rpc("delete_unlinked_player", { player }),
  exportMyData: () => rpc("export_my_data", {}),
  setCareerShared: (team: string, shared: boolean) => rpc("set_career_shared", { team, shared }),
  submitRating: (team: string, f: { scores: Scores; good: string[]; bad: string[]; weakSide: string; nickname: string; message: string }) =>
    rpc("submit_self_rating", { team, scores: f.scores, good: f.good, bad: f.bad, weak_side: f.weakSide,
                                nickname: f.nickname, message: f.message }),
};

// ---------- 比賽列表＋出賽登記（v2.5 F7）----------
export type SaveMatchInput = {
  team: string; match?: string | null; opponent: string; kickoff: string; meetAt?: string | null;
  location?: string; jersey?: string; size: 8 | 11; note?: string;
  ourScore?: number | null; theirScore?: number | null;
};

export async function saveMatch(input: SaveMatchInput): Promise<RpcResult & { id?: string }> {
  return (await rpc("save_match", {
    team: input.team, match: input.match ?? null, opponent: input.opponent, kickoff: input.kickoff,
    meet_at: input.meetAt ?? null, location: input.location ?? "", jersey: input.jersey ?? "", size: input.size,
    note: input.note ?? "", our_score: input.ourScore ?? null, their_score: input.theirScore ?? null,
  })) as RpcResult & { id?: string };
}

export async function deleteMatch(match: string): Promise<RpcResult> {
  return rpc("delete_match", { match });
}

/** 從系際聯賽賽程一鍵建立；回傳的 id 可能是剛建立的，也可能是本來就建過的那一場（existed: true）。 */
export async function matchFromFixture(team: string, fixture: string): Promise<RpcResult & { id?: string; existed?: boolean }> {
  return (await rpc("match_from_fixture", { team, fixture })) as RpcResult & { id?: string; existed?: boolean };
}

/** answer: null = 清掉登記（變回還沒回覆）。player 不填 = 登記自己；球隊管理員可以填任何人代登記。 */
export async function setAttendance(match: string, answer: AttendanceAnswer | null, note = "", player?: string | null):
  Promise<RpcResult & { answer?: AttendanceAnswer | null }> {
  return (await rpc("set_attendance", { match, answer, note, player: player ?? null })) as RpcResult & { answer?: AttendanceAnswer | null };
}

// ---------- 比賽影片分析（v3.0）----------
/** 球隊管理員建立一次影片分析；成功時 token 只會出現這一次（貼進 Colab 筆記本）。 */
/** v3.0.1：不用填檔名（Colab 會回報真的檔名）。 */
export async function createVideoJob(match: string): Promise<RpcResult & { id?: string; token?: string }> {
  return (await rpc("create_video_job", { match, file_name: "" })) as RpcResult & { id?: string; token?: string };
}

/** v3.1 一次分析的追蹤編號（看得最久的在前面）。 */
export async function getVideoTracks(video: string): Promise<VideoTrack[]> {
  const r = await supabase().from("video_tracks").select(COLS.track).eq("video_id", video).order("seen_s", { ascending: false });
  return must<VideoTrack[]>(r, "追蹤編號");
}

/** v3.1 球隊管理員：追蹤編號 = 哪位球員（null = 清掉）。 */
export async function assignVideoTrack(track: string, player: string | null): Promise<RpcResult> {
  return rpc("assign_video_track", { track, player });
}

/** v3.1.1 片段合併沒把握的地方（擦身而過的在前，再來是最像的）。 */
export async function getVideoHints(video: string): Promise<VideoHint[]> {
  const r = await supabase().from("video_track_hints").select(COLS.hint).eq("video_id", video)
    .order("kind", { ascending: true }).order("score", { ascending: false });
  return must<VideoHint[]>(r, "提示");
}

/** v3.1.2 小圖（只有球隊管理員讀得到；一般球員拿到空的）。 */
export async function getVideoThumbs(video: string): Promise<VideoThumb[]> {
  const r = await supabase().from("video_track_thumbs").select(COLS.thumb).eq("video_id", video);
  return must<VideoThumb[]>(r, "小圖");
}

/** v3.1.1 球隊管理員：好幾個編號一次對應到同一位球員（null = 全部清掉）。 */
export async function assignVideoTracks(tracks: string[], player: string | null): Promise<RpcResult> {
  return rpc("assign_video_tracks", { tracks, player });
}

/** v3.1.2 球隊管理員把一個編號從 at 秒切成兩個（之後是新的編號）。 */
export async function splitVideoTrack(track: string, at: number): Promise<RpcResult & { track_no?: number }> {
  return (await rpc("split_video_track", { track, at })) as RpcResult & { track_no?: number };
}

/** v3.1.2 球隊管理員選哪一隊是我們（unsure = 分不出來，null = 重新選）。 */
export async function setVideoSide(video: string, side: OurSide | null): Promise<RpcResult> {
  return rpc("set_video_side", { video, side });
}

/** v3.1.2 AI 分錯隊：把編號移到 A 隊、B 隊，或「不是場上球員」。 */
export async function moveVideoTracks(tracks: string[], side: "A" | "B" | "other"): Promise<RpcResult> {
  return rpc("move_video_tracks", { tracks, side });
}

/** v3.1.1 球隊管理員回答提示：yes / no，null = 收回回答。 */
export async function answerVideoHint(hint: string, answer: "yes" | "no" | null): Promise<RpcResult> {
  return rpc("answer_video_hint", { hint, answer });
}

/** 重新整理後連線碼不見了：產生一組新的，舊的立刻失效。 */
export async function renewVideoToken(video: string): Promise<RpcResult & { token?: string }> {
  return (await rpc("renew_video_token", { video })) as RpcResult & { token?: string };
}

export async function cancelVideoJob(video: string): Promise<RpcResult> {
  return rpc("cancel_video_job", { video });
}

/** 即時訂閱這一隊的影片分析進度；回傳取消訂閱的函式。 */
export function subscribeVideos(teamId: string, onChange: () => void): () => void {
  const channel = supabase().channel(`videos-${teamId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "match_videos", filter: `team_id=eq.${teamId}` }, onChange)
    .subscribe();
  return () => { supabase().removeChannel(channel); };
}

// ---------- 練習行事曆＋出席（v2.7 F11）----------
export type SavePracticeInput = {
  team: string; practice?: string | null; startsAt: string; endsAt: string; meetAt?: string | null;
  location?: string; title?: string; content?: string; note?: string;
  /** 要發的通知文字；toChat / toDiscord 有勾才會用到 */
  announce?: string; toChat?: boolean; toDiscord?: boolean;
};
/** 通知的結果：chat = 有沒有發到聊天室、discord = 有沒有推到 Discord（沒設定 Webhook 時勾了也只是不推）。 */
export type AnnounceResult = { chat?: boolean; discord?: boolean };

/** practice 不填 = 新增；填了 = 修改那一次（固定練習裡的一次也只改那一次）。 */
export async function savePractice(input: SavePracticeInput): Promise<RpcResult & AnnounceResult & { id?: string }> {
  return (await rpc("save_practice", {
    team: input.team, practice: input.practice ?? null, starts_at: input.startsAt, ends_at: input.endsAt,
    meet_at: input.meetAt ?? null, location: input.location ?? "", title: input.title ?? "", content: input.content ?? "",
    note: input.note ?? "", announce: input.announce ?? "", to_chat: !!input.toChat, to_discord: !!input.toDiscord,
  })) as RpcResult & AnnounceResult & { id?: string };
}

/** 一次建立一批（固定練習、AI 匯入）：整批先檢查，有一筆不對就整批都不建立，result.row 是第幾筆（從 1 開始）。 */
export async function savePractices(team: string, items: PracticeRow[], opts: {
  series?: boolean; announce?: string; toChat?: boolean; toDiscord?: boolean;
} = {}): Promise<RpcResult & AnnounceResult & { count?: number; row?: number; series_id?: string | null }> {
  return (await rpc("save_practices", {
    team, items, series: !!opts.series, announce: opts.announce ?? "", to_chat: !!opts.toChat, to_discord: !!opts.toDiscord,
  })) as RpcResult & AnnounceResult & { count?: number; row?: number; series_id?: string | null };
}

/** restOfSeries = true：刪掉同一個系列「從這一次開始、之後的」；之前練過的和出席紀錄留著。 */
export async function deletePractice(practice: string, restOfSeries = false): Promise<RpcResult & { deleted?: number }> {
  return (await rpc("delete_practice", { practice, rest_of_series: restOfSeries })) as RpcResult & { deleted?: number };
}

/** answer: null = 清掉登記。player 不填 = 登記自己；球隊管理員可以填任何人代登記。 */
export async function setPracticeAttendance(practice: string, answer: AttendanceAnswer | null, note = "", player?: string | null):
  Promise<RpcResult & { answer?: AttendanceAnswer | null }> {
  return (await rpc("set_practice_attendance", { practice, answer, note, player: player ?? null })) as RpcResult & { answer?: AttendanceAnswer | null };
}

// ---------- 組隊（v2.4）----------
export type LineupKind = "official" | "draft";
export type LineupRow = {
  id: string; team_id: string; owner_id: string | null; kind: LineupKind; name: string; size: number;
  formation: string; picks: Record<string, string | null>; locked: string[]; attending: string[];
  match_id: string | null;
  share_token: string | null; share_names: boolean; shared_at: string | null; created_at: string; updated_at: string;
};
const LINEUP_COLS = "id, team_id, owner_id, kind, name, size, formation, picks, locked, attending, match_id, "
  + "share_token, share_names, shared_at, created_at, updated_at";

/** 這一隊看得到的陣容：全部正式陣容 ＋ 自己的草稿（RLS 已經擋好，這裡不用再篩）。 */
export async function getLineups(teamId: string): Promise<LineupRow[]> {
  return must<LineupRow[]>(await supabase().from("lineups").select(LINEUP_COLS).eq("team_id", teamId)
    .order("updated_at", { ascending: false }), "陣容");
}

export type SaveLineupInput = {
  team: string; lineup?: string | null; kind: LineupKind; name: string; size: number; formation: string;
  picks: Record<string, string | null>; locked: string[]; attending: string[]; match?: string | null;
};

export async function saveLineup(input: SaveLineupInput): Promise<RpcResult & { id?: string }> {
  return (await rpc("save_lineup", {
    team: input.team, lineup: input.lineup ?? null, kind: input.kind, name: input.name, size: input.size,
    formation: input.formation, picks: input.picks, locked: input.locked, attending: input.attending,
    match: input.match ?? null,
  })) as RpcResult & { id?: string };
}

export async function deleteLineup(lineup: string): Promise<RpcResult> {
  return rpc("delete_lineup", { lineup });
}

export async function setLineupShare(lineup: string, shared: boolean, showNames = false, renew = false):
  Promise<RpcResult & { token?: string | null }> {
  return (await rpc("set_lineup_share", { lineup, shared, show_names: showNames, renew })) as RpcResult & { token?: string | null };
}

export type SharedLineup = {
  status: string; team_name?: string; season?: string | null; name?: string; size?: number; formation?: string;
  show_names?: boolean; updated_at?: string;
  match?: { opponent: string; kickoff: string } | null;
  slots?: Record<string, { number: string | null; name?: string } | null>;
};

/** 用分享碼看陣容：不用登入（走 anon），所以這裡直接呼叫 rpc，不經過需要 session 的 supabase() helper 的其他動作。 */
export async function getSharedLineup(token: string): Promise<SharedLineup> {
  const r = await supabase().rpc("get_shared_lineup", { token });
  if (r.error) return { status: "error" };
  return (r.data ?? { status: "error" }) as SharedLineup;
}

// ---------- 球員生涯（v2.3）----------
/** 在 team 這一隊看 player 的生涯：本人看得到自己所有隊伍；別人只看得到他「放進生涯」的隊伍＋這一隊。 */
export async function getCareer(team: string, player: string): Promise<CareerResult> {
  return (await rpc("get_career", { team, player })) as CareerResult;
}

// ---------- 賽季進步（v2.8）----------
/** 在 team 看 player 的進步：同一個系列（同一支隊伍的各賽季）自動串起來，同隊的人都看得到。 */
export async function getProgress(team: string, player: string): Promise<ProgressResult> {
  return (await rpc("get_progress", { team, player })) as ProgressResult;
}

/** 全隊的進步（排行榜用）：只有球隊管理員。 */
export async function getTeamProgress(team: string): Promise<TeamProgressResult> {
  return (await rpc("get_team_progress", { team })) as TeamProgressResult;
}

export type NewSeasonInput = {
  team: string; season: string; teamName?: string | null; keepJersey?: boolean; keepBadge?: boolean;
  notice?: string; toDiscord?: boolean;
};
/** 開新賽季：舊的一季封存（只能看），名單和帳號帶到新的一季。回傳新球隊的 id 和新的 Team ID（code）。 */
export async function startNewSeason(input: NewSeasonInput):
  Promise<RpcResult & { team_id?: string; code?: string; players?: number; members?: number; chat?: boolean; discord?: boolean }> {
  return (await rpc("start_new_season", {
    team: input.team, season: input.season, team_name: input.teamName ?? null,
    keep_jersey: input.keepJersey ?? true, keep_badge: input.keepBadge ?? true,
    notice: input.notice ?? null, to_discord: !!input.toDiscord,
  })) as RpcResult & { team_id?: string; code?: string; players?: number; members?: number; chat?: boolean; discord?: boolean };
}

// ---------- 選球隊頁的通知 ----------
export type TeamNote = { kind: "form" | "claim" | "pending" | "claims" | "match"; text: string; href: string };

/** 每一隊給我的提醒：還沒填能力表、還沒認領、等球隊管理員確認、（球隊管理員）待確認的認領、下一場比賽。 */
export async function getTeamNotes(all: MyTeam[], today: string): Promise<Record<string, TeamNote[]>> {
  const db = supabase();
  const out: Record<string, TeamNote[]> = {};
  const mine = all.filter((t) => !t.team.archived_at);   // 舊賽季只能看，不提醒
  if (!mine.length) return out;
  const linked = mine.map((t) => t.membership.player_id).filter((x): x is string => !!x);
  const coachTeams = mine.filter((t) => t.membership.role === "coach").map((t) => t.team.id);
  const [ratings, claims, fixtures] = await Promise.all([
    linked.length ? db.from("ability_ratings").select("player_id").in("player_id", linked) : Promise.resolve({ data: [], error: null }),
    coachTeams.length ? db.from("memberships").select("team_id, claim_player_id, claim_new_name").in("team_id", coachTeams)
      : Promise.resolve({ data: [], error: null }),
    db.from("fixtures").select("team_id, day, start_time, home, away").in("team_id", mine.map((t) => t.team.id))
      .gte("day", today).order("day", { ascending: true }),
  ]);
  const rated = new Set(must<{ player_id: string }[]>(ratings, "能力自評").map((r) => r.player_id));
  const claimRows = must<{ team_id: string; claim_player_id: string | null; claim_new_name: string | null }[]>(claims, "認領");
  const fx = must<{ team_id: string; day: string; start_time: string | null; home: string; away: string }[]>(fixtures, "賽程");
  for (const { team, membership: m } of mine) {
    const notes: TeamNote[] = [];
    const base = `/t/${team.id}`;
    if (m.player_id && !rated.has(m.player_id)) notes.push({ kind: "form", text: "還沒填這一季的能力表", href: `${base}/form` });
    if (!m.player_id && (m.claim_player_id || m.claim_new_name)) notes.push({ kind: "pending", text: "認領申請等球隊管理員確認中", href: base });
    if (!m.player_id && !m.claim_player_id && !m.claim_new_name) notes.push({ kind: "claim", text: "還沒找到名單上的自己", href: `${base}/claim` });
    const n = claimRows.filter((c) => c.team_id === team.id && (c.claim_player_id || c.claim_new_name)).length;
    if (n) notes.push({ kind: "claims", text: `${n} 個認領等你確認`, href: `${base}/coach?tab=members` });
    const us = team.league_name;
    const next = fx.find((f) => f.team_id === team.id && (!us || f.home === us || f.away === us));
    if (next && us) {
      const opp = next.home === us ? next.away : next.home;
      notes.push({ kind: "match", text: `${next.day.slice(5).replace("-", "/")} ${next.start_time?.slice(0, 5) ?? ""} vs ${opp}`.replace("  ", " "), href: `${base}/home` });
    }
    out[team.id] = notes;
  }
  return out;
}

/** 球隊管理員改球隊資料（名稱、賽季、聯賽賽程表上的隊名）。Team ID 要用 actions.resetTeamCode。 */
export async function updateTeam(teamId: string, fields: { name: string; season: string | null; league_name: string | null }): Promise<void> {
  const r = await supabase().from("teams").update(fields).eq("id", teamId).select("id");
  if (r.error) throw new Error(isArchivedError(r.error.message) ? ARCHIVED_TEXT : r.error.message);
  if (!r.data || r.data.length === 0) throw new Error("只有這一隊的球隊管理員可以改");
}

// ---------- 意見回饋（v2.2.1 的「聯絡我們」在 v2.9 升級成意見回饋，同一張表） ----------
export type ContactMessage = {
  id: string; user_id: string | null; category: string; body: string; page: string;
  status: "new" | "doing" | "done"; created_at: string;
  version: string; device: string; reply: string; replied_at: string | null; reply_read_at: string | null;
};
export const CONTACT_CATEGORIES: [string, string][] = [["bug", "網站壞掉了"], ["suggestion", "建議"], ["privacy", "個資、帳號"], ["other", "其他"]];

/** v3.3 網站的雲端分析設定好了嗎（沒設定就只顯示 Colab 的做法）。 */
export async function cloudReady(): Promise<boolean> {
  try { return ((await (await fetch("/api/analyse")).json()) as { ready?: boolean }).ready === true; } catch { return false; }
}

/** 呼叫網站自己的 /api/analyse：雲端的鑰匙不能給瀏覽器看到，所以經過伺服器。 */
async function callAnalyse<T extends RpcResult>(body: object): Promise<T | RpcResult> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: "unauthenticated" };
  try {
    const r = await fetch("/api/analyse", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return (await r.json()) as T;
  } catch {
    return { status: "error", detail: "連不到網站的伺服器，請稍後再試。" };
  }
}

/** v3.3 請雲端開始分析 Drive 裡的影片。 */
/** consent：上傳的人勾了「影片裡的球員都同意」；沒勾伺服器不收。 */
export const startCloudJob = (match: string, file: string, google: string): Promise<RpcResult> => callAnalyse({ match, file, google, consent: true });

/** v3.3 分析跑完時 Google 的允許已經過期，結果先留在雲端：請雲端現在放進 Drive。saved = 真的有一份在等。 */
export const collectResult = (match: string, video: string, file: string, google: string): Promise<RpcResult & { saved?: boolean }> =>
  callAnalyse<RpcResult & { saved?: boolean }>({ collect: true, match, video, file, google });

/** v3.3 這一隊還剩多少雲端額度（球隊管理員才問得到）；讀不到就回 null，不擋人，開始的時候資料庫還會再檢查。 */
export async function getCloudQuota(team: string): Promise<CloudQuota | null> {
  try {
    const r = await rpc("get_cloud_quota", { team });
    return r.status === "ok" ? (r as unknown as CloudQuota) : null;
  } catch { return null; }
}

/** v3.3 上傳之前先問：雲端連得到、鑰匙對嗎？不建立分析、不開顯示卡。 */
export const pingCloud = (match: string): Promise<RpcResult> => callAnalyse({ check: true, match });

export type CloudCheck = RpcResult & { drive?: string; reply?: string; site?: boolean };
/** v3.3 測試連線：雲端讀 Drive 裡的小檔、寫一個回來、連一次網站的資料庫。不建立分析、不開顯示卡。 */
export const checkCloud = (match: string, file: string, google: string): Promise<CloudCheck> => callAnalyse<CloudCheck>({ check: true, match, file, google });

/** 送出回饋：經過網站自己的伺服器（存進資料庫，再通知網站管理員的 Discord）。 */
export async function sendContact(category: string, body: string, page: string, version = "", device = ""): Promise<RpcResult> {
  const { data } = await supabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: "unauthenticated" };
  try {
    const r = await fetch("/api/contact", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ category, body, page, version, device }),
    });
    return (await r.json()) as RpcResult;
  } catch {
    return { status: "error", detail: "連不到伺服器，請稍後再試" };
  }
}

/** 網站管理員：最近的回饋（RLS：網站管理員看得到全部）。 */
export async function getContactMessages(): Promise<ContactMessage[]> {
  return must<ContactMessage[]>(await supabase().from("contact_messages").select(COLS.contact)
    .order("created_at", { ascending: false }).limit(200), "意見回饋");
}

/** 我送過的回饋（網站管理員也只看自己的）。 */
export async function getMyFeedback(userId: string): Promise<ContactMessage[]> {
  return must<ContactMessage[]>(await supabase().from("contact_messages").select(COLS.contact)
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(100), "我的回饋");
}

export const feedbackActions = {
  setStatus: (message: string, status: "new" | "doing" | "done") => rpc("set_feedback_status", { message, status }),
  reply: (message: string, reply: string, nextStatus: "" | "new" | "doing" | "done" = "") =>
    rpc("reply_feedback", { message, reply, next_status: nextStatus }),
  markRead: () => rpc("mark_feedback_read", {}),
};
