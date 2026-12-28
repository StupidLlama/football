// v3.3 上傳到自己的 Google Drive：同意畫面、檔案檢查、分段、空間。
import assert from "node:assert/strict";
import { maySaveStill, noResultText } from "../lib/video.ts";
import { test } from "node:test";
import { cloudConfig, cloudProblem, readBegin, readCheck, readCollect, readStart, waitText } from "../lib/cloud.ts";
import {
  CHUNK, DRIVE_SCOPE, authUrl, backoff, contentRange, enoughTime, fileProblem, nextOffset, onlyVideos, pairOf, parseCallback, progressText, readStored, spaceProblem, videoQuery, withConsent,
} from "../lib/drive.ts";

const bytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const MP4 = bytes("\0\0\0\x20ftypisom");

test("同意畫面只要 drive.file，回到自己的網站", () => {
  const u = new URL(authUrl("id.apps", "https://a.test", "abc"));
  assert.equal(u.origin, "https://accounts.google.com");
  assert.equal(u.searchParams.get("scope"), DRIVE_SCOPE);
  assert.equal(u.searchParams.get("redirect_uri"), "https://a.test/drive-callback");
  assert.equal(u.searchParams.get("state"), "abc");
  assert.equal(u.searchParams.get("login_hint"), null);
  assert.equal(new URL(authUrl("id.apps", "https://a.test", "abc", "a+b@x.test")).searchParams.get("login_hint"), "a+b@x.test");
});

test("回來的結果：沒勾 Drive 權限、按取消都不算同意", () => {
  const ok = parseCallback(`#state=s&access_token=t&expires_in=3599&scope=${encodeURIComponent(DRIVE_SCOPE + " openid")}`);
  assert.deepEqual(ok, { state: "s", token: "t", error: null, seconds: 3599 });
  assert.deepEqual(parseCallback("#state=s&access_token=t&scope=openid"), { state: "s", token: null, error: "no_scope", seconds: 3600 });
  assert.equal(parseCallback("#state=s&error=access_denied").error, "access_denied");
  assert.equal(parseCallback("").token, null);
});

test("檔案檢查：副檔名對、開頭不是影片也擋", () => {
  assert.equal(fileProblem("match.MP4", 10, MP4), null);
  assert.match(fileProblem("match.txt", 10, MP4)!, /影片檔/);
  assert.match(fileProblem("mp4", 10, MP4)!, /影片檔/);
  assert.match(fileProblem("fake.mp4", 10, bytes("MZ-program!!"))!, /不是影片/);
  assert.match(fileProblem("match.mp4", 0, MP4)!, /空的/);
  assert.match(fileProblem("match.mp4", 1e12, MP4)!, /太大/);
});

test("分段：256 KB 的倍數，從 Google 收到的地方接著傳", () => {
  assert.equal(CHUNK % (256 * 1024), 0);
  assert.equal(nextOffset("bytes=0-99"), 100);
  assert.equal(nextOffset(null), 0);
  assert.equal(contentRange(100, 200, 500), "bytes 100-199/500");
  assert.ok(backoff(0) === 1000 && backoff(20) === 30_000);
});

test("空間不夠先說，沒有上限就不擋", () => {
  const GB = 1024 ** 3;
  assert.match(spaceProblem({ limit: String(15 * GB), usage: String(12 * GB) }, 6 * GB)!, /6\.0 GB，只剩 3\.0 GB/);
  assert.equal(spaceProblem({ limit: String(15 * GB), usage: "0" }, 6 * GB), null);
  assert.equal(spaceProblem({ usage: "5" }, 6 * GB), null);
});

test("剩下時間用這次傳的速度算；搜尋字串會跳脫", () => {
  assert.equal(progressText(50, 100, 0, 60_000), "50%");
  assert.equal(progressText(60, 100, 20, 60_000), "60%，還要約 2 分鐘");
  assert.ok(videoQuery("a'b").includes("'a\\'b'"));
});

test("雲端分析：格式不對不送、鑰匙少一把就當作沒設定", () => {
  const good = { match: "77bad98a-19fc-46e5-954b-96629acb8584", file: "1AbC_def-2345", google: "ya29." + "x".repeat(30) };
  assert.deepEqual(readStart({ ...good, extra: 1 }), good);
  for (const bad of [null, {}, { ...good, match: "x" }, { ...good, file: "../../etc" }, { ...good, google: "a b".repeat(20) }, { ...good, file: 5 }]) {
    assert.equal(readStart(bad), null);
  }
  const env = { MODAL_START_URL: "https://me--football-potato-start.modal.run", MODAL_KEY: "wk-1", MODAL_SECRET: "ws-1" };
  assert.equal(cloudConfig(env)?.headers["Modal-Key"], "wk-1");
  assert.ok(cloudConfig({ ...env, MODAL_START_URL: "https://me--football-potato-start.us-east.modal.run" }));   // Modal 會在網址加上地區
  assert.equal(cloudConfig({ ...env, MODAL_SECRET: "" }), null);
  assert.equal(cloudConfig({ ...env, MODAL_START_URL: "https://modal.run.evil.test" }), null);
  assert.equal(cloudConfig({ ...env, MODAL_START_URL: "http://me.modal.run" }), null);
  assert.equal(cloudConfig({ ...env, MODAL_START_URL: "https://evil.test/x.modal.run" }), null);
  assert.equal(waitText(null), "");
  assert.equal(waitText(90 * 60), "大約 45 分鐘");
});

