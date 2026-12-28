"use client";
// 球隊首頁：下一場（對手最大、直接回覆）→ 戰績數字 → 待辦、最近的比賽 → 聯賽賽程、裁判任務 → 隊員。
import Link from "next/link";
import { useParams } from "next/navigation";
import type { AttendanceAnswer, Match } from "@/lib/api";
import { teamRates } from "@/lib/attendance-rate";
import { useAuth } from "@/lib/auth";
import { matchEvent } from "@/lib/ics";
import { answerOf, countsFor, isLocked, kickoffLabel, meetLabel, splitGames } from "@/lib/matches";
import { useTeamView } from "@/lib/team";
import { record, whenLabel, type MatchView } from "@/lib/teamview";
import { todosFor } from "@/lib/todos";
import { AttendanceButtons, useAnswer } from "@/components/attendance-buttons";
import { TodoList } from "@/components/todos";
import { AddToCalendar } from "@/components/add-to-calendar";
import { Icon } from "@/components/icons";
import { AttendBar, Avatar, CaptainBadge, Kpi, ResultChip, useNow } from "@/components/ui";
import { AnimatedNumber } from "@/components/anim";
import { Bump } from "@/components/motion";

/** 「今天」「明天」「3 天後」 */
function inDays(iso: string, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = Math.round((day(new Date(iso)) - day(now)) / 86_400_000);
  return n <= 0 ? "今天" : n === 1 ? "明天" : `${n} 天後`;
}

/** 我們自己建立的下一場比賽：對手最大，下面是時間、地點，最後是「你會來嗎」和人數。 */
function NextGame({ teamId, m, now }: { teamId: string; m: Match; now: Date }) {
  const v = useTeamView();
  const save = useAnswer("match");
  const myId = v.myPlayer?.id ?? null;
  const answer = myId ? answerOf(v.data.attendance, m.id, myId) : null;
  const onAnswer = async (next: AttendanceAnswer | null) => { if (myId) await save(m.id, myId, next); };
  const facts = [m.meet_at && `集合 ${meetLabel(m.meet_at, m.kickoff)}`, m.location, m.jersey && `${m.jersey}球衣`, `${m.size} 人制`].filter(Boolean).join(" · ");

  return (
    <section aria-label="下一場比賽" className="next-box">
      <Link href={`/t/${teamId}/matches/${m.id}`} className="next-top">
        <span style={{ minWidth: 0 }}>
          <span className="next-k">下一場比賽 <span className="soon">{inDays(m.kickoff, now)}</span></span>
          <span className="next-opp">vs {m.opponent}</span>
        </span>
        <Icon name="next" size={22} />
      </Link>
      <div><span className="next-when">{kickoffLabel(m.kickoff)}</span><span className="muted" style={{ fontSize: 15 }}>{facts}</span></div>
      <div className="stack" style={{ gap: 14 }}>
        {myId && <AttendanceButtons answer={answer} locked={isLocked(m, now)} onAnswer={onAnswer} />}
        <AttendBar c={countsFor(v.data.attendance, m.id, v.players.length)} />
        <div className="chips" style={{ gap: "0 16px", marginLeft: -6 }}>
          {!v.archived && <Link href={`/t/${teamId}/lineup?match=${m.id}`} className="btn btn-text btn-sm"><Icon name="lineup" size={18} />排這場的陣容</Link>}
          <AddToCalendar events={[matchEvent(m, v.data.team.name)]} calName={v.data.team.name} fileName={`比賽 vs ${m.opponent}`} text />
        </div>
      </div>
    </section>
  );
}

/** 還沒建立自己的比賽時，用聯賽賽程表的下一場。 */
function NextMatch({ m, now }: { m: MatchView; now: Date }) {
  return (
    <section aria-label="下一場比賽" className="next-box">
      <div>
        <span className="next-k">下一場比賽 <span className="soon">{inDays(m.kickoff.toISOString(), now)}</span></span>
        <span className="next-opp">vs {m.opp}</span>
      </div>
      <div><span className="next-when">{whenLabel(m.fixture, true)}</span>
        <span className="muted" style={{ fontSize: 15 }}>系際聯賽{m.fixture.round !== null && ` · 第 ${m.fixture.round} 輪`} · {m.side}</span></div>
    </section>
  );
}

