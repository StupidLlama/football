"use client";
// 比賽列表（F7 出賽登記 + F4 的「即將進行／已結束」部分）。
// 已分析、跑動數據、表現評分是 v3/v4 影片分析的事，這裡不做。
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { matchFromFixture, type AttendanceAnswer } from "@/lib/api";
import { answerOf, countsFor, importableFixtures, isLocked, resultOf, scoreLabel, splitGames } from "@/lib/matches";
import { useTeamView } from "@/lib/team";
import { useAnswer } from "@/components/attendance-buttons";
import { MatchForm } from "@/components/match-form";
import { Glide } from "@/components/glide";
import { Icon } from "@/components/icons";
import { SwipeAnswer } from "@/components/swipe-answer";
import { ResultChip, useNow, useToast } from "@/components/ui";
import { latestVideo, videoLabel } from "@/lib/video";
import { FlowList } from "@/components/motion";

const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
const pad = (n: number) => String(n).padStart(2, "0");

type Tab = "upcoming" | "done";

export default function MatchesPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const router = useRouter();
  const v = useTeamView();
  const say = useToast();
  const save = useAnswer("match");
  const now = useNow();
  const [tab, setTab] = useState<Tab>("upcoming");
  const [dir, setDir] = useState("");
  const go = (t: Tab) => { if (t !== tab) { setDir(t === "done" ? "in-r" : "in-l"); setTab(t); } };
  const [creating, setCreating] = useState(false);

  const { upcoming, done } = splitGames(v.data.matches, now);
  const manage = v.isCoach && !v.archived;   // 舊賽季只能看
  const importable = manage ? importableFixtures(v.data.fixtures, v.data.matches, v.data.team.league_name, now) : [];
  const myId = v.myPlayer?.id ?? null;
  const list = tab === "upcoming" ? upcoming : done;

  const onAnswer = async (matchId: string, next: AttendanceAnswer | null) => { if (myId) await save(matchId, myId, next); };

  const onImport = async (fixtureId: string) => {
    const r = await matchFromFixture(teamId, fixtureId);
    if (r.status === "ok") { say(r.existed ? "這場比賽已經建立過了" : "已建立比賽"); await v.reload(); }
    else say(r.detail ?? "建立失敗");
  };

  return (
    <section className="stack" style={{ gap: 16 }}>
      <header className="sec-head">
        <h1 className="hide-sm" style={{ margin: 0, fontSize: 24 }}>比賽</h1>
        {manage && !creating && <button type="button" className="btn btn-main" onClick={() => setCreating(true)}><Icon name="plus" size={18} />新增比賽</button>}
      </header>

      {creating && (
        <div className="rise"><MatchForm teamId={teamId} match={null}
          onSaved={(id) => { setCreating(false); say("已建立比賽"); v.reload(); router.push(`/t/${teamId}/matches/${id}`); }}
          onCancel={() => setCreating(false)} /></div>
      )}

      {manage && importable.length > 0 && (
        <details className="panel pad">
          <summary className="fold">從系際聯賽賽程帶入（{importable.length}）</summary>
          <p className="faint" style={{ fontSize: 13, margin: "8px 0" }}>
            聯賽賽程表上還沒建立成比賽的場次；建立後兩邊會連起來，之後聯賽賽程改了比分不會自動同步過來。
          </p>
          <div className="stack" style={{ gap: 2 }}>
            {importable.map((f) => (
              <div key={f.id} className="row" style={{ flexWrap: "wrap" }}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>vs {f.home === v.data.team.league_name ? f.away : f.home}</b>
                  <span className="faint" style={{ marginLeft: 8, fontSize: 14 }}>
                    {f.day.slice(5).replace("-", "/")} {f.start_time?.slice(0, 5)}{f.round !== null ? ` · 第 ${f.round} 輪` : ""}
                  </span>
                </span>
                <button type="button" className="btn btn-line btn-sm" onClick={() => onImport(f.id)}>建立比賽</button>
              </div>
            ))}
          </div>
        </details>
      )}

      <div role="radiogroup" aria-label="比賽狀態" className="seg">
        <Glide />
        <button type="button" role="radio" aria-checked={tab === "upcoming"} onClick={() => go("upcoming")}>接下來（{upcoming.length}）</button>
        <button type="button" role="radio" aria-checked={tab === "done"} onClick={() => go("done")}>已結束（{done.length}）</button>
      </div>

      {list.length === 0 && <p className="muted" style={{ margin: 0 }}>{tab === "upcoming" ? "目前沒有排定的比賽。" : "還沒有比賽結束。"}</p>}

      <FlowList key={tab} className={`list ${dir}`}>
        {list.map((m) => {
          const mine = myId ? answerOf(v.data.attendance, m.id, myId) : null;
          const d = new Date(m.kickoff), res = resultOf(m), c = countsFor(v.data.attendance, m.id, v.players.length), open = tab === "upcoming" && !!myId && !v.archived && !isLocked(m, now);
          const video = tab === "done" ? videoLabel(latestVideo(v.data.videos, m.id)) : "";
          const row = (
            <Link className="rowb" prefetch href={`/t/${teamId}/matches/${m.id}`} draggable={false}>
              <span className="when"><b>{pad(d.getMonth() + 1)}/{pad(d.getDate())}</b>週{WEEK[d.getDay()]} {pad(d.getHours())}:{pad(d.getMinutes())}</span>
              <span className="grow"><b style={{ fontSize: 17 }}>vs {m.opponent}</b>
                <span className="faint" style={{ fontSize: 14 }}>{[m.location, m.jersey && `球衣 ${m.jersey}`, `${m.size} 人制`, video].filter(Boolean).join(" · ")}</span>
                <span className="faint" style={{ fontSize: 14 }}>出席 {c.in} · 請假 {c.out}<span className="hide-sm" style={{ color: "inherit" }}> · {tab === "done" ? "沒回覆" : "未回覆"} {c.pending}</span></span></span>
              {tab === "upcoming" && myId && (
                <span className="muted" style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap", fontSize: 15 }}>
                  {!mine && <span className="dot" />}{mine === "in" ? "你：出席" : mine === "out" ? "你：請假" : "還沒回覆"}
                </span>
              )}
              {tab === "done" && scoreLabel(m) && <span className="num" style={{ fontSize: 20, whiteSpace: "nowrap" }}>{scoreLabel(m)}</span>}
              {tab === "done" && res && <ResultChip r={res} />}
              <Icon name="next" size={18} />
            </Link>
          );
          return open
            ? <SwipeAnswer key={m.id} label={`vs ${m.opponent}`} answer={mine} onAnswer={(next) => onAnswer(m.id, next)}>{row}</SwipeAnswer>
            : <div key={m.id}>{row}</div>;
        })}
      </FlowList>
      {tab === "upcoming" && myId && !v.archived && list.length > 0 && <p className="faint touch-only" style={{ margin: 0, fontSize: 14 }}>往左滑一場比賽，可以直接回覆。</p>}
    </section>
  );
}
