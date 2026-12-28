// 陣容的小球場（聊天室的附件）：跟組隊同一張草地、同一種圓圈，只能看。
import type { Formation, Picks } from "@/lib/lineup";
import { Turf } from "./turf";

const cut = (s: string) => ([...s].length > 6 ? `${[...s].slice(0, 5).join("")}…` : s);

export function LineupMini({ formation, picks, players }: {
  formation: Formation; picks: Picks; players: { id: string; name: string; jersey_number: string | number | null }[];
}) {
  const men = formation.slots.map((s) => ({ s, p: players.find((x) => x.id === picks[s.code]) }));
  const label = `陣容預覽，${formation.name}：${men.map(({ s, p }) => `${s.code} ${p?.name ?? "空著"}`).join("、")}`;
  return (
    <svg viewBox="0 0 105 68" role="img" aria-label={label} className="lineup-mini">
      <Turf length={103} width={66} pad={1} transform="translate(1 1)" />
      {men.map(({ s, p }) => (
        <g key={s.code} transform={`translate(${s.x} ${68 - s.y - 1.8})`}>
          <circle r="3.7" fill={p ? "#60A5FA" : "#0A0B0D"} stroke={p ? "#0A0B0D" : "#8B929C"} strokeWidth=".4" strokeDasharray={p ? undefined : "1.2 1"} />
          <text className="num" textAnchor="middle" dominantBaseline="central" fontSize={p ? 4 : 2.8} fontWeight="700" fill={p ? "#0A0B0D" : "#A9B0BA"}>{p ? p.jersey_number ?? "" : s.code}</text>
          {p && <text className="lm-name" textAnchor="middle" y="7.6" fontSize="3.6">{cut(p.name)}</text>}
        </g>
      ))}
    </svg>
  );
}
