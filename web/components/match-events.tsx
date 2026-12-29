"use client";
// v3.5 可能的傳球、丟球、射門（lib/ball.ts 的 suggestEvents）：AI 只建議，球隊管理員按「對」才算數。
// 答案只存在這個瀏覽器（localStorage）。
import { useEffect, useState } from "react";
import type { Suggestion } from "@/lib/ball";
import { clock } from "@/lib/video";

const WHAT = { pass: "傳球", lost: "丟球", shot: "射門" } as const;
export const keyOf = (e: Suggestion<string>) => `${e.kind}-${e.t.toFixed(1)}`;

export function useAnswers(videoId: string) {
  const [said, setSaid] = useState<[string, boolean][]>([]);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(`fap.events.${videoId}`) ?? "[]"); setSaid(Array.isArray(v) ? v : []); }
    catch { setSaid([]); }
  }, [videoId]);
  const save = (v: [string, boolean][]) => {
    setSaid(v);
    try { localStorage.setItem(`fap.events.${videoId}`, JSON.stringify(v)); } catch { /* 無痕模式：這次用得到，下次要重按 */ }
  };
  return [said, save] as const;
}

export function MatchEvents({ events, said, save, who, side, onReplay }: {
  events: Suggestion<string>[]; said: [string, boolean][]; save: (v: [string, boolean][]) => void;
  who: (no: number) => string; side: (team: string) => string; onReplay: (no: number, t: number, other?: number) => void;
}) {
  const answers = new Map(said), left = events.filter((e) => !answers.has(keyOf(e))), yes = events.filter((e) => answers.get(keyOf(e)));
  const teams = [...new Set(events.map((e) => e.team))].sort();
  return (
    <details style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
      <summary>傳球和射門（還有 <b className="num">{left.length}</b> 個要確認）</summary>
      <div className="stack" style={{ gap: 8, paddingTop: 8 }}>
        {teams.map((team) => (
          <p key={team} style={{ margin: 0 }}>{side(team)}：{(["pass", "lost", "shot"] as const).map((k) => `${WHAT[k]} ${yes.filter((e) => e.team === team && e.kind === k).length}`).join("、")}</p>
        ))}
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>只算你按過「對」的。看不到球的時候會漏掉，猜錯的按「不是」。答案只存在這台裝置的瀏覽器。</p>
        {left.slice(0, 5).map((e) => (
          <div key={keyOf(e)} className="stack" style={{ gap: 6 }}>
            <span style={{ fontSize: 14 }}><span className="num">{clock(e.t)}</span> {side(e.team)}{WHAT[e.kind]}：{who(e.no)}{e.to !== undefined && ` → ${who(e.to)}`}</span>
            <div className="chips">
              <button type="button" className="btn btn-line btn-sm" onClick={() => onReplay(e.no, e.t, e.to)}>重播</button>
              <button type="button" className="btn btn-line btn-sm" onClick={() => save([...said, [keyOf(e), true]])}>對</button>
              <button type="button" className="btn btn-line btn-sm" onClick={() => save([...said, [keyOf(e), false]])}>不是</button>
            </div>
          </div>
        ))}
        {said.length > 0 && <div><button type="button" className="btn btn-line btn-sm" onClick={() => save(said.slice(0, -1))}>復原上一個答案</button></div>}
      </div>
    </details>
  );
}