test("權杖剩不到 15 分鐘就要再允許一次", () => {
  assert.ok(enoughTime({ token: "t", until: 16 * 60_000 }, 0));
  assert.ok(!enoughTime({ token: "t", until: 14 * 60_000 }, 0));
  assert.ok(!enoughTime(null, 0));
});

test("測試連線的格式；鑰匙不對要說是鑰匙，不是叫人再試一次", () => {
  const match = "77bad98a-19fc-46e5-954b-96629acb8584", file = "1AbC_def-2345", google = "ya29." + "x".repeat(30);
  assert.deepEqual(readCheck({ check: true, match }), { match, drive: null });
  assert.deepEqual(readCheck({ check: true, match, file, google }), { match, drive: { file, google } });
  for (const bad of [null, { match }, { check: "true", match }, { check: true, match: "x" }, { check: true, match, file }, { check: true, match, file: "../x", google }]) assert.equal(readCheck(bad), null);
  assert.match(cloudProblem(401), /鑰匙/);
  assert.match(cloudProblem(200), /舊的/);
  assert.match(cloudProblem(0), /連不到/);
});

test("記住上傳過的影片：只留檔案編號、檔名、大小", () => {
  const v = { id: "1AbC_def-2345", name: "a.mp4", size: "270151489" };
  assert.deepEqual(readStored(JSON.stringify({ ...v, token: "SECRET" })), v);
  for (const bad of [null, "", "x", "{}", JSON.stringify({ ...v, id: "../x" }), JSON.stringify({ ...v, size: 5 })]) assert.equal(readStored(bad), null);
});

test("Drive 裡的檔案：影片不會跟追蹤結果搞混，拿這一次分析的那份", () => {
  const f = (id: string, appProperties: object = {}) => ({ id, name: id, size: "1", appProperties });
  const csv = (id: string, video: string, run?: string) => f(id, { potatoKind: "stitched", potatoVideo: video, ...(run ? { potatoRun: run } : {}) });
  const files = [csv("c3", "v2", "r3"), f("v2"), csv("c1", "v1", "r1"), f("v1")];
  assert.deepEqual(onlyVideos(files).map((x) => x.id), ["v2", "v1"]);
  const ids = (p: ReturnType<typeof pairOf>) => p && [p.video.id, p.result?.id ?? null];
  assert.deepEqual(ids(pairOf(files, "r1")), ["v1", "c1"]);
  assert.deepEqual(ids(pairOf(files, "r3")), ["v2", "c3"]);
  assert.deepEqual(ids(pairOf(files, "r9")), ["v2", null]);                          // 還在雲端，不能拿別次的
  assert.deepEqual(ids(pairOf([csv("old", "v1"), f("v1")], "r9")), ["v1", "old"]);   // 以前放的，沒有標是哪一次
  assert.equal(pairOf([csv("c", "gone", "r1")], "r1"), null);
});

test("拿留在雲端的結果：五個值格式都對才收", () => {
  const id = "77bad98a-19fc-46e5-954b-96629acb8584", ok = { collect: true, match: id, video: id, file: "1AbC_def-2345", google: "ya29." + "g".repeat(30) };
  assert.deepEqual(readCollect(ok), { match: id, video: id, file: ok.file, google: ok.google });
  for (const bad of [{ ...ok, collect: 1 }, { ...ok, video: "../x" }, { ...ok, file: "x" }, null]) assert.equal(readCollect(bad), null);
});

test("同意：開始分析一定要 consent: true；Drive 的勾選時間要是 ISO 格式才算", () => {
  const good = { match: "77bad98a-19fc-46e5-954b-96629acb8584", file: "1AbC_def-2345", google: "ya29." + "x".repeat(30) };
  assert.deepEqual(readBegin({ ...good, consent: true }), good);
  for (const consent of [undefined, false, "true", 1]) assert.equal(readBegin({ ...good, consent }), null);
  assert.ok(readCheck({ check: true, match: good.match }));                       // 測試連線不用勾
  assert.ok(readCollect({ ...good, collect: true, video: good.match }));          // 拿回結果也不用
  const at = "2026-12-26T12:00:00.000Z";
  assert.equal(withConsent({ id: good.file, name: "a.mp4", size: "5", appProperties: { potatoConsent: at } }).consented, at);
  assert.equal(withConsent({ id: good.file, name: "a.mp4", size: "5", appProperties: { potatoConsent: "yes" } }).consented, undefined);
  assert.equal(readStored(JSON.stringify({ id: good.file, name: "a.mp4", size: "5", consented: at }))?.consented, at);
  assert.equal(readStored(JSON.stringify({ id: good.file, name: "a.mp4", size: "5", consented: "<b>" }))?.consented, undefined);
});

test("雲端剛完成：結果檔可能還在存，要等；Colab 的檔案網站看不到，不叫人重新分析", () => {
  const at = "2026-12-27T17:41:00Z", t = Date.parse(at);
  assert.equal(maySaveStill({ runner: "cloud", updated_at: at }, t + 3000), true);
  assert.equal(maySaveStill({ runner: "cloud", updated_at: at }, t + 11 * 60_000), false);
  assert.equal(maySaveStill({ runner: "colab", updated_at: at }, t + 3000), false);
  assert.match(noResultText("colab"), /stitched\.csv/);
  for (const r of ["cloud", "colab"] as const) assert.match(noResultText(r), /不用重新分析/);
});
