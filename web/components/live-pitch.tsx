"use client";
// v3.2 即時球場圖（SVG）：線和點都用公尺，靠鏡頭的邊線在下面（跟影片看到的上下左右一樣）。
// v3.3：球（飛得越高畫得越大，外面多一圈白色）、最近幾秒的軌跡、最近幾次傳球的線；GK 守門員、R 主審、AR 邊審。被前面的人擋住的畫成空心虛線圈。
import type { CSSProperties, ReactNode } from "react";
import type { BallAt } from "@/lib/ball";
import type { Dot, Team } from "@/lib/livemap";
import { gridMarks, type Size, type XY } from "@/lib/pitch";
import type { Paints } from "@/lib/team-color";
import { Turf } from "./turf";

const PAD = 5, DARK = "#0A0B0D";
/** 高過這個（公尺）才算在空中：腳邊彈一下不算。 */
export const IN_AIR = 1;

export const linePath = (pts: XY[], y: (v: number) => number) => pts.map(([a, b], i) => `${i ? "L" : "M"}${a.toFixed(2)} ${y(b).toFixed(2)}`).join("");

/** 平滑的曲線：每一點當成彎角，線走在兩點的中間，不會折來折去。 */
const curvePath = (pts: XY[], y: (v: number) => number) => {
  const at = ([a, b]: XY) => `${a.toFixed(2)} ${y(b).toFixed(2)}`;
  return `M${at(pts[0])}` + pts.slice(1, -1).map((p, i) => `Q${at(p)} ${at([(p[0] + pts[i + 2][0]) / 2, (p[1] + pts[i + 2][1]) / 2])}`).join("") + `L${at(pts[pts.length - 1])}`;
};

/** 球剛剛走過的路：越舊越淡、越細。球場圖和影片共用（Evan 2026-12-29）。 */
export function FadingTrail({ lines, color, width, y = (v) => v, edge }: { lines: XY[][]; color: string; width: number; y?: (v: number) => number; edge?: string }) {
  const all = lines.reduce((n, l) => n + l.length, 0), mid = (a: XY, b: XY): XY => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], at = ([a, b]: XY) => `${a.toFixed(2)} ${y(b).toFixed(2)}`;
  // 有 edge：先畫一條比較粗的外框線，裡面才是 color（v3.5 控球那隊的顏色，外框照舊用重要顏色）
  const draw = (stroke: string, wide: number) => {
    let k = 0;
    return (
      <g fill="none" style={{ stroke }}>
        {lines.map((l) => l.map((p, i) => {
          const age = ++k / all;
          return <path key={k} d={`M${at(i ? mid(l[i - 1], p) : p)}Q${at(p)} ${at(i < l.length - 1 ? mid(p, l[i + 1]) : p)}`} strokeOpacity={0.9 * age ** 1.5} strokeWidth={wide * (0.35 + 0.65 * age)} />;
        }))}
      </g>
    );
  };
  return <g pointerEvents="none">{edge && draw(edge, width * 1.9)}{draw(color, width)}</g>;
}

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

