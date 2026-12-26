// v3.3 開始雲端分析（在網站自己的伺服器上執行，不在瀏覽器）：
//   1. 用使用者自己的登入憑證呼叫 start_cloud_job → 資料庫檢查是不是球隊管理員、有沒有在跑、額度夠不夠
//   2. 請雲端（Modal）開始：給它 Drive 檔案編號、Google 權杖、只能回報這一筆的分析權杖
//   3. 雲端沒有收下 → 把剛剛建立的那一筆取消，不會卡住
// 測試連線（check: true）：只檢查身分和收送，不建立分析、不開顯示卡。
// Google 權杖只是經過：不存、不寫進紀錄。MODAL_* 三個值只放在伺服器的環境變數，不能加 NEXT_PUBLIC_。
import { createClient } from "@supabase/supabase-js";
import { cloudConfig, cloudProblem, readBegin, readCheck, readCollect } from "../../../lib/cloud.ts";

export const maxDuration = 60;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

type Cloud = NonNullable<ReturnType<typeof cloudConfig>>;
/** 問雲端一次。code = HTTP 狀態碼，0 = 連不上。紀錄只寫狀態碼或錯誤種類。 */
async function ask(cloud: Cloud, body: object): Promise<{ code: number; data: Record<string, unknown> }> {
  try {
    const r = await fetch(cloud.url, { method: "POST", headers: cloud.headers, redirect: "error", signal: AbortSignal.timeout(50_000), body: JSON.stringify(body) });
    const data = r.ok ? ((await r.json()) as Record<string, unknown>) : {};
    if (data.status !== "ok") console.error("analyse: cloud answered", r.status);
    return { code: r.status, data };
  } catch (e) {
    console.error("analyse: cloud unreachable", e instanceof Error ? e.name : "error");
    return { code: 0, data: {} };
  }
}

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
  const asked = (input ?? {}) as { check?: unknown; collect?: unknown; consent?: unknown };
  const check = readCheck(input), collect = readCollect(input), want = asked.check || asked.collect ? null : readBegin(input);
  if (!asked.check && !asked.collect && asked.consent !== true)
    return json({ status: "invalid", detail: "要先勾選「影片裡的球員都同意」才能開始分析" }, 400);
  if (!check && !collect && !want) return json({ status: "invalid", detail: "格式不對，請重新整理再試一次" }, 400);

  const db = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (check) {
    const may = await db.rpc("is_admin");        // 只有網站管理員：測試不算在球隊額度裡，不能讓大家一直按
    if (may.error) return json({ status: "error", detail: "請重新登入後再試" }, 401);
    if (may.data !== true) return json({ status: "forbidden" }, 403);
    const { code, data } = await ask(cloud, check.drive ? { check: true, file_id: check.drive.file, google: check.drive.google } : { check: true });
    if (data.status !== "ok") return json({ status: "error", detail: cloudProblem(code) }, 502);
    return json({ status: "ok", drive: String(data.drive ?? ""), reply: String(data.reply ?? ""), site: data.site === true });
  }
  if (collect) {                 // 這一次分析真的是這一隊的、而且他是球隊管理員，才幫他拿
    const v = await db.from("match_videos").select("team_id").eq("id", collect.video).eq("match_id", collect.match).maybeSingle();
    if (v.error) return json({ status: "error", detail: "請重新登入後再試" }, 401);
    const may = v.data ? await db.rpc("can_manage", { t: v.data.team_id }) : null;
    if (may?.data !== true) return json({ status: "forbidden" }, 403);
    const { code, data } = await ask(cloud, { collect: true, video_id: collect.video, file_id: collect.file, google: collect.google });
    if (data.status !== "ok") return json({ status: "error", detail: cloudProblem(code) }, 502);
    return json({ status: "ok", saved: data.saved === true });
  }
  if (!want) return json({ status: "invalid" }, 400);

  const made = await db.rpc("start_cloud_job", { match: want.match });
  if (made.error) return json({ status: "error", detail: "請重新登入後再試" }, 401);
  const job = made.data as { status: string; detail?: string; id?: string; token?: string };
  if (job.status !== "ok" || !job.id || !job.token) return json(job, 409);

  const { code, data } = await ask(cloud, { token: job.token, video_id: job.id, file_id: want.file, google: want.google });
  if (data.status === "ok") return json({ status: "ok", id: job.id });
  await db.rpc("cancel_video_job", { video: job.id });
  return json({ status: "error", detail: `${cloudProblem(code)}影片已經在你的 Drive，不用重新上傳。` }, 502);
}
