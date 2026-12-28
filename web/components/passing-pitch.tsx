"use client";
// 登入和選球隊頁右邊的球場：兩隊在場上，藍隊一直傳球（計算在 lib/passing.ts）。畫法跟影片分析、首頁同一個 LivePitch。
// 「減少動態效果」開著就停在一格；看不到（手機藏起來、切到別的分頁）就暫停。
import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotionConfig } from "motion/react";
import type { Dot } from "@/lib/livemap";
import { LOOP, MEN, ballOf, menAt, passesOf } from "@/lib/passing";
import { FULL_SIZE } from "@/lib/pitch";
import { teamPaints } from "@/lib/team-color";
import { LivePitch } from "./live-pitch";

const PAINTS = teamPaints({}, "A");
const labelOf = (d: Dot) => (d.keeper ? "GK" : String(d.no > 100 ? d.no - 100 : d.no));
const nobody = () => false, nothing = () => undefined;
const STILL = 1.6;

export function PassingPitch() {
  const reduce = useReducedMotionConfig();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const [t, setT] = useState(STILL);
  const spent = useRef(STILL);

  useEffect(() => {
    if (reduce) { setT(STILL); return; }
    if (!inView) return;
    let raf = 0, last: number | null = null;
    const loop = (now: number) => {
      spent.current = (spent.current + (last === null ? 0 : Math.min(0.1, (now - last) / 1000))) % LOOP;
      last = now;
      setT(spent.current);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [reduce, inView]);

  const at = menAt(t);
  const dots = MEN.map((m, i): Dot => ({ no: m.no, team: m.ours ? "ours" : "theirs", at: at[i], u: 0, v: 0, h: 0, keeper: m.keeper }));
  return (
    <div ref={ref} className="tv" role="img" aria-label="球場圖動畫：藍隊在場上一直傳球">
      <div className="tv-sheet" aria-hidden="true">
        <LivePitch size={FULL_SIZE} dots={dots} labelOf={labelOf} isNamed={nobody} selected={null} onSelect={nothing} paints={PAINTS} soft
          ball={{ at: ballOf(t), z: 0, how: "seen" }} trail={[]} passes={passesOf(t).map((p) => ({ ...p, team: "ours" }))} />
      </div>
    </div>
  );
}