function Grid({ size }: { size: Size }) {
  const { length: L, width: W } = size, { x, y } = gridMarks(size);
  return <path d={x.map((v) => `M${v} 0V${W}`).join("") + y.map((v) => `M0 ${W - v}H${L}`).join("")} pointerEvents="none" aria-hidden
               fill="none" stroke="#FFFFFF" strokeOpacity={0.3} strokeWidth={0.18} strokeDasharray="1.2 0.8" />;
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

export function LivePitch({ size, dots, labelOf, isNamed, selected, onSelect, ball, trail, run = [], passes, paints, soft = false, grid = false, sky, owner, fight, pulled, spotlight = [], trailColor }: {
  size: Size; dots: Dot[]; labelOf: (d: Dot) => string; isNamed: (no: number) => boolean; selected: number | null; onSelect: (no: number | null) => void;
  ball: BallAt | null; trail: XY[][]; passes: PassLine[]; paints: Paints;
  /** v3.5 球的軌跡用控球那隊的顏色（外框線照舊） */
  trailColor?: string;
  /** 點選的那個人剛剛跑過的路線 */
  run?: XY[][];
  /** 登入、選球隊、首頁的動畫：傳球的箭頭用半透明的白色，球和軌跡也是白的（影片分析的球用重要顏色） */
  soft?: boolean;
  /** 格線：對齊禁區、球門區的線（v3.4，Evan 2026-12-29） */
  grid?: boolean;
  /** 3D（v3.4，Evan 2026-12-29）：球場放斜，球浮在推算的高度，地上畫影子。內容是球剛剛在空中的位置，舊的在前面。null = 平的，但隨時可以慢慢放斜 */
  sky?: [number, number, number][] | null;
  /** 誰在控球（v3.4，Evan 2026-12-29）：外面多一圈球的顏色，球疊在他圓圈下面、從前面露出來；front = 他往哪邊走（長度 1）；sure = false（看不到球，猜的）畫虛線 */
  owner?: { no: number; sure: boolean; front: XY } | null;
  /** 一群人在搶球（v3.4，Evan 2026-12-29）：包住他們的圈 */
  fight?: { at: XY; r: number } | null;
  /** 正在說的人（重播跟丟、AI 提醒）：放大、重要顏色的圈，其他人變暗 */
  spotlight?: number[];
  /** 點了疊在一起的人，暫時攤開的那幾個 → 他真正的位置（畫一條線連回去） */
  pulled?: Map<number, XY>;
}) {
  const y = (v: number) => size.width - v;
  const rank = (d: Dot) => (pulled?.has(d.no) ? 4 : d.no === selected || spotlight.includes(d.no) ? 3 : d.keeper || d.team === "referee" ? 2 : d.team === "other" ? 0 : 1);   // 選到的畫在最上面，再來是 GK 和 R
  const boss = owner ? dots.find((d) => d.no === owner.no) : undefined, reach = boss?.no === selected ? 4.3 : 3.2;
  const star = dots.find((d) => d.no === selected);
  const mark = soft ? "#FFFFFF" : "var(--acc)";
  const high = ball !== null && ball.z >= IN_AIR, big = ball ? 1 + Math.min(1.8, Math.max(0, ball.z) * 0.16) : 1;
  const flat = (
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
        <FadingTrail lines={trail} color={trailColor ?? mark} edge={trailColor && mark} width={0.8} y={y} />
        {star && run.map((t, i) => <g key={`run${i}`}><path d={curvePath(t, y)} stroke={DARK} strokeOpacity={0.6} strokeWidth={1.3} /><path d={curvePath(t, y)} stroke={paints[star.team === "other" && !star.assistant ? "unsure" : star.team].line} strokeWidth={0.8} /></g>)}
      </g>
      {fight && (
        <g className="fight" style={{ transform: `translate(${fight.at[0].toFixed(2)}px, ${y(fight.at[1]).toFixed(2)}px)` }} pointerEvents="none">
          <circle r={1} style={{ transform: `scale(${fight.r.toFixed(2)})`, stroke: mark, fill: mark }} fillOpacity={0.12} strokeWidth={2} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
        </g>
      )}
      {pulled && dots.map((d) => { const from = pulled.get(d.no); return from && <g key={`pull${d.no}`} pointerEvents="none"><path d={linePath([from, d.at], y)} stroke="#FFFFFF" strokeOpacity={0.7} strokeWidth={0.3} /><circle cx={from[0]} cy={y(from[1])} r={0.6} fill="#FFFFFF" /></g>; })}
      {[...dots].sort((a, b) => rank(a) - rank(b)).map((d) => {
        const c = paints[d.team === "other" && !d.assistant ? "unsure" : d.team], lit = spotlight.includes(d.no), on = d.no === selected || lit, hollow = Boolean(d.keeper || d.unseen), r = on ? 3.3 : 2.2, dim = (selected !== null || spotlight.length > 0) && !on;
        return (
          <g key={d.no} className="live-dot" data-no={d.no} opacity={dim ? 0.5 : 1} transform={`translate(${d.at[0].toFixed(2)} ${y(d.at[1]).toFixed(2)})`}
             onClick={() => onSelect(d.no === selected ? null : d.no)}>
            {lit && <circle r={r + 1.5} fill="none" style={{ stroke: mark }} strokeWidth={0.9} />}
            {boss === d && owner && <>
              <circle cx={owner.front[0] * reach} cy={-owner.front[1] * reach} r={1.3} fill="#FFFFFF" stroke={DARK} strokeWidth={0.3} />
              <circle r={r + 0.95} fill={DARK} style={{ stroke: mark }} strokeWidth={0.6} strokeDasharray={owner.sure ? undefined : "1.2 0.9"} />
            </>}
            {/* 白框（選到的、寫好名字的）跟圓圈中間留一條深色，白色球衣才看得出來 */}
            {(on || (isNamed(d.no) && !d.unseen)) && <circle r={r + 0.5} fill={DARK} stroke="#FFFFFF" strokeWidth={on ? 0.6 : 0.4} />}
            <circle r={r} fill={hollow ? DARK : c.fill} fillOpacity={d.unseen ? 0.5 : 1}
                    stroke={hollow ? c.line : c.edge} strokeDasharray={d.unseen ? "1.1 0.9" : undefined} strokeWidth={hollow ? 0.55 : 0.3} />
            <text className="num" textAnchor="middle" dominantBaseline="central" fontSize={(labelOf(d).length > 2 ? 2.1 : 2.5) * (on ? 1.3 : 1)} fontWeight={d.keeper || d.assistant || d.team === "referee" ? 700 : undefined} fill={hollow ? c.line : c.ink}>{labelOf(d)}</text>
            {dim && <circle r={r + 0.7} fill={DARK} fillOpacity={0.35} />}
          </g>
        );
      })}
      {fight && (      // 字畫在人的上面，才不會被圓圈蓋住
        <g className="fight" style={{ transform: `translate(${fight.at[0].toFixed(2)}px, ${y(fight.at[1]).toFixed(2)}px)` }} pointerEvents="none">
          <text y={fight.at[1] + fight.r > size.width - 1 ? fight.r + 2.6 : -fight.r - 1.6} textAnchor="middle" fontSize={3} fontWeight={700} style={{ fill: mark }} stroke={DARK} strokeWidth={0.7} paintOrder="stroke">搶球</text>
        </g>
      )}
      {ball && !boss && sky && <circle cx={ball.at[0]} cy={y(ball.at[1])} r={1.1} fill={DARK} fillOpacity={0.55} pointerEvents="none" />}
      {ball && !boss && !sky && (
        <g transform={`translate(${ball.at[0].toFixed(2)} ${y(ball.at[1]).toFixed(2)})`} pointerEvents="none">
          {high && <circle r={big + 0.9} fill="none" style={{ stroke: mark }} strokeWidth={0.5} />}
          {ball.how === "near" || ball.how === "stay" || ball.how === "guess"
            ? <circle r={1.1} fill={DARK} fillOpacity={0.6} style={{ stroke: mark }} strokeWidth={0.4} strokeDasharray="0.8 0.6" />
            : <>{!soft && !high && <circle r={big + 0.75} fill={DARK} style={{ stroke: mark }} strokeWidth={0.5} />}<circle r={big} fill="#FFFFFF" stroke={DARK} strokeWidth="0.3" /></>}
          {high && <text className="num" y={-big - 1.9} textAnchor="middle" fontSize="3" fontWeight="600" fill="#FFFFFF" stroke={DARK} strokeWidth="0.7" paintOrder="stroke">{Math.round(ball.z)} m</text>}
        </g>
      )}
    </PitchBase>
  );
  if (sky === undefined) return flat;
  const metre = 100 / (size.length + 2 * PAD);                     // 1 公尺 = 球場圖寬度的百分之幾
  const spot = (x: number, v: number) => ({ left: `${(x + PAD) * metre}%`, top: `${((y(v) + PAD) / (size.width + 2 * PAD)) * 100}%` });
  const up = (z: number) => ({ "--up": `${(z * metre).toFixed(2)}cqw` }) as CSSProperties;
  return (
    <div className="map-3d">
      <div className={sky ? "map-sheet up" : "map-sheet"}>
        {flat}
        {sky?.map(([x, v, z], i) => <i key={i} className="sky-dot" style={{ ...spot(x, v), ...up(z), opacity: (0.8 * (i + 1)) / sky!.length }} />)}
        {sky && ball && !boss && ball.z > 0.3 && <i className="sky-pole" style={{ ...spot(...ball.at), ...up(ball.z) }} />}
        {sky && ball && !boss && (
          <span className={ball.how === "seen" || ball.how === "feet" ? "sky-ball" : "sky-ball maybe"} style={{ ...spot(...ball.at), ...up(Math.max(1, ball.z)) }}>
            {high && <b className="num">{Math.round(ball.z)} m</b>}
          </span>
        )}
      </div>
    </div>
  );
}
