// v3.3 共用的草地和比分條：未登入首頁、影片分析、組隊看起來是同一個球場。
import { memo, type ReactNode } from "react";
import { turfMarkup } from "@/lib/turf";

/** 放在 <svg> 裡面。內容是 lib/turf.ts 產生的固定文字，沒有使用者輸入。 */
export const Turf = memo(function Turf({ length, width, pad = 0, transform }: { length: number; width: number; pad?: number; transform?: string }) {
  return <g transform={transform} dangerouslySetInnerHTML={{ __html: turfMarkup(length, width, pad) }} />;
});

/** 轉播的比分條：隊名、中間、隊名、時間。 */
export function ScoreBug({ left, middle, right, clock, label }: { left: ReactNode; middle: string; right: ReactNode; clock: string; label?: string }) {
  return (
    <div className="tv-bug num" {...(label ? { role: "timer", "aria-label": label } : { "aria-hidden": true })}>
      <span className="tv-team">{left}</span><span className="tv-score">{middle}</span><span className="tv-team">{right}</span>
      <span className="tv-clock">{clock}</span>
    </div>
  );
}
