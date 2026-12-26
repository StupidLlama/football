"use client";
// v3.3 熱區圖：一隊或一個人平常待在球場哪裡（計算在 lib/heatmap.ts）。畫在跟即時球場圖同一個框裡，方向也一樣。
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { findSides, heatColor, heatOf, type Heat, type Spot } from "@/lib/heatmap";
import type { Size } from "@/lib/pitch";
import { clock, type OurSide } from "@/lib/video";
import type { Paints } from "@/lib/team-color";
import { PitchBase } from "./live-pitch";

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** 一格一個像素的小圖，放大時瀏覽器會把它變平滑。 */
function picture(heat: Heat, color: [number, number, number]): string {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = heat.cols; c.height = heat.rows;
  if (!g) return "";
  const img = g.createImageData(heat.cols, heat.rows);
  for (let y = 0; y < heat.rows; y++) for (let x = 0; x < heat.cols; x++)
    img.data.set(heatColor(heat.cells[(heat.rows - 1 - y) * heat.cols + x], color), (y * heat.cols + x) * 4);     // 圖的 y 往下，球場的 y 往遠邊線
  g.putImageData(img, 0, 0);
  return c.toDataURL();
}

export type Person = { id: string; label: string; numbers: number[] };

export function HeatMap({ head, paints, size, spots, our, people, selected, time, length }: {
  /** 即時位置／熱區圖的切換：放在說明那一欄最上面，球場圖才能緊貼著影片 */
  head: ReactNode; paints: Paints; size: Size; spots: Spot[]; our: OurSide | null; people: Person[]; selected: number | null; time: number; length: number;
}) {
  const known = our === "A" || our === "B", mine = known ? our : "A", other = mine === "A" ? "B" : "A";
  const [who, setWho] = useState(selected === null ? "mine" : "number");
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);     // null = 整段
  const end = Math.max(1, Math.ceil(length || spots.reduce((n, s) => Math.max(n, s.t), 0)));
  const sides = useMemo(() => findSides(spots), [spots]);
  const from = range?.from ?? 0, to = range?.to ?? end;
  const person = people.find((p) => p.id === who) ?? null;
  const pickNumber = who === "number" && selected !== null, numbers = pickNumber ? [selected] : person?.numbers ?? null;
  const side = useMemo(() => {
    if (!numbers) return who === "other" ? other : mine;
    const own = spots.filter((s) => numbers.includes(s.no)), a = own.filter((s) => s.side === "A").length;
    return a * 2 >= own.length ? "A" as const : "B" as const;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots, who, selected, mine, other, people]);
  const heat = useMemo(
    () => heatOf(spots, size, sides, { side, from, to, keep: (s) => (numbers ? numbers.includes(s.no) : s.side === side && !s.keeper) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spots, size, sides, side, from, to, who, selected, people]);
  const color = paints[side].line;
  const [src, setSrc] = useState("");
  useEffect(() => { setSrc(heat ? picture(heat, rgb(color)) : ""); }, [heat, color]);
  const [spot, setSpot] = useState<{ x: number; y: number; share: number } | null>(null);
  const right = sides ? (side === "A") === sides.aRight : null;
  const name = pickNumber ? `編號 ${selected}` : person?.label ?? (who === "other" ? (known ? "對手" : "B 隊") : known ? "我們" : "A 隊");
  const parts: [string, number, number][] = sides?.swap != null ? [["上半場", 0, sides.swap], ["下半場", sides.swap, end]] : [["前半段", 0, Math.round(end / 2)], ["後半段", Math.round(end / 2), end]];
  const is = (a: number, b: number) => from === a && to === b;
  const percent = (k: number) => `${Math.round(k * 100)}%`;

  /** 滑鼠（手指）在球場上哪裡：那附近 10×10 公尺佔多少時間。 */
  const point = (e: React.PointerEvent<SVGRectElement>) => {
    if (!heat) return;
    const b = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * size.length, y = (1 - (e.clientY - b.top) / b.height) * size.width;
    let near = 0, all = 0;
    heat.cells.forEach((v, i) => { all += v; if (Math.abs((i % heat.cols) + 0.5 - x) <= 5 && Math.abs(Math.floor(i / heat.cols) + 0.5 - y) <= 5) near += v; });
    setSpot({ x, y, share: near / all });
  };

  return (
    <>
      <div>
        <PitchBase size={size} label={`${name}的熱區圖，越亮的地方待越久`}>
          {src && <image href={src} x={0} y={0} width={size.length} height={size.width} preserveAspectRatio="none" pointerEvents="none" />}
          {right !== null && (
            <text x={size.length / 2} y={-1.4} textAnchor="middle" fontSize="3" fill="#E9EDF3">{right ? "進攻方向 →" : "← 進攻方向"}</text>
          )}
          {spot && <rect x={spot.x - 5} y={size.width - spot.y - 5} width={10} height={10} fill="none" stroke="#FFFFFF" strokeWidth="0.4" pointerEvents="none" />}
          <rect width={size.length} height={size.width} fill="transparent" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setSpot(null)} />
        </PitchBase>
      </div>
      <div className="stack live-side" style={{ gap: 12 }}>
        {head}
        <label className="stack" style={{ gap: 4 }}>
          <span className="muted" style={{ fontSize: 13 }}>看誰</span>
          <select className="field" value={pickNumber || person || who === "other" ? who : "mine"} onChange={(e) => setWho(e.target.value)}>
            <option value="mine">{known ? "我們全隊" : "A 隊"}</option>
            <option value="other">{known ? "對手全隊" : "B 隊"}</option>
            {selected !== null && <option value="number">編號 {selected}（剛剛點的）</option>}
            {people.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <div className="stack" style={{ gap: 6 }}>
          <span className="muted" style={{ fontSize: 13 }}>看哪一段：<span className="num">{clock(from)}</span> 到 <span className="num">{clock(to)}</span></span>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={is(0, end)} onClick={() => setRange(null)}>整段</button>
            {parts.map(([label, a, b]) => <button key={label} type="button" className="chip" aria-pressed={is(a, b)} onClick={() => setRange({ from: a, to: b })}>{label}</button>)}
          </div>
          <div className="chips">
            <button type="button" className="btn btn-line btn-sm" disabled={time >= to} onClick={() => setRange({ from: Math.floor(time), to })}>從影片這一刻開始</button>
            <button type="button" className="btn btn-line btn-sm" disabled={time <= from} onClick={() => setRange({ from, to: Math.ceil(time) })}>到影片這一刻結束</button>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }} className="muted">
          很少去
          <i aria-hidden style={{ flex: 1, maxWidth: 180, height: 10, borderRadius: 3, background: `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((k) => { const [r, g, b, a] = heatColor(k, rgb(color)); return `rgba(${r},${g},${b},${a / 255})`; }).join(",")}), #0F2A1E` }} />
          最常待
        </div>
        <p style={{ margin: 0, minHeight: 24, fontSize: 14 }} role="status">
          {!heat ? "這一段看不到他。" : spot ? <>這個方框（10×10 公尺）：<b className="num">{percent(spot.share)}</b> 的時間</> : <span className="faint">滑到或點球場上任何地方，看佔多少時間。</span>}
        </p>
        {heat?.thirds && heat.lanes && (
          <table className="heat-table num">
            <tbody>
              {([[["後場", "中場", "前場"], heat.thirds], [["左路", "中路", "右路"], heat.lanes]] as const).map(([names, v]) => (
                <tr key={names[0]}>{names.map((n, i) => <td key={n}><span className="muted">{n}</span> <b>{percent(v[i])}</b></td>)}</tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>
          {!numbers && "守門員、裁判不算在內。"}{sides?.swap != null && `${clock(sides.swap)} 左右換邊，下半場的位置已經轉過來，跟上半場往同一邊攻。`}
          {sides === null && "這一段看不出兩隊往哪邊攻，所以不分前場、後場。"}{numbers && heat && `看得到他的時間加起來 ${clock(heat.seconds)}。`}
          {people.length === 0 && "把編號寫上名字，就能看每一位球員。"}
        </p>
      </div>
    </>
  );
}