export default function TeamHome() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const auth = useAuth();
  const now = useNow();
  const todos = todosFor(v, teamId, !!auth.profile?.is_admin, now).filter((t) => t.key !== "refill");
  const upcoming = v.matches.filter((m) => !m.result && m.kickoff.getTime() + 2 * 3_600_000 > now.getTime());
  const results = v.matches.filter((m) => m.result).reverse();
  const duties = v.duties.filter((d) => d.kickoff && d.kickoff.getTime() + 3_600_000 > now.getTime());
  const roster = v.players.slice().sort((a, b) => {
    const o = (x: typeof a) => (x.badge === "C" ? 0 : x.badge === "VC" ? 1 : 2);
    return o(a) - o(b) || (parseInt(a.jersey_number || "999", 10) - parseInt(b.jersey_number || "999", 10)) || a.name.localeCompare(b.name, "zh-Hant");
  });
  const noLeague = !v.data.team.league_name;
  const nextGame = splitGames(v.data.matches, now).upcoming[0];
  const rec = record(results);
  // 出席率：已經結束的比賽和練習加在一起，請假不算進分母。全隊的只有球隊管理員看得到，球員看到的是自己的
  const rate = teamRates(v.isCoach ? v.players.map((p) => p.id) : v.me.player_id ? [v.me.player_id] : [], v.data.matches, v.data.attendance, v.data.practices, v.data.practiceAttendance, now)
    .reduce((s, r) => ({ got: s.got + r.match.attended + r.practice.attended, due: s.due + r.match.counted + r.practice.counted }), { got: 0, due: 0 });
  const base = `/t/${teamId}`;

  return (
    <div className="page-stack">
      <header className="hide-sm">
        <h1 style={{ margin: 0, fontSize: 24 }}>{v.data.team.name}</h1>
        <p className="faint" style={{ margin: 0 }}>{v.data.team.season ? `${v.data.team.season} · ` : ""}{v.players.length} 位隊員</p>
      </header>

      {nextGame ? <NextGame teamId={teamId} m={nextGame} now={now} /> : upcoming[0] ? <NextMatch m={upcoming[0]} now={now} /> : (
        <section className="next-box" aria-label="下一場比賽">
          <span className="next-k">下一場比賽</span>
          <p className="muted" style={{ margin: 0 }}>
            {noLeague ? "這一隊還沒設定聯賽隊名，賽程對不起來。" : "目前沒有排定的比賽。"}
            {v.isCoach && <> <Link href={`${base}/matches`}>去「比賽」頁新增一場</Link>。</>}
          </p>
        </section>
      )}

      {(results.length > 0 || rate.due > 0) && (
        <div className="kpis four">
          <Kpi label="勝-和-負" value={<span className="wdl"><span className="w"><AnimatedNumber value={rec.w} digits={0} id={`${teamId} w`} /></span><i>-</i><span className="d"><AnimatedNumber value={rec.d} digits={0} id={`${teamId} d`} /></span><i>-</i><span className="l"><AnimatedNumber value={rec.l} digits={0} id={`${teamId} l`} /></span></span>} sub={`積分 ${rec.points}`} />
          <Kpi label={v.isCoach ? "全隊出席率" : "我的出席率"} value={rate.due ? <><AnimatedNumber value={Math.round((rate.got / rate.due) * 100)} digits={0} id={`${teamId} rate`} />%</> : "—"} />
          <Kpi label="進球" value={<AnimatedNumber value={rec.gf} digits={0} id={`${teamId} gf`} />} />
          <Kpi label="失球" value={<AnimatedNumber value={rec.ga} digits={0} id={`${teamId} ga`} />} />
        </div>
      )}

      <div className="grid2">
        <section className="sec" aria-labelledby="todo-h">
          <div className="sec-head"><h2 id="todo-h">待辦</h2>{todos.length > 0 && <span className="faint"><Bump value={todos.length} /> 件</span>}</div>
          <TodoList todos={todos} />
        </section>
        <section className="sec" aria-labelledby="res-h">
          <div className="sec-head"><h2 id="res-h">最近的比賽</h2><Link href={`${base}/matches`}>全部比賽</Link></div>
          {results.length === 0 && <p className="muted" style={{ margin: 0 }}>還沒有比賽結果。</p>}
          <div className="list">
            {results.slice(0, 5).map((m) => (
              <div key={m.fixture.id} className="row">
                <span className="grow"><b>vs {m.opp}</b><span className="faint" style={{ fontSize: 14 }}>{whenLabel(m.fixture)}</span></span>
                <span className="num" style={{ fontSize: 20 }}>{m.score}</span><ResultChip r={m.result!} />
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="grid2">
        <section className="sec" aria-labelledby="up-h">
          <h2 id="up-h">聯賽賽程</h2>
          {upcoming.length === 0 && <p className="muted" style={{ margin: 0 }}>沒有排定的比賽。</p>}
          <div className="list">
            {upcoming.slice(0, 6).map((m) => (
              <div key={m.fixture.id} className="row">
                <span className="grow"><b>vs {m.opp}</b><span className="faint" style={{ fontSize: 14 }}>{whenLabel(m.fixture)}{m.fixture.round !== null && ` · 第 ${m.fixture.round} 輪`}</span></span>
                <span className="pill">{m.side}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="sec" aria-labelledby="duty-h">
          <h2 id="duty-h">裁判任務</h2>
          {duties.length === 0 && <p className="muted" style={{ margin: 0 }}>接下來沒有裁判任務。</p>}
          <div className="list">
            {duties.slice(0, 8).map((d) => {
              const mine = !!d.player_id && d.player_id === v.me.player_id;
              return (
                <div key={d.id} className="row">
                  <span className="grow"><b>{d.fixture ? `${d.fixture.home} vs ${d.fixture.away}` : "比賽"}</b>
                    <span className="faint" style={{ fontSize: 14 }}>{d.role}{d.fixture ? ` · ${whenLabel(d.fixture)}` : ""}</span></span>
                  {mine ? <span className="role c" style={{ fontSize: 14 }}>你</span>
                    : d.playerName ? <span>{d.playerName}</span> : <span style={{ color: "var(--red)" }}>還沒排</span>}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="sec" aria-labelledby="roster-h">
        <div className="sec-head"><h2 id="roster-h">隊員（{roster.length}）</h2><Link href={`${base}/players`}>看全隊能力</Link></div>
        {roster.length === 0 && <p className="muted" style={{ margin: 0 }}>名單上還沒有人。隊友加入後選「申請新增名字」，球隊管理員確認就會出現在這裡。</p>}
        <div className="mates">
          {roster.map((p) => (
            <Link key={p.id} prefetch className="mate" href={`${base}/players/${p.id}`} aria-label={`打開${p.name}的球員報告`}>
              <Avatar size={44} />
              <span className="grow">
                <b>{p.name} <CaptainBadge badge={p.badge} /></b>
                <span className="faint" style={{ fontSize: 14 }}>{[p.jersey_number && `${p.jersey_number} 號`, p.nickname].filter(Boolean).join(" · ") || "還沒有背號"}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
