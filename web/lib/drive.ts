// v3.3 把比賽影片從瀏覽器直接上傳到使用者自己的 Google Drive（純計算：網址、分段、檢查、文字；網路在 drive-client.ts）。
// 影片不經過我們的網站：瀏覽器 → Google。權限只要 drive.file（只看得到這個網站建立或使用者選過的檔案）。

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const DRIVE_FOLDER = "Football Analysis Potato";
export const CALLBACK_PATH = "/drive-callback";
export const CHANNEL = "fap.drive";
/** 每段 16 MB：Google 規定要是 256 KB 的倍數。斷線時最多重傳一段。 */
export const CHUNK = 16 * 1024 * 1024;
export const MAX_BYTES = 20 * 1024 ** 3;
const EXTENSIONS = ["mp4", "mov", "m4v", "mkv"];

/** Google 的同意畫面。state 是隨機字串，回來時要一樣才收（防止別人塞假的權杖）。
 *  account = 上次用的 Google 帳號：先告訴 Google，有好幾個帳號的人才不用每次先選帳號、再按允許。 */
export function authUrl(clientId: string, origin: string, state: string, account = ""): string {
  const q = new URLSearchParams({
    client_id: clientId, redirect_uri: origin + CALLBACK_PATH, response_type: "token", scope: DRIVE_SCOPE, state,
    ...(account ? { login_hint: account } : {}),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export type DriveAnswer = { state: string; token: string | null; error: string | null; seconds: number };

/** 同意畫面跳回來時，網址 # 後面的內容。沒有勾 Drive 權限也算沒同意。 */
export function parseCallback(hash: string): DriveAnswer {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const token = q.get("access_token");
  const granted = (q.get("scope") ?? "").split(" ").includes(DRIVE_SCOPE);
  const error = q.get("error") ?? (!token ? "no_token" : granted ? null : "no_scope");
  return { state: q.get("state") ?? "", token: error ? null : token, error, seconds: Number(q.get("expires_in")) || 3600 };
}

/** Google 給的權杖和到期時間（毫秒）。 */
export type DriveGrant = { token: string; until: number };
/** 上傳完記在瀏覽器裡的那一支（只有檔案編號、檔名、大小；權杖不存）：重新整理以後不用再選一次檔案。 */
/** consented = 上傳的人勾「球員都同意」的時間（Drive 檔案的 appProperties potatoConsent）；沒有就是還沒勾過。 */
export type Stored = { id: string; name: string; size: string; consented?: string };
export function readStored(text: string | null): Stored | null {
  try {
    const d = JSON.parse(text ?? "null");
    if (!(/^[A-Za-z0-9_-]{10,200}$/.test(d?.id) && typeof d.name === "string" && typeof d.size === "string" && /^\d+$/.test(d.size))) return null;
    return { id: d.id, name: d.name, size: d.size, ...(consentTime(d.consented) ? { consented: d.consented } : {}) };
  } catch { return null; }
}
/** 同意的時間（ISO 格式）才算數。 */
export const consentTime = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(v);
/** Drive 回來的檔案 → 記在瀏覽器的樣子（帶上有沒有勾過同意）。 */
export function withConsent(f: Stored & { appProperties?: { potatoConsent?: string } }): Stored {
  const at = f.appProperties?.potatoConsent;
  return { id: f.id, name: f.name, size: String(f.size), ...(consentTime(at) ? { consented: at } : {}) };
}
/** 勾選框的字（上傳和開始分析前都要勾）。 */
export const CONSENT_TEXT = "我確認影片裡的球員都同意拿來分析；未滿 18 歲的，已經取得他們父母或法定代理人的同意。";
/** Drive 裡屬於一場比賽的檔案：影片（沒有標種類），和雲端放回來的追蹤結果（potatoKind = stitched）。最新的在前面。 */
export type MatchFile = Stored & { appProperties?: { potatoKind?: string; potatoVideo?: string; potatoRun?: string; potatoConsent?: string } };
export const onlyVideos = (files: MatchFile[]) => files.filter((f) => !f.appProperties?.potatoKind);
/** 這一次分析（run）的影片和追蹤結果。結果還沒放進 Drive 就是 null。沒有標是哪一次的舊檔案，拿最新的那份。 */
export function pairOf(files: MatchFile[], run: string): { video: MatchFile; result: MatchFile | null } | null {
  const videos = onlyVideos(files), results = files.filter((f) => f.appProperties?.potatoKind === "stitched");
  const result = results.find((f) => f.appProperties?.potatoRun === run) ?? results.find((f) => !f.appProperties?.potatoRun) ?? null;
  const video = videos.find((v) => v.id === result?.appProperties?.potatoVideo);
  if (video) return { video, result };
  return videos[0] ? { video: videos[0], result: null } : null;
}

/** 開始雲端分析前，權杖至少要剩 15 分鐘：雲端要排隊、下載影片。上傳很久的話會不夠，要請使用者再允許一次。 */
export const enoughTime = (grant: DriveGrant | null, now: number = Date.now()): grant is DriveGrant =>
  !!grant && grant.until - now > 15 * 60_000;

export function answerText(error: string): string {
  if (error === "access_denied") return "你沒有允許 Google Drive 權限，所以還沒上傳。";
  if (error === "no_scope") return "要勾選 Google Drive 那一項才能上傳，請再試一次。";
  return "Google 那邊沒有成功，請再試一次。";
}

/** 檔案開頭看起來是不是影片（副檔名可以亂改，開頭的位元組比較準）。 */
export function looksLikeVideo(head: Uint8Array): boolean {
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true;   // mkv
  const kind = String.fromCharCode(...head.slice(4, 8));
  return ["ftyp", "moov", "mdat", "wide", "free"].includes(kind);                                                    // mp4 / mov
}

/** 可以上傳就回傳 null，不行就回傳白話原因。 */
export function fileProblem(name: string, size: number, head: Uint8Array): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (!name.includes(".") || !EXTENSIONS.includes(ext)) return "請選影片檔（mp4、mov、m4v 或 mkv）。";
  if (size <= 0) return "這個檔案是空的。";
  if (size > MAX_BYTES) return `檔案太大了（上限 ${sizeText(MAX_BYTES)}）。`;
  return looksLikeVideo(head) ? null : "這個檔案打不開，看起來不是影片。";
}

export function sizeText(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/** Drive 空間不夠就回傳白話原因。limit 沒有值 = 沒有上限。Google 回傳的是文字。 */
export function spaceProblem(quota: { limit?: string; usage?: string }, size: number): string | null {
  if (!quota.limit) return null;
  const free = Number(quota.limit) - Number(quota.usage ?? 0);
  if (!Number.isFinite(free) || free >= size) return null;
  return `你的 Google Drive 空間不夠：影片 ${sizeText(size)}，只剩 ${free > 0 ? sizeText(free) : "0 MB"}。`;
}

/** Google 回「收到 bytes=0-N」→ 下一段從 N+1 開始；沒有這個標頭 = 還沒收到任何東西。 */
export function nextOffset(range: string | null): number {
  const m = /^bytes=0-(\d+)$/.exec(range ?? "");
  return m ? Number(m[1]) + 1 : 0;
}

export function contentRange(start: number, end: number, total: number): string {
  return `bytes ${start}-${end - 1}/${total}`;
}

/** 斷線後等幾毫秒再試：1、2、4 … 最多 30 秒。 */
export const backoff = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);

/** 「35%，還要約 12 分鐘」。前 5 秒還估不準，只顯示百分比。 */
export function progressText(sent: number, total: number, sentHere: number, ms: number): string {
  const pct = `${Math.floor((sent / total) * 100)}%`;
  if (ms < 5000 || sentHere <= 0 || sent >= total) return pct;
  const minutes = ((total - sent) / sentHere) * ms / 60_000;
  return `${pct}，還要約 ${minutes < 1 ? "不到 1" : Math.ceil(minutes)} 分鐘`;
}

/** Drive 搜尋條件：字串裡的 ' 和 \ 要跳脫。 */
const quote = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
export const folderQuery = () =>
  `mimeType = 'application/vnd.google-apps.folder' and trashed = false and appProperties has { key='potato' and value='folder' }`;
export const videoQuery = (matchId: string) =>
  `trashed = false and appProperties has { key='potatoMatch' and value=${quote(matchId)} }`;
