// v3.3 跟 Google 說話的部分（只在瀏覽器跑）。權杖只放在記憶體：不存 localStorage、不送到我們的伺服器。
import {
  CHANNEL, CHUNK, DRIVE_FOLDER, answerText, authUrl, backoff, contentRange, folderQuery, nextOffset, spaceProblem, videoQuery,
  type DriveAnswer, type DriveGrant,
} from "./drive.ts";

export const GOOGLE_CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();
/** 還沒設定 Google 用戶端編號時，網站不顯示上傳。 */
export const driveReady = () => GOOGLE_CLIENT_ID !== "";

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const WAIT_MS = 5 * 60_000;

/** 給使用者看的錯誤（白話）。 */
export class DriveError extends Error {}

/**
 * 跳出 Google 的同意視窗，回傳權杖（約 1 小時有效）。要在按鈕的 click 裡直接呼叫，不然會被當成廣告視窗擋掉。
 * 我們的網站有 COOP（跳出的視窗拿不到我們），所以用 BroadcastChannel 收結果：只有同一個網站的頁面收得到。
 */
export function askDrive(signal: AbortSignal): Promise<DriveGrant> {
  const state = crypto.randomUUID();
  const popup = window.open(authUrl(GOOGLE_CLIENT_ID, window.location.origin, state), "_blank", "popup,width=520,height=680");
  if (!popup) return Promise.reject(new DriveError("瀏覽器擋住了 Google 的視窗，請允許這個網站跳出視窗再試一次。"));
  return new Promise((resolve, reject) => {
    const channel = new BroadcastChannel(CHANNEL);
    const end = (done: () => void) => { clearTimeout(timer); channel.close(); signal.removeEventListener("abort", stop); done(); };
    const stop = () => end(() => reject(new DriveError("已取消")));
    const timer = setTimeout(() => end(() => reject(new DriveError("等太久了，請再按一次。"))), WAIT_MS);
    signal.addEventListener("abort", stop);
    channel.onmessage = (e: MessageEvent<DriveAnswer>) => {
      if (e.data?.state !== state) return;
      const { token, error, seconds } = e.data;
      end(() => (token ? resolve({ token, until: Date.now() + seconds * 1000 }) : reject(new DriveError(answerText(error ?? "")))));
    };
  });
}

async function api<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  } catch { throw new DriveError("連不到 Google Drive，請檢查網路再試一次。"); }
  if (!r.ok) throw new DriveError(`Google Drive 沒有接受（${r.status}），請再試一次。`);
  return (await r.json()) as T;
}
const json = (body: unknown): RequestInit =>
  ({ method: "POST", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify(body) });

export type DriveFile = { id: string; name: string; size: string };
type List<T> = { files: T[] };

async function folder(token: string): Promise<string> {
  const found = await api<List<{ id: string }>>(token, `${API}/files?${new URLSearchParams({ q: folderQuery(), fields: "files(id)", pageSize: "1" })}`);
  if (found.files[0]) return found.files[0].id;
  const made = await api<{ id: string }>(token, `${API}/files?fields=id`,
    json({ name: DRIVE_FOLDER, mimeType: "application/vnd.google-apps.folder", appProperties: { potato: "folder" } }));
  return made.id;
}

/** 這場比賽已經上傳過的影片（同名、同大小就不用再傳一次）。 */
export async function uploadedBefore(token: string, matchId: string, file: File): Promise<DriveFile | null> {
  const r = await api<List<DriveFile>>(token, `${API}/files?${new URLSearchParams({ q: videoQuery(matchId), fields: "files(id,name,size)", pageSize: "50" })}`);
  return r.files.find((f) => f.name === file.name && Number(f.size) === file.size) ?? null;
}

/** 檢查空間、建好資料夾，向 Google 要一個「可以分段傳、斷線可以接著傳」的網址（一週內有效）。 */
export async function startUpload(token: string, matchId: string, file: File): Promise<string> {
  const about = await api<{ storageQuota: { limit?: string; usage?: string } }>(token, `${API}/about?fields=storageQuota(limit,usage)`);
  const full = spaceProblem(about.storageQuota, file.size);
  if (full) throw new DriveError(full);
  const parent = await folder(token);
  let r: Response;
  try {
    r = await fetch(`${UPLOAD}?uploadType=resumable&fields=id,name,size`, {
      ...json({ name: file.name, parents: [parent], appProperties: { potatoMatch: matchId } }),
      headers: {
        Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": file.type || "video/mp4", "X-Upload-Content-Length": String(file.size),
      },
    });
  } catch { throw new DriveError("連不到 Google Drive，請檢查網路再試一次。"); }
  const session = r.headers.get("Location");
  if (!r.ok || !session) throw new DriveError(`Google Drive 不讓我們開始上傳（${r.status}），請再試一次。`);
  return session;
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => { clearTimeout(t); reject(new DriveError("已暫停")); };
  const t = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
  signal.addEventListener("abort", stop, { once: true });
});

/** 分段上傳。斷線會自己等一下再接著傳；連續失敗 10 次（約 3 分鐘）才放棄，之後可以用同一個 session 接著傳。 */
export async function sendFile(session: string, file: File, signal: AbortSignal, onProgress: (sent: number) => void): Promise<DriveFile> {
  let at = -1;       // -1 = 先問 Google 收到哪裡
  let failed = 0;
  for (;;) {
    if (signal.aborted) throw new DriveError("已暫停");
    const end = Math.min(at + CHUNK, file.size);
    let r: Response | null = null;
    try {
      r = await fetch(session, at < 0
        ? { method: "PUT", headers: { "Content-Range": `bytes */${file.size}` }, signal }
        : { method: "PUT", headers: { "Content-Range": contentRange(at, end, file.size) }, body: file.slice(at, end), signal });
    } catch { /* 斷線或暫停：下面處理 */ }
    if (r && (r.status === 200 || r.status === 201)) {
      const done = (await r.json()) as DriveFile;
      if (Number(done.size) !== file.size) throw new DriveError("上傳後的大小不對，請重新上傳。");
      onProgress(file.size);
      return done;
    }
    if (r?.status === 308) {
      const next = nextOffset(r.headers.get("Range"));
      if (next > at) failed = 0;                                  // 有前進才算成功
      else if (++failed >= 10) throw new DriveError("上傳一直沒有前進，請按「接著上傳」。");
      at = next;
      onProgress(at);
      continue;
    }
    if (r && (r.status === 404 || r.status === 410)) throw new DriveError("上傳已經過期，請重新選影片。");
    if (r && r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) throw new DriveError(`Google Drive 停止了上傳（${r.status}）。`);
    if (++failed >= 10) throw new DriveError("網路一直連不上，請按「接著上傳」。");
    await wait(backoff(failed), signal);
    at = -1;
  }
}
