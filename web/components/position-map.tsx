// 位置圖（我的、球員報告共用）：跟首頁、影片分析、組隊同一張草地、同一種圓圈。進攻方向朝右。
// 左右邊路（LB/RB 這種）兩邊各一個；資料庫左右存在一起，所以兩邊一起亮。
// 實心＝擅長（三線顏色）；虛線圈＋✕＝不擅長；灰色空心＝其他；★＝數據推薦。
import { lineOf, MAP_SPOTS } from "@/lib/positions";
import { Turf } from "./turf";

const DARK = "#0A0B0D";
const half = (pos: string, i: number) => (pos.includes("/") ? pos.split("/")[i] : pos);

export function PositionMap({ good, bad, rec = [], fit }: { good: string[]; bad: string[]; rec?: string[]; fit?: Record<string, number> }) {
  const label = `位置圖。擅長：${good.join("、") || "沒有填"}；不擅長：${bad.join("、") || "沒有填"}${rec.length ? `；數據推薦：${rec.join("、")}` : ""}`;
  // 有填的畫在最上面，擠在一起時才不會被蓋住
  const order = Object.entries(MAP_SPOTS).sort(([a], [b]) => Number(good.includes(a) || bad.includes(a)) - Number(good.includes(b) || bad.includes(b)));
  return (
    <svg viewBox="0 0 105 68" role="img" aria-label={label} style={{ width: "100%", height: "auto", display: "block", borderRadius: 6 }}>
      <Turf length={103} width={66} pad={1} transform="translate(1 1)" />
      {order.flatMap(([pos, spots]) => spots.map(([x, y], i) => {
        const on = good.includes(pos), off = bad.includes(pos), c = lineOf(pos).color, code = half(pos, i), r = on ? 5 : 4.4;
        return (
          <g key={pos + i} transform={`translate(${x} ${y})`}>
            <title>{`${pos}${on ? "：擅長" : off ? "：不擅長" : ""}${fit && Number.isFinite(fit[pos]) ? `，適合度 ${Math.round(fit[pos])}` : ""}`}</title>
            <circle r={r} fill={on ? c : DARK} stroke={on ? DARK : off ? c : "#646B77"} strokeWidth={on ? 0.35 : 0.5} strokeDasharray={off ? "1.4 1.1" : undefined} />
            <text className="num" textAnchor="middle" dominantBaseline="central" y={off ? 1.1 : 0} fontSize={code.length > 2 ? 3 : 3.5} fill={on ? DARK : off ? c : "#A9B0BA"}>{code}</text>
            {off && <text textAnchor="middle" dominantBaseline="central" y={-2} fontSize="2.6" fontWeight="700" fill={c}>✕</text>}
            {rec.includes(pos) && <g transform={`translate(${r * 0.78} ${-r * 0.78})`}><circle r="1.9" fill={DARK} /><text textAnchor="middle" dominantBaseline="central" y="0.1" fontSize="3" fill="#FACC15">★</text></g>}
          </g>
        );
      }))}
    </svg>
  );
}
