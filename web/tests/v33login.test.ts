import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CHANNEL } from "../lib/drive.ts";
import { accountHint, forgetDriveHere, setDriveAccount, setSiteGoogle } from "../lib/drive-account.ts";
import { afterLogin, forgetNext, rememberNext } from "../lib/after-login.ts";

const box = new Map<string, string>();
(globalThis as unknown as { sessionStorage: unknown }).sessionStorage = {
  getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v), removeItem: (k: string) => void box.delete(k),
};
const team = [{ team: { id: "a", name: "A", season: "2026-27", lineage_id: "l", archived_at: null, created_at: "2026-01-01" } }] as unknown as Parameters<typeof afterLogin>[0];

test("登入後回到本來要看的那一頁；別的網站不收；沒有球隊先去加入", () => {
  assert.equal(afterLogin(team), "/t/a");
  rememberNext("/t/a/matches/1?tab=x");
  assert.equal(afterLogin(team), "/t/a/matches/1?tab=x");
  assert.equal(afterLogin([]), "/join");
  rememberNext("//evil.example");
  assert.equal(afterLogin(team), "/t/a");
  rememberNext("/t/a/chat"); forgetNext();
  assert.equal(afterLogin(team), "/t/a");
});

test("放影片先建議哪個 Google 帳號：上次用的 → 登入網站的 → 讓使用者自己選", () => {
  const kept: Record<string, unknown> = {};
  Object.defineProperties(kept, {
    getItem: { value: (k: string) => kept[k] ?? null }, setItem: { value: (k: string, v: string) => { kept[k] = v; } }, removeItem: { value: (k: string) => { delete kept[k]; } },
  });
  (globalThis as unknown as { localStorage: unknown }).localStorage = kept;
  assert.equal(accountHint(), "");                 // 用 Email 登入的人
  setSiteGoogle("me@example.com");
  assert.equal(accountHint(), "me@example.com");
  setDriveAccount("team@example.com");
  assert.equal(accountHint(), "team@example.com");
  forgetDriveHere(); setSiteGoogle("");
  assert.equal(accountHint(), "");
});

test("登出要忘掉還沒過期的 Drive 允許（共用的電腦）", async () => {
  const { askDrive, forgetDrive, freshToken } = await import("../lib/drive-client.ts");
  let url = "";
  (globalThis as unknown as { window: unknown }).window = { location: { origin: "http://localhost:3000" }, open: (u: string) => { url = u; return {}; } };
  const real = globalThis.fetch;
  globalThis.fetch = (async () => new Response("{}")) as typeof fetch;      // 不要真的連到 Google
  try {
    const wait = askDrive(new AbortController().signal);
    const other = new BroadcastChannel(CHANNEL);
    other.postMessage({ state: new URL(url).searchParams.get("state"), token: "abc", error: null, seconds: 3600 });
    await wait;
    other.close();
    assert.equal(freshToken(), "abc");
    forgetDrive();
    assert.equal(freshToken(), "");
  } finally { globalThis.fetch = real; }
  assert.match(readFileSync(new URL("../lib/auth.tsx", import.meta.url), "utf8"), /const signOut[\s\S]*?forgetDrive\(\);[\s\S]*?auth\.signOut/);
});
