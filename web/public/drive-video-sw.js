// v3.3 直接播放使用者自己 Google Drive 裡的比賽影片，不用先下載整支（一場約 6 GB，iPad 放不下）。
// <video> 不能自己帶 Google 的權杖，所以由這個 service worker 代替它：一次跟 Google 拿一小段（2 MB）。
// 接著播的時候同時先拿後面幾段：一條一條拿，Google 給的速度剛好跟影片差不多，播到 0:09 就會停住（Evan 2026-12-29）。
// 只管 /drive-video/ 這種網址，其他的都不碰；不做離線；先拿的幾段只在記憶體，播過或跳走就丟掉。權杖每次跟開著的頁面要，不記在這裡。
const CHUNK = 2 * 1024 * 1024, AHEAD = 8;
const FILES = "https://www.googleapis.com/drive/v3/files/";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => { if (e.data === "claim") e.waitUntil(self.clients.claim()); });

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith("/drive-video/")) e.respondWith(piece(e, url));
});

/** 跟開著影片的那一頁要權杖；過期或 3 秒沒回答就是空的。 */
async function token(id) {
  const page = id ? await self.clients.get(id) : null;
  if (!page) return "";
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    setTimeout(() => done(""), 3000);
    port1.onmessage = (e) => done(typeof e.data === "string" ? e.data : "");
    page.postMessage({ want: "drive-token" }, [port2]);
  });
}

/** 第 n 段（從 n × CHUNK 開始）：跟 Google 拿，回傳內容；拿不到回傳狀態碼。 */
async function load(id, n, size, client, signal) {
  const from = n * CHUNK, to = Math.min(from + CHUNK, size) - 1;
  const key = await token(client);
  if (!key) return 401;
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    try {
      const r = await fetch(`${FILES}${id}?alt=media`, { headers: { Authorization: `Bearer ${key}`, Range: `bytes=${from}-${to}` }, signal });
      if (r.status === 206) return await r.arrayBuffer();
      if (r.status === 401 || r.status === 404) return r.status;
    } catch { if (signal.aborted) return 499; }      // 使用者跳到別的時間：這一段不要了
  }
  return 502;
}

let film = "";                 // 現在在播的那一支、那一頁
const parts = new Map();       // 第幾段 → { got, stop, wait = 有幾個要求正在等它 }

function part(id, n, size, client) {
  let p = parts.get(n);
  if (!p) {
    const c = new AbortController(), made = p = { got: load(id, n, size, client, c.signal), stop: () => c.abort(), wait: 0 };
    parts.set(n, p);
    void p.got.then((x) => { if (typeof x === "number" && parts.get(n) === made) parts.delete(n); });      // 失敗的不留，下次再拿
  }
  return p;
}

async function piece(event, url) {
  const id = url.pathname.slice("/drive-video/".length), size = Number(url.searchParams.get("size"));
  const range = /^bytes=(\d+)-(\d*)$/.exec(event.request.headers.get("range") || "bytes=0-");
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id) || !(size > 0) || !range) return new Response(null, { status: 400 });
  const from = Number(range[1]);
  if (from >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const n = Math.floor(from / CHUNK), to = Math.min(range[2] ? Number(range[2]) : size - 1, (n + 1) * CHUNK - 1, size - 1), last = Math.ceil(size / CHUNK) - 1;
  const now = `${event.clientId}/${id}`;
  if (now !== film) { for (const p of parts.values()) p.stop(); parts.clear(); film = now; }
  const onward = parts.has(n) || parts.has(n - 1);      // 接著上一段：一直在播，先拿後面的；剛跳過來就先只拿兩段
  for (const [k, p] of parts) if ((k < n - 1 || k > n + AHEAD) && !p.wait) { p.stop(); parts.delete(k); }
  const mine = part(id, n, size, event.clientId);
  for (let k = n + 1; k <= Math.min(last, n + (onward ? AHEAD : 1)); k++) part(id, k, size, event.clientId);
  mine.wait++;
  const got = await mine.got;
  mine.wait--;
  if (typeof got === "number") return new Response(null, { status: got === 499 ? 503 : got });
  return new Response(got.slice(from - n * CHUNK, to + 1 - n * CHUNK), { status: 206, headers: {
    "Content-Type": "video/mp4", "Content-Range": `bytes ${from}-${to}/${size}`, "Content-Length": String(to - from + 1),
    "Accept-Ranges": "bytes", "Cache-Control": "no-store" } });
}
