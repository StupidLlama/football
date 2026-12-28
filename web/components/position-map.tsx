// 位置圖（我的、球員報告共用）：跟首頁、影片分析、組隊同一張草地、同一種圓圈。進攻方向朝右。
// 左右邊路（LB/RB 這種）兩邊各一個，分開選、分開亮；數據推薦和適合度看不出左右，兩邊一樣。
// 有 onPick 就能點：離手指最近的那個圓圈算點到，手機上不用點很準；鍵盤用 Tab 和 Enter。
// 實心＝擅長（三線顏色）；虛線圈＋✕＝不擅長；灰色空心＝其他；★＝數據推薦。
import type { KeyboardEvent, MouseEvent } from "react";
import { lineOf, MAP_SPOTS, splitSides } from "@/lib/positions";
import { Turf } from "./turf";

const DARK = "#0A0B0D";
const half = (pos: string, i: number) => (pos.includes("/") ? pos.split("/")[i] : pos);
const SPOTS = Object.entries(MAP_SPOTS).flatMap(([pos, spots]) => spots.map(([x, y], i) => ({ pos, i, x, y, code: half(pos, i) })));

export function PositionMap({ good, bad, rec = [], fit, onPick }: { good: string[]; bad: string[]; rec?: string[]; fit?: Record<string, number>; onPick?: (pos: string) => void }) {
  const goods = splitSides(good), bads = splitSides(bad);
  const label = `位置圖。擅長：${good.join("、") || "沒有填"}；不擅長：${bad.join("、") || "沒有填"}${rec.length ? `；數據推薦：${rec.join("、")}` : ""}`;
  const tap = (e: MouseEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 105, y = ((e.clientY - b.top) / b.height) * 68;
    const [near] = SPOTS.map((s) => ({ code: s.code, d: Math.hypot(s.x - x, s.y - y) })).sort((a, c) => a.d - c.d);
    if (near.d <= 7.5) onPick?.(near.code);
  };
  // 有填的畫在最上面，擠在一起時才不會被蓋住
  // 可以點的時候順序不動，不然鍵盤的焦點會跑掉
  const has = (c: string) => Number(goods.includes(c) || bads.includes(c));
  const order = onPick ? SPOTS : SPOTS.slice().sort((a, b) => has(a.code) - has(b.code));
  return (
    <svg viewBox="0 0 105 68" role={onPick ? "group" : "img"} aria-label={label} onClick={onPick && tap} className={onPick ? "pos-pick" : undefined} style={{ width: "100%", height: "auto", display: "block", borderRadius: 6 }}>
      <Turf length={103} width={66} pad={1} transform="translate(1 1)" />
      {order.map(({ pos, i, x, y, code }) => {
        const on = goods.includes(code), off = bads.includes(code), c = lineOf(pos).color, r = on ? 5 : 4.4;
        return (
          <g key={pos + i} transform={`translate(${x} ${y})`} className="pos-dot" {...(onPick && (i === 0 || pos.includes("/")
            ? { role: "button", tabIndex: 0, "aria-label": `${code}：${on ? "擅長" : off ? "不擅長" : "沒選"}，按一下切換`,
              onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(code); } } }
            : { "aria-hidden": true }))}>
            <title>{`${code}${on ? "：擅長" : off ? "：不擅長" : ""}${fit && Number.isFinite(fit[pos]) ? `，適合度 ${Math.round(fit[pos])}` : ""}`}</title>
            <circle r={r} fill={on ? c : DARK} stroke={on ? DARK : off ? c : "#646B77"} strokeWidth={on ? 0.35 : 0.5} strokeDasharray={off ? "1.4 1.1" : undefined} />
            <text className="num" textAnchor="middle" dominantBaseline="central" y={off ? 1.1 : 0} fontSize={code.length > 2 ? 3 : 3.5} fill={on ? DARK : off ? c : "#A9B0BA"}>{code}</text>
            {off && <text textAnchor="middle" dominantBaseline="central" y={-2} fontSize="2.6" fontWeight="700" fill={c}>✕</text>}
            {rec.includes(pos) && <g transform={`translate(${r * 0.78} ${-r * 0.78})`}><circle r="1.9" fill={DARK} /><text textAnchor="middle" dominantBaseline="central" y="0.1" fontSize="3" fill="#FACC15">★</text></g>}
          </g>
        );
      })}
    </svg>
  );
}
