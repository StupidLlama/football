"use client";
// 比賽詳情：完整資訊、出席登記（自己 + 球隊管理員可以幫全隊登記）、去排陣容。
import { IconButton } from "@/components/icon-button";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { deleteMatch, postMessage, type AttendanceAnswer } from "@/lib/api";
import { answerOf, groupPlayers, isLocked, kickoffLabel, meetLabel, resultOf, scoreLabel } from "@/lib/matches";
import { useTeamView } from "@/lib/team";
import { BackButton } from "@/components/back-button";
import { AnswerRow, AttendanceButtons, useAnswer } from "@/components/attendance-buttons";
import { ConfirmButton } from "@/components/confirm-button";
import { MatchForm } from "@/components/match-form";
import { AddToCalendar } from "@/components/add-to-calendar";
import { matchEvent } from "@/lib/ics";
import { Icon } from "@/components/icons";
import { sortRoster } from "@/lib/roster";
import { message } from "@/lib/status";
import { AttendBar, ErrorBox, ResultChip, useNow, useToast } from "@/components/ui";
import { MatchVideoLink } from "@/components/match-video";
import { Bump, FlowList } from "@/components/motion";

const BUCKET_LABEL = { in: "出席", out: "請假", pending: "還沒回覆" } as const;

export default function MatchDetailPage() {
  const { teamId, matchId } = useParams<{ teamId: string; matchId: string }>();
  const router = useRouter();
  const v = useTeamView();
  const say = useToast();
  const save = useAnswer("match");
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const [helping, setHelping] = useState(false);

  const m = v.data.matches.find((x) => x.id === matchId);
  if (!m) {
    return (
      <section className="stack" style={{ gap: 16 }}>
        <ErrorBox text="找不到這場比賽，可能已經被刪除了。" />
        <BackButton fallback={`/t/${teamId}/matches`} label="回比賽列表" />
      </section>
    );
  }

  const myId = v.myPlayer?.id ?? null;
  const myAnswer = myId ? answerOf(v.data.attendance, m.id, myId) : null;
  const locked = isLocked(m, now);
  const groups = groupPlayers(v.players, v.data.attendance, m.id);
  const done = m.our_score !== null;

  const onAnswer = async (next: AttendanceAnswer | null) => { if (myId) await save(m.id, myId, next); };

  const onDelete = async () => {
    const r = await deleteMatch(m.id);
    if (r.status === "ok") { say("已刪除"); await v.reload(); router.push(`/t/${teamId}/matches`); }
    else say(r.detail ?? "刪除失敗");
  };

  if (editing) {
    return (
      <section className="stack rise" style={{ gap: 16 }}>
        <h1 className="hide-sm" style={{ margin: 0, fontSize: 24 }}>編輯比賽</h1>
        <MatchForm teamId={teamId} match={m} onSaved={async () => { setEditing(false); say("已儲存"); await v.reload(); }}
          onCancel={() => setEditing(false)} />
      </section>
    );
  }

  const manage = v.isCoach && !v.archived;
  const res = resultOf(m);
  const facts = [m.meet_at && `集合 ${meetLabel(m.meet_at, m.kickoff)}`, m.location, m.jersey && `球衣 ${m.jersey}`, `${m.size} 人制`].filter(Boolean).join(" · ");
  const names = groups.pending.map((p) => p.nickname.trim() || p.name).join("、");
  const note = `${kickoffLabel(m.kickoff)} vs ${m.opponent} 還沒回覆的人：${names}。要不要來請到「比賽」按一下，謝謝！`;
  const remind = async () => {
    const r = await postMessage(teamId, note);
    say(r.status === "ok" ? "已經在聊天室提醒了" : message(r));
  };

  return (
    <section className="page-stack">
      <BackButton fallback={`/t/${teamId}/matches`} label="比賽" />
      <header className="stack" style={{ gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 32, overflowWrap: "anywhere" }}>vs {m.opponent}</h1>
        <p className="next-when" style={{ margin: 0 }}>{kickoffLabel(m.kickoff)}</p>
        <p className="muted" style={{ margin: 0 }}>{facts}</p>
        {done && (
          <p style={{ margin: "8px 0 0", display: "flex", alignItems: "center", gap: 14 }}>
            <span className="sr-only">比分</span><span className="num" style={{ fontSize: 44, lineHeight: 1.1 }}>{scoreLabel(m)}</span>{res && <ResultChip r={res} />}
          </p>
        )}
        {m.note && <p className="muted" style={{ margin: "8px 0 0", whiteSpace: "pre-wrap" }}>{m.note}</p>}
      </header>

      {myId && (
        <section className="sec" aria-labelledby="mine-h">
          <h2 id="mine-h">{locked ? "你的登記" : "你會來嗎？"}</h2>
          <AttendanceButtons answer={myAnswer} locked={locked} onAnswer={onAnswer} />
        </section>
      )}
      {!locked && <div><AddToCalendar events={[matchEvent(m, v.data.team.name)]} calName={v.data.team.name} fileName={`${v.data.team.name}-vs-${m.opponent}`} /></div>}

      <section className="sec" aria-labelledby="who-h">
        <h2 id="who-h">{locked ? "誰有來" : "誰會來"}</h2>
        <AttendBar c={{ in: groups.in.length, out: groups.out.length, pending: groups.pending.length }} />
        <div className="stack" style={{ gap: 16 }}>
          {(["in", "out", "pending"] as const).map((b) => (
            <div key={b} className="stack" style={{ gap: 4 }}>
              <p className="faint" style={{ margin: 0 }}>{BUCKET_LABEL[b]}（<Bump value={groups[b].length} />）</p>
              <FlowList className="names">
                {sortRoster(groups[b]).map((p) => <span key={p.id} title={p.name}><span className="num faint">{p.jersey_number ?? "—"}</span><span className="n1">{p.name}</span>{p.id === myId && <span className="role">你</span>}</span>)}
                {/* 我不在這一組也幫我留一格：我改答案時三組的高度都不變，下面的東西不會跳 */}
                {!groups[b].some((p) => p.id === myId) && <span key="hold" className="faint">{groups[b].length ? "" : "沒有人"}</span>}
              </FlowList>
            </div>
          ))}
        </div>
        {manage && (
          <div className="chips">
            {!locked && groups.pending.length > 0 && (
              <ConfirmButton safe className="btn btn-line btn-sm" label="在聊天室提醒還沒回覆的人…" title="在聊天室提醒？" confirm="送到聊天室" onConfirm={remind}
                detail={<><p style={{ margin: "0 0 8px" }}>全隊都看得到這則訊息，有設定 Discord 通知的話也會推過去：</p>
                  <p style={{ margin: 0, padding: "10px 14px", borderRadius: 6, background: "var(--dark)", color: "#FFFFFF" }}>{note}</p></>} />
            )}
            <button type="button" className="btn btn-line btn-sm" aria-expanded={helping} onClick={() => setHelping(!helping)}>{helping ? "改好了，收起來" : "幫隊員登記"}</button>
          </div>
        )}
        {manage && helping && (
          <div className="rise">
            {v.players.map((p) => <AnswerRow key={p.id} what="match" id={m.id} playerId={p.id} name={p.name} status={answerOf(v.data.attendance, m.id, p.id)} />)}
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="more-h">
        <h2 id="more-h">這場的東西</h2>
        <div className="list">
          <Link className="rowb" href={`/t/${teamId}/lineup?match=${m.id}`}>
            <Icon name="lineup" /><span className="grow"><b>排這場的陣容</b>
              <span className="faint" style={{ fontSize: 14 }}>只排得到登記「出席」的人</span></span><Icon name="next" size={18} />
          </Link>
          <MatchVideoLink matchId={m.id} ended={locked} />
          <Link className="rowb" href={`/t/${teamId}/chat`}><Icon name="chat" /><span className="grow"><b>在聊天室討論</b></span><Icon name="next" size={18} /></Link>
        </div>
      </section>

      {manage && (
        <section className="sec" aria-labelledby="mng-h">
          <h2 id="mng-h">球隊管理員</h2>
          <div className="chips">
            <IconButton icon="edit" say="編輯比賽" onClick={() => setEditing(true)} />
            <ConfirmButton icon="trash" label="刪除這場比賽" title="刪除這場比賽？" confirm="刪除比賽" onConfirm={onDelete}
              detail={<>
                <p style={{ margin: "0 0 8px", color: "var(--text)" }}>vs {m.opponent} · {kickoffLabel(m.kickoff)}{done && ` · ${scoreLabel(m)}`}</p>
                <b style={{ color: "var(--text)" }}>會一起刪掉</b>
                <p style={{ margin: "0 0 8px" }}>{groups.in.length + groups.out.length} 位隊員的登記{v.data.videos.some((x) => x.match_id === m.id) && "、這場的影片分析結果（球員編號、寫好的名字）"}</p>
                <b style={{ color: "var(--text)" }}>會留著</b>
                <p style={{ margin: "0 0 8px" }}>排好的陣容，只是不再跟這場比賽綁在一起{v.data.videos.some((x) => x.match_id === m.id) && "；Google Drive 裡的影片"}</p>
                <span style={{ color: "var(--red)" }}>刪掉之後沒辦法復原。</span>
              </>} />
          </div>
        </section>
      )}
    </section>
  );
}
