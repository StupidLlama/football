// v3.3 雲端分析（純計算）：網站伺服器收到的東西檢查格式、整理給使用者看的話。真的送出去在 app/api/analyse/route.ts。

export type StartRequest = { match: string; file: string; google: string };
/** 測試連線：只有 match = 問鑰匙對不對；有 file、google = 連 Drive 讀寫、回報網站都試一次。都不會開顯示卡。 */
export type CheckRequest = { match: string; drive: { file: string; google: string } | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 瀏覽器送來的三個值，格式都對才收（比賽編號、Drive 檔案編號、Google 權杖）。 */
export function readStart(input: unknown): StartRequest | null {
  const { match, file, google } = (input ?? {}) as Record<string, unknown>;
  if (typeof match !== "string" || !UUID.test(match)) return null;
  if (typeof file !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(file)) return null;
  if (typeof google !== "string" || !/^[\x21-\x7e]{20,4096}$/.test(google)) return null;
  return { match, file, google };
}

/** 真的開始分析：格式都對，而且上傳的人勾了「球員都同意」（Evan 2026-12-26）。測試連線、拿回結果不用。 */
export function readBegin(input: unknown): StartRequest | null {
  return (input as { consent?: unknown } | null)?.consent === true ? readStart(input) : null;
}

export function readCheck(input: unknown): CheckRequest | null {
  const { check, match, file, google } = (input ?? {}) as Record<string, unknown>;
  if (check !== true) return null;
  if (file === undefined && google === undefined) return typeof match === "string" && UUID.test(match) ? { match, drive: null } : null;
  const all = readStart(input);
  return all && { match: all.match, drive: { file: all.file, google: all.google } };
}

/** 分析跑完時允許已經過期，結果留在雲端 → 請雲端現在放回 Drive。video = 這一次分析的編號。 */
export type CollectRequest = StartRequest & { video: string };
export function readCollect(input: unknown): CollectRequest | null {
  const { collect, video } = (input ?? {}) as Record<string, unknown>, all = readStart(input);
  return collect === true && all && typeof video === "string" && UUID.test(video) ? { ...all, video } : null;
}

/** 雲端為什麼沒有收下（HTTP 狀態碼；0 = 根本連不上）→ 給使用者看的話。 */
export function cloudProblem(code: number): string {
  if (code === 401 || code === 403) return "雲端不收我們的鑰匙（MODAL_KEY、MODAL_SECRET 不對）。這跟你的影片無關，請告訴網站管理員。";
  if (code === 404) return "雲端上找不到分析程式，要重新放上去（modal deploy）。請告訴網站管理員。";
  if (code === 429) return "雲端現在太忙，或這個月的額度用完了，請晚一點再試。";
  if (code === 200) return "雲端上的程式是舊的，要重新放上去（modal deploy）。請告訴網站管理員。";
  return "現在連不到雲端，請等一下再試。";
}

/** 雲端服務的網址和兩把鑰匙（只在伺服器的環境變數）；少一個、或不是 Modal 的網址，就當作還沒設定。 */
export function cloudConfig(env: Record<string, string | undefined>): { url: string; headers: Record<string, string> } | null {
  const url = (env.MODAL_START_URL ?? "").trim();
  const key = (env.MODAL_KEY ?? "").trim();
  const secret = (env.MODAL_SECRET ?? "").trim();
  if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.modal\.run\/?$/.test(url) || !key || !secret) return null;
  return { url, headers: { "Modal-Key": key, "Modal-Secret": secret, "content-type": "application/json" } };
}

/** 雲端大約要跑多久（A10 約影片的 0.33 倍，加上排隊、下載和整理）。影片長度不知道就不猜。 */
export function waitText(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const minutes = Math.max(5, Math.ceil((seconds * 0.45 + 180) / 300) * 5);
  return `大約 ${minutes} 分鐘`;
}

/** 這一隊的雲端額度（資料庫 get_cloud_quota）。open = 整個網站這個月還能不能用。 */
export type CloudQuota = { /** 網站管理員：沒有每隊的限制（0023；還沒執行就沒有這一欄） */ unlimited?: boolean; open: boolean; runs_left: number; per_day: number; seconds_left: number; month_seconds: number };

/** 不滿 10 分鐘說分鐘，其他說小時（一位小數）：「5.5 小時」「8 分鐘」。 */
const span = (s: number) => (s < 600 ? `${Math.floor(s / 60)} 分鐘` : `${Math.floor(s / 360) / 10} 小時`);

/** 選影片旁邊的一句話。 */
export const quotaText = (q: CloudQuota) => q.unlimited ? "雲端分析：你是網站管理員，沒有次數和時間限制。" : `雲端分析：今天還能用 ${q.runs_left} 次，這個月還剩 ${span(q.seconds_left)}的影片。`;

/** 額度不夠就說為什麼，可以就回 null。seconds = 影片長度，不知道就是 null（開始跑的時候資料庫會再檢查）。 */
export function quotaProblem(q: CloudQuota | null, seconds: number | null): string | null {
  if (!q) return null;
  if (!q.open) return "網站這個月的免費雲端時間用完了，下個月 1 號會重新算。";
  if (q.unlimited) return null;
  if (q.seconds_left < 60) return "球隊這個月的雲端額度用完了，下個月 1 號會重新算。";
  if (q.runs_left <= 0) return "今天的雲端分析次數用完了，明天再來。";
  if (seconds !== null && seconds > q.seconds_left) return `這支影片 ${Math.ceil(seconds / 60)} 分鐘，這個月的雲端額度只剩 ${Math.floor(q.seconds_left / 60)} 分鐘。`;
  return null;
}
