// v3.4 影片時間 ↔ 分析時間。純計算，不碰 <video>。
// 有些 mp4 開頭有一段「空白」（剪接時留下的 empty edit，132831 有 0.98 秒）：瀏覽器把它算進播放時間，
// OpenCV 直接從第一格畫面開始數。分析說「第 10 秒」，影片其實播到 10.98 秒，圈就會跑在人的前面。
// 量法：打開影片、還沒跳時間時，瀏覽器說第一格畫面在第幾秒（requestVideoFrameCallback 的 mediaTime）＝空白多長。

const ONE_FRAME = 0.02;   // 比一格還短：不用管
const LONGEST = 15;       // 比這還長不像空白，是量錯了（例如已經跳到別的地方）

/** 第一格畫面的 mediaTime → 空白幾秒。 */
export const gapOf = (first: number): number => (Number.isFinite(first) && first >= ONE_FRAME && first <= LONGEST ? first : 0);
/** 播放時間 → 分析時間（CSV 的 t）。 */
export const toResult = (played: number, gap: number): number => Math.max(0, played - gap);
/** 分析時間 → 播放時間。 */
export const toPlayed = (t: number, gap: number): number => t + gap;
