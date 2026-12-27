// v3.3 從使用者自己的 Google Drive 打開比賽影片：影片一小段一小段讀（public/drive-video-sw.js），不用先下載、也不經過我們的伺服器。
import { DriveError, freshToken } from "./drive-client.ts";
import type { Stored } from "./drive.ts";

let listening = false;

/** 回傳可以直接給 <video> 用的網址。呼叫之前要先拿到 Google 的允許（askDrive）。 */
export async function driveVideoUrl(file: Stored): Promise<string> {
  const worker = navigator.serviceWorker;
  if (!worker) throw new DriveError("這個瀏覽器不能直接播 Drive 裡的影片，請先下載影片再選檔案。");
  if (!listening) {
    listening = true;
    worker.addEventListener("message", (e) => { if (e.data?.want === "drive-token") e.ports[0]?.postMessage(freshToken()); });
    worker.startMessages();
  }
  // 範圍是整個網站，不能只寫 /t/：瀏覽器看的是「這個分頁一開始打開的網址」，從首頁點進來的人，範圍只有 /t/ 就永遠接不上
  await worker.register("/drive-video-sw.js", { scope: "/" });
  if (!worker.controller) {
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(new DriveError("影片播放器沒有準備好，請重新整理再試一次。")), 10_000);
      worker.addEventListener("controllerchange", () => { clearTimeout(timer); done(); }, { once: true });
      void worker.ready.then((reg) => { if (worker.controller) { clearTimeout(timer); done(); } else reg.active?.postMessage("claim"); });
    });
  }
  return `/drive-video/${encodeURIComponent(file.id)}?size=${Number(file.size)}`;
}
