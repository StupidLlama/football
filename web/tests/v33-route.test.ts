// v3.3 /api/analyse：先讓資料庫檢查身分，再叫雲端；雲端沒收下就取消；Google 權杖只給雲端。
import assert from "node:assert/strict";
import { test } from "node:test";
import { GET, POST } from "../app/api/analyse/route.ts";

const DB = "https://db.test";
const CLOUD = "https://me--football-potato-start.modal.run";
const GOOGLE = "ya29." + "g".repeat(40);
const JOB = "77bad98a-19fc-46e5-954b-96629acb8584";
const PV = "pv_" + "a".repeat(64);
const want = { match: JOB, file: "1AbC_def-2345", google: GOOGLE };

type Call = { url: string; headers: Headers; body: string };
async function call(opts: { body?: unknown; auth?: string; made?: object; cloud?: () => Response; env?: boolean }) {
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: DB, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "pk", MODAL_START_URL: opts.env === false ? "" : CLOUD, MODAL_KEY: "wk-1", MODAL_SECRET: "ws-1" });
  const calls: Call[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, headers: new Headers(init?.headers), body: String(init?.body ?? "") });
    if (url.includes("create_video_job")) return Response.json(opts.made ?? { status: "ok", id: JOB, token: PV });
    if (url.includes("cancel_video_job")) return Response.json({ status: "ok" });
    if (url.startsWith(CLOUD)) return (opts.cloud ?? (() => Response.json({ status: "ok" })))();
    throw new Error("unexpected " + url);
  }) as typeof fetch;
  const quiet = console.error;
  const logged: string[] = [];
  console.error = (...a: unknown[]) => { logged.push(a.join(" ")); };
  try {
    const r = await POST(new Request("https://site.test/api/analyse", {
      method: "POST", headers: opts.auth === "" ? {} : { authorization: opts.auth ?? "Bearer user" }, body: JSON.stringify(opts.body ?? want),
    }));
    return { code: r.status, text: await r.text(), calls, logged: logged.join("\n") };
  } finally { globalThis.fetch = real; console.error = quiet; }
}
const names = (calls: Call[]) => calls.map((c) => c.url.split("/").pop());

test("成功：用使用者的身分建立，雲端拿到四個值和兩把鑰匙", async () => {
  const r = await call({});
  assert.equal(r.code, 200);
  assert.equal(r.calls.length, 2);
  assert.equal(r.calls[0].headers.get("authorization"), "Bearer user");
  assert.ok(!r.calls[0].body.includes(GOOGLE));
  assert.deepEqual(JSON.parse(r.calls[1].body), { token: PV, video_id: JOB, file_id: want.file, google: GOOGLE });
  assert.equal(r.calls[1].headers.get("modal-secret"), "ws-1");
  assert.ok(!r.text.includes(PV) && !r.text.includes("ws-1"));
});

test("不是球隊管理員、沒登入、格式不對、還沒設定：都不會叫雲端", async () => {
  const forbidden = await call({ made: { status: "forbidden" } });
  assert.deepEqual([forbidden.code, names(forbidden.calls)], [409, ["create_video_job"]]);
  assert.deepEqual([(await call({ auth: "" })).code, (await call({ auth: "" })).calls.length], [401, 0]);
  assert.deepEqual([(await call({ body: { ...want, file: "../x" } })).code, (await call({ body: { ...want, file: "../x" } })).calls.length], [400, 0]);
  assert.equal((await call({ env: false })).code, 503);
  assert.deepEqual(await (await GET()).json(), { ready: false });
});

test("雲端沒收下或連不上：取消那一筆，紀錄裡沒有權杖", async () => {
  for (const cloud of [() => new Response("no", { status: 401 }), () => Response.json({ status: "invalid" }), () => { throw new TypeError(GOOGLE); }]) {
    const r = await call({ cloud });
    assert.equal(r.code, 502);
    assert.equal(names(r.calls).at(-1), "cancel_video_job");
    assert.ok(!r.logged.includes(GOOGLE) && !r.text.includes(GOOGLE));
  }
});
