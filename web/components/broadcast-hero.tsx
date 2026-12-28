"use client";
// 未登入首頁的「轉播」動畫（v2.11.1；v3.3 改用跟影片分析、組隊同一個球場）。
// 每一格的位置在 lib/broadcast.ts 算，畫面就是影片分析的 LivePitch：同樣的草地、圓圈、球、傳球線。只有這裡斜著放，像一張平的圖躺在桌上。
// 用 requestAnimationFrame 播，所以自己看 useReducedMotionConfig：「減少動態效果」開著就停在進球後那一格；捲出畫面就暫停。
import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotionConfig } from "motion/react";
import { GOAL_AT, SQUAD, STILL_AT, TOTAL, ballAt, bannerAt, clockAt, passesAt, playersAt, trailAt, type Pt } from "@/lib/broadcast";
import type { Dot } from "@/lib/livemap";
import { FULL_SIZE, type XY } from "@/lib/pitch";
import { teamPaints } from "@/lib/team-color";
import { LivePitch } from "./live-pitch";
import { ScoreBug } from "./turf";

const PAINTS = teamPaints({}, "A");
const flip = ([x, y]: Pt): XY => [x, FULL_SIZE.width - y];      // 球場圖的 y 從近邊線往遠邊線
const labelOf = (d: Dot) => (d.keeper ? "GK" : String(d.no > 100 ? d.no - 100 : d.no));
const nobody = () => false, nothing = () => undefined;

export function BroadcastHero() {
  const reduce = useReducedMotionConfig();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const [t, setT] = useState(STILL_AT);
  const elapsed = useRef(0);

  useEffect(() => {
    if (reduce) { setT(STILL_AT); return; }
    if (!inView) return;
    let raf = 0, last: number | null = null;
    const loop = (now: number) => {
      elapsed.current += last === null ? 0 : Math.min(0.1, (now - last) / 1000);      // 切回分頁時不要一次跳太多
      last = now;
      setT(elapsed.current % TOTAL);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reduce, inView]);

  const pos = playersAt(t), [bx, by, z] = ballAt(t), banner = bannerAt(t);
  const dots = SQUAD.map((s): Dot => ({ no: s.no, team: s.ours ? "ours" : "theirs", at: flip(pos[s.id]), u: 0, v: 0, h: 0, keeper: s.keeper }));
  return (
    <div ref={ref} className="tv" role="img" aria-label="球場圖動畫：A 隊對 B 隊，8 號傳 10 號、7 號前插接直塞射門中橫桿，10 號補射進球，比分變成 1 比 0">
      <div className="tv-sheet" aria-hidden="true">
        <LivePitch size={FULL_SIZE} dots={dots} labelOf={labelOf} isNamed={nobody} selected={null} onSelect={nothing} paints={PAINTS} soft
          ball={{ at: flip([bx, by]), z, how: "seen" }} trail={[trailAt(t).map(flip)]}
          passes={passesAt(t).map((p) => ({ ...p, from: flip(p.from), to: flip(p.to), team: "ours" }))} />
      </div>
      <ScoreBug left="A" middle={t >= GOAL_AT ? "1 – 0" : "0 – 0"} right="B" clock={clockAt(t)} />
      <div className="tv-banner" aria-hidden="true">
        <div style={{ opacity: banner === null ? 0 : 1, transform: `translateY(${banner ?? 70}px)` }}>GOAL · #10</div>
      </div>
    </div>
  );
}
