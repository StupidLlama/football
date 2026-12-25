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

export function readCheck(input: unknown): CheckRequest | null {
  const { check, match, file, google } = (input ?? {}) as Record<string, unknown>;
  if (check !== true) return null;
  if (file === undefined && google === undefined) return typeof match === "string" && UUID.test(match) ? { match, drive: null } : null;
  const all = readStart(input);
  return all && { match: all.match, drive: { file: all.file, google: all.google } };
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
