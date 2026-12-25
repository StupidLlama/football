// v3.3 開始雲端分析（在網站自己的伺服器上執行，不在瀏覽器）：
//   1. 用使用者自己的登入憑證呼叫 create_video_job → 資料庫檢查是不是球隊管理員、這場有沒有在跑
//   2. 請雲端（Modal）開始：給它 Drive 檔案編號、Google 權杖、只能回報這一筆的分析權杖
//   3. 雲端沒有收下 → 把剛剛建立的那一筆取消，不會卡住
// Google 權杖只是經過：不存、不寫進紀錄。MODAL_* 三個值只放在伺服器的環境變數，不能加 NEXT_PUBLIC_。
import { createClient } from "@supabase/supabase-js";
import { cloudConfig, readStart } from "../../../lib/cloud.ts";

export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** 網站問「雲端分析設定好了嗎」，只回答有沒有。 */
export async function GET() {
  return json({ ready: cloudConfig(process.env) !== null });
}

export async function POST(req: Request) {
  const cloud = cloudConfig(process.env);
  if (!cloud) return json({ status: "error", detail: "雲端分析還沒設定好" }, 503);
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!token) return json({ status: "unauthenticated" }, 401);
  if (!url || !key) return json({ status: "error", detail: "網站還沒設定 Supabase" }, 500);

  let input: unknown;
  try { input = await req.json(); } catch { input = null; }
  const want = readStart(input);
  if (!want) return json({ status: "invalid", detail: "格式不對，請重新整理再試一次" }, 400);

  const db = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const made = await db.rpc("create_video_job", { match: want.match, file_name: "" });
  if (made.error) return json({ status: "error", detail: "請重新登入後再試" }, 401);
  const job = made.data as { status: string; detail?: string; id?: string; token?: string };
  if (job.status !== "ok" || !job.id || !job.token) return json(job, 409);

  try {
    const r = await fetch(cloud.url, {
      method: "POST", headers: cloud.headers, redirect: "error", signal: AbortSignal.timeout(50_000),
      body: JSON.stringify({ token: job.token, video_id: job.id, file_id: want.file, google: want.google }),
    });
    if (r.ok && ((await r.json()) as { status?: string }).status === "ok") return json({ status: "ok", id: job.id });
    console.error("analyse: cloud answered", r.status);
  } catch (e) {
    console.error("analyse: cloud unreachable", e instanceof Error ? e.name : "error");
  }
  await db.rpc("cancel_video_job", { video: job.id });
  return json({ status: "error", detail: "雲端現在沒有回應，請等一下再試。影片已經在你的 Drive，不用重新上傳。" }, 502);
}
