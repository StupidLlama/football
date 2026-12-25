"use client";
// v3.2 即時球場圖（SVG）：線和點都用公尺，靠鏡頭的邊線在下面（跟影片看到的上下左右一樣）。
import type { ReactNode } from "react";
import type { Dot, Team } from "@/lib/livemap";
import { pitchLines, type Size, type XY } from "@/lib/pitch";
import { PITCH_BG } from "./lineup-pitch";

export const TEAM_COLOR: Record<Team, string> = { ours: "#60A5FA", theirs: "#F59E0B", A: "#60A5FA", B: "#F59E0B", referee: "#E9EDF3", other: "#8A97AD" };
const PAD = 5;

export const linePath = (pts: XY[], y: (v: number) => number) => pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(2)} ${y(b).toFixed(2)}`).join("");

/** 球場的框：給校正的小圖和即時圖共用。 */
export function PitchBase({ size, children, label }: { size: Size; children: ReactNode; label: string }) {
  const W = size.width, flip = (v: number) => W - v;
  return (
    <svg viewBox={`${-PAD} ${-PAD} ${size.length + 2 * PAD} ${W + 2 * PAD}`} role="group" aria-label={label}
         style={{ width: "100%", height: "auto", display: "block", borderRadius: 6 }}>
      <rect x={-PAD} y={-PAD} width={size.length + 2 * PAD} height={W + 2 * PAD} fill={PITCH_BG} />
      <g fill="none" stroke="rgba(233,237,243,.4)" strokeWidth="0.35">
        {pitchLines(size, 200).map((l, i) => <path key={i} d={linePath(l, flip)} />)}
      </g>
      {children}
    </svg>
  );
}

export function LivePitch({ size, dots, labelOf, isNamed, selected, onSelect }: {
  size: Size; dots: Dot[]; labelOf: (d: Dot) => string; isNamed: (no: number) => boolean; selected: number | null; onSelect: (no: number | null) => void;
}) {
  const y = (v: number) => size.width - v;
  const rank = (d: Dot) => (d.ball ? 3 : d.no === selected ? 2 : d.team === "other" ? 0 : 1);   // 選到的、球畫在最上面
  return (
    <PitchBase size={size} label="這一刻每個人在球場上的位置，下面是靠鏡頭的那一邊">
      {[...dots].sort((a, b) => rank(a) - rank(b)).map((d) => d.ball
        ? <circle key="ball" cx={d.at[0]} cy={y(d.at[1])} r={0.9} fill="#FFFFFF" stroke="#0B1220" strokeWidth="0.3" />
        : (
          <g key={d.no} className="live-dot" transform={`translate(${d.at[0].toFixed(2)} ${y(d.at[1]).toFixed(2)})`}
             onClick={() => onSelect(d.no === selected ? null : d.no)}>
            <circle r={d.no === selected ? 2.9 : 2.2} fill={TEAM_COLOR[d.team]} fillOpacity={d.team === "other" ? 0.55 : 1}
                    stroke={d.no === selected || isNamed(d.no) ? "#FFFFFF" : "#0B1220"} strokeWidth={d.no === selected ? 0.6 : isNamed(d.no) ? 0.45 : 0.3} />
            <text className="num" textAnchor="middle" dominantBaseline="central" fontSize="2.5" fill="#0B1220">{labelOf(d)}</text>
          </g>
        ))}
    </PitchBase>
  );
}
