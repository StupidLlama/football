// v3.3 雲端分析（純計算）：網站伺服器收到的東西檢查格式、整理給使用者看的話。真的送出去在 app/api/analyse/route.ts。

export type StartRequest = { match: string; file: string; google: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 瀏覽器送來的三個值，格式都對才收（比賽編號、Drive 檔案編號、Google 權杖）。 */
export function readStart(input: unknown): StartRequest | null {
  const { match, file, google } = (input ?? {}) as Record<string, unknown>;
  if (typeof match !== "string" || !UUID.test(match)) return null;
  if (typeof file !== "string" || !/^[A-Za-z0-9_-]{10,200}$/.test(file)) return null;
  if (typeof google !== "string" || !/^[\x21-\x7e]{20,4096}$/.test(google)) return null;
  return { match, file, google };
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
