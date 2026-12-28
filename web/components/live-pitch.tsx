"use client";
// v3.2 即時球場圖（SVG）：線和點都用公尺，靠鏡頭的邊線在下面（跟影片看到的上下左右一樣）。
// v3.3：球（飛得越高畫得越大，外面多一圈白色）、最近幾秒的軌跡、最近幾次傳球的線；GK 守門員、R 主審、AR 邊審。被前面的人擋住的畫成空心虛線圈。
import type { ReactNode } from "react";
import type { BallAt } from "@/lib/ball";
import type { Dot, Team } from "@/lib/livemap";
import type { Size, XY } from "@/lib/pitch";
import type { Paints } from "@/lib/team-color";
import { Turf } from "./turf";

const PAD = 5, DARK = "#0A0B0D";
/** 高過這個（公尺）才算在空中：腳邊彈一下不算。 */
export const IN_AIR = 1;

export const linePath = (pts: XY[], y: (v: number) => number) => pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(2)} ${y(b).toFixed(2)}`).join("");

/** 球場的框：給校正的小圖和即時圖共用。 */
export function PitchBase({ size, children, label }: { size: Size; children: ReactNode; label: string }) {
  const W = size.width;
  return (
    <svg viewBox={`${-PAD} ${-PAD} ${size.length + 2 * PAD} ${W + 2 * PAD}`} role="group" aria-label={label}
         style={{ width: "100%", height: "auto", display: "block", borderRadius: 6 }}>
      <Turf length={size.length} width={W} pad={PAD} />
      {children}
    </svg>
  );
}

const TENS = (n: number) => Array.from({ length: Math.ceil(n / 10) - 1 }, (_, i) => (i + 1) * 10);
function Grid({ size: { length: L, width: W } }: { size: Size }) {
  return (
    <g pointerEvents="none" aria-hidden>
      <path d={TENS(L).map((x) => `M${x} 0V${W}`).join("") + TENS(W).map((y) => `M0 ${W - y}H${L}`).join("")} fill="none" stroke="#FFFFFF" strokeOpacity={0.2} strokeWidth={0.18} />
      <g className="num" fontSize={2.3} fill="#FFFFFF" fillOpacity={0.6}>
        {TENS(L).map((x) => <text key={`x${x}`} x={x} y={W + 3.2} textAnchor="middle">{x}</text>)}
        {TENS(W).map((y) => <text key={`y${y}`} x={-1} y={W - y} textAnchor="end" dominantBaseline="central">{y}</text>)}
      </g>
    </g>
  );
}

/** 一次傳球：從誰的位置到誰的位置。air = 飛在空中（畫虛線）。 */
export type PassLine = { key: string; from: XY; to: XY; team: Team; air: boolean };

/** 線的頭尾各縮一點，箭頭才不會被人的圓圈蓋住。太近就不畫。 */
function shorten([ax, ay]: XY, [bx, by]: XY, cut = 2.8): [XY, XY] | null {
  const d = Math.hypot(bx - ax, by - ay);
  if (d < 2 * cut + 1) return null;
  const x = ((bx - ax) / d) * cut, y = ((by - ay) / d) * cut;
  return [[ax + x, ay + y], [bx - x, by - y]];
}

export function LivePitch({ size, dots, labelOf, isNamed, selected, onSelect, ball, trail, passes, paints, soft = false, grid = false }: {
  size: Size; dots: Dot[]; labelOf: (d: Dot) => string; isNamed: (no: number) => boolean; selected: number | null; onSelect: (no: number | null) => void;
  ball: BallAt | null; trail: XY[][]; passes: PassLine[]; paints: Paints;
  /** 傳球的箭頭用半透明的白色（跟球的軌跡一樣），不用球隊的顏色：登入、選球隊、首頁的動畫 */
  soft?: boolean;
  /** 每 10 公尺一條格線，邊上寫幾公尺（v3.4，Evan 2026-12-29） */
  grid?: boolean;
}) {
  const y = (v: number) => size.width - v;
  const rank = (d: Dot) => (d.no === selected ? 3 : d.keeper || d.team === "referee" ? 2 : d.team === "other" ? 0 : 1);   // 選到的畫在最上面，再來是 GK 和 R
  const high = ball !== null && ball.z >= IN_AIR, big = ball ? 1 + Math.min(1.8, Math.max(0, ball.z) * 0.16) : 1;
  return (
    <PitchBase size={size} label="這一刻每個人和球在球場上的位置，下面是靠鏡頭的那一邊">
      {grid && <Grid size={size} />}
      <g fill="none" strokeLinecap="round" pointerEvents="none">
        {passes.map((p, i) => {
          const line = shorten(p.from, p.to);
          if (!line) return null;
          const [a, b] = line, turn = Math.atan2(y(b[1]) - y(a[1]), b[0] - a[0]), tip = (k: number) => `${(b[0] - 2 * Math.cos(turn + k)).toFixed(2)} ${(y(b[1]) - 2 * Math.sin(turn + k)).toFixed(2)}`;
          return (
            <g key={p.key} {...(soft ? { stroke: "#FFFFFF", opacity: (0.55 * (i + 1)) / passes.length } : { stroke: paints[p.team].line, strokeOpacity: 0.3 + (0.65 * (i + 1)) / passes.length })} strokeWidth={0.55}>
              <path d={linePath([a, b], y)} strokeDasharray={p.air ? "1.6 1.5" : undefined} />
              <path d={`M${tip(0.45)}L${b[0].toFixed(2)} ${y(b[1]).toFixed(2)}L${tip(-0.45)}`} strokeLinejoin="round" />
            </g>
          );
        })}
        {trail.map((t, i) => <path key={i} d={linePath(t, y)} stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={0.4} />)}
      </g>
      {[...dots].sort((a, b) => rank(a) - rank(b)).map((d) => {
        const c = paints[d.team === "other" && !d.assistant ? "unsure" : d.team], on = d.no === selected, hollow = Boolean(d.keeper || d.unseen), r = on ? 2.9 : 2.2;
        return (
          <g key={d.no} className="live-dot" data-no={d.no} transform={`translate(${d.at[0].toFixed(2)} ${y(d.at[1]).toFixed(2)})`}
             onClick={() => onSelect(on ? null : d.no)}>
            {/* 白框（選到的、寫好名字的）跟圓圈中間留一條深色，白色球衣才看得出來 */}
            {(on || (isNamed(d.no) && !d.unseen)) && <circle r={r + 0.5} fill={DARK} stroke="#FFFFFF" strokeWidth={on ? 0.6 : 0.4} />}
            <circle r={r} fill={hollow ? DARK : c.fill} fillOpacity={d.unseen ? 0.5 : 1}
                    stroke={hollow ? c.line : c.edge} strokeDasharray={d.unseen ? "1.1 0.9" : undefined} strokeWidth={hollow ? 0.55 : 0.3} />
            <text className="num" textAnchor="middle" dominantBaseline="central" fontSize={labelOf(d).length > 2 ? 2.1 : 2.5} fontWeight={d.keeper || d.assistant || d.team === "referee" ? 700 : undefined} fill={hollow ? c.line : c.ink}>{labelOf(d)}</text>
          </g>
        );
      })}
      {ball && (
        <g transform={`translate(${ball.at[0].toFixed(2)} ${y(ball.at[1]).toFixed(2)})`} pointerEvents="none">
          {high && <circle r={big + 0.9} fill="none" stroke="#FFFFFF" strokeWidth={0.5} />}
          {ball.how === "near" || ball.how === "guess"
            ? <circle r={1.1} fill={DARK} fillOpacity={0.6} stroke="#FFFFFF" strokeWidth={0.4} strokeDasharray="0.8 0.6" />
            : <circle r={big} fill="#FFFFFF" stroke={DARK} strokeWidth="0.3" />}
          {high && <text className="num" y={-big - 1.9} textAnchor="middle" fontSize="3" fontWeight="600" fill="#FFFFFF" stroke={DARK} strokeWidth="0.7" paintOrder="stroke">{Math.round(ball.z)} m</text>}
        </g>
      )}
    </PitchBase>
  );
}
