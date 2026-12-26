// v3.3 直接播放使用者自己 Google Drive 裡的比賽影片，不用先下載整支（一場約 6 GB，iPad 放不下）。
// <video> 不能自己帶 Google 的權杖，所以由這個 service worker 代替它：一次跟 Google 拿一小段（8 MB）。
// 只管 /drive-video/ 這種網址，其他的都不碰；不做離線、不存任何東西。權杖每次跟開著的頁面要，不記在這裡。
const CHUNK = 8 * 1024 * 1024;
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

async function piece(event, url) {
  const id = url.pathname.slice("/drive-video/".length), size = Number(url.searchParams.get("size"));
  const range = /^bytes=(\d+)-(\d*)$/.exec(event.request.headers.get("range") || "bytes=0-");
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id) || !(size > 0) || !range) return new Response(null, { status: 400 });
  const from = Number(range[1]), to = Math.min(range[2] ? Number(range[2]) : size - 1, from + CHUNK - 1, size - 1);
  if (from >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  const key = await token(event.clientId);
  if (!key) return new Response(null, { status: 401 });
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    try {
      const r = await fetch(`${FILES}${id}?alt=media`, { headers: { Authorization: `Bearer ${key}`, Range: `bytes=${from}-${to}` }, signal: event.request.signal });
      if (r.status === 206) {
        return new Response(r.body, { status: 206, headers: {
          "Content-Type": "video/mp4", "Content-Range": `bytes ${from}-${to}/${size}`, "Content-Length": String(to - from + 1),
          "Accept-Ranges": "bytes", "Cache-Control": "no-store" } });
      }
      if (r.status === 401 || r.status === 404) return new Response(null, { status: r.status });
    } catch (e) { if (event.request.signal.aborted) throw e; }      // 使用者跳到別的時間：這一段不要了
  }
  return new Response(null, { status: 502 });
}
