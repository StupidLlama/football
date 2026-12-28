"use client";
// 月曆上點一天之後的詳細內容：那天的練習（完整資訊、自己的出席、全隊登記狀況、管理員可以編輯／刪除／代登記），
// 以及那天的本隊比賽（只連過去，不能在這裡改）。
import { IconButton } from "./icon-button";
import Link from "next/link";
import { useState } from "react";
import { practiceEvent } from "@/lib/ics";
import { AddToCalendar } from "./add-to-calendar";
import { deletePractice, type AttendanceAnswer, type Match, type Practice } from "@/lib/api";
import { dayLabel } from "@/lib/calendar";
import { kickoffLabel } from "@/lib/matches";
import {
  answerOfPractice, groupPracticePlayers, hhmm, isPracticeLocked, practiceCounts, restOfSeriesCount, timeRange, titleOf, practiceDay,
} from "@/lib/practices";
import { useTeamView } from "@/lib/team";
import { AnswerRow, AttendanceButtons, useAnswer } from "./attendance-buttons";
import { ConfirmButton } from "./confirm-button";
import { Icon } from "./icons";
import { AttendBar, useToast } from "./ui";

const BUCKET_LABEL = { in: "出席", out: "請假", pending: "還沒回覆" } as const;

function PracticeCard({ p, canManage, now, onEdit }: { p: Practice; canManage: boolean; now: Date; onEdit: (p: Practice) => void }) {
  const v = useTeamView();
  const say = useToast();
  const save = useAnswer("practice");
  const myId = v.myPlayer?.id ?? null;
  const rows = v.data.practiceAttendance;
  const locked = isPracticeLocked(p, now);
  const counts = practiceCounts(rows, p.id, v.players.length);
  const groups = groupPracticePlayers(v.players, rows, p.id);
  const rest = restOfSeriesCount(v.data.practices, p);

  const onAnswer = async (next: AttendanceAnswer | null) => { if (myId) await save(p.id, myId, next); };

  const remove = async (restOfSeries: boolean) => {
    const r = await deletePractice(p.id, restOfSeries);
    if (r.status === "ok") { say(`已刪除 ${r.deleted ?? 1} 次練習`); await v.reload(); }
    else say(r.detail ?? "刪除失敗");
  };

  return (
    <article className="stack day-card">
      <header style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <h3 style={{ margin: 0, fontSize: 20 }}>{titleOf(p)}</h3>
        <span className="num" style={{ fontSize: 18 }}>{timeRange(p)}</span>
      </header>
      <p className="muted" style={{ margin: 0 }}>{[p.meet_at && `集合 ${hhmm(p.meet_at)}`, p.location, p.series_id && "固定練習", locked && "已經開始"].filter(Boolean).join(" · ") || "還沒有寫地點"}</p>
      {p.content && <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.content}</p>}
      {p.note && <p className="muted" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.note}</p>}
      {!locked && <div><AddToCalendar events={[practiceEvent(p, v.data.team.name)]} calName={v.data.team.name}
        fileName={`${v.data.team.name}-${practiceDay(p)}-${titleOf(p)}`} /></div>}
      {myId && (
        <div className="stack" style={{ gap: 6 }}>
          <b>{locked ? "你的登記" : "你會來嗎？"}</b>
          <AttendanceButtons answer={answerOfPractice(rows, p.id, myId)} locked={locked} onAnswer={onAnswer} what="練習" />
        </div>
      )}

      <AttendBar c={counts} />
      <details>
        <summary className="fold">全隊登記狀況</summary>
        <div className="stack" style={{ gap: 8, marginTop: 8 }}>
          {(["in", "out", "pending"] as const).map((b) => (
            <details key={b} open={b !== "pending" || groups.pending.length <= 8}>
              <summary style={{ cursor: "pointer" }}>{BUCKET_LABEL[b]}（{groups[b].length}）</summary>
              {groups[b].length === 0 && <p className="faint" style={{ margin: "4px 0" }}>沒有人。</p>}
              <div className="stack" style={{ gap: 0 }}>
                {groups[b].map((pl) => canManage ? (
                  <AnswerRow key={pl.id} what="practice" id={p.id} playerId={pl.id} name={pl.name}
                    status={answerOfPractice(rows, p.id, pl.id)} />
                ) : (
                  <div key={pl.id} className="row">
                    <span style={{ flex: 1, minWidth: 0 }}>
                      {pl.name}{pl.id === myId && <span className="faint" style={{ marginLeft: 8, fontSize: 13 }}>（你）</span>}
                      {(() => { const n = rows.find((a) => a.practice_id === p.id && a.player_id === pl.id)?.note; return n ? <span className="faint" style={{ marginLeft: 8, fontSize: 13 }}>{n}</span> : null; })()}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      </details>

      {canManage && (
        <div className="chips" style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
          <IconButton icon="edit" say="編輯這次" onClick={() => onEdit(p)} />
          <ConfirmButton icon="trash" label="刪除這次" title="刪除這次練習？" confirm="刪除" detail={`${dayLabel(practiceDay(p))} ${timeRange(p)} ${titleOf(p)}。大家的登記（${counts.in + counts.out} 位）會一起刪掉，沒辦法復原。${p.series_id ? "其他次的固定練習不受影響。" : ""}`} onConfirm={() => remove(false)} />
          {p.series_id && rest > 1 && (
            <ConfirmButton label={`刪除這次和之後 ${rest - 1} 次`} title={`刪除 ${rest} 次練習？`} confirm={`刪除 ${rest} 次`} detail={`從 ${dayLabel(practiceDay(p))} 開始，這一批固定練習後面的全部刪掉，大家的登記也會一起刪，沒辦法復原。更早的不受影響。`} onConfirm={() => remove(true)} />
          )}
        </div>
      )}
    </article>
  );
}

export function PracticeDayPanel({ teamId, day, practices, matches, canManage, now, onEdit, onAdd }: {
  teamId: string; day: string; practices: Practice[]; matches: Match[]; canManage: boolean; now: Date;
  onEdit: (p: Practice) => void; onAdd: (day: string) => void;
}) {
  const empty = practices.length === 0 && matches.length === 0;
  return (
    <aside className="stack" style={{ gap: 12 }} aria-label={`${dayLabel(day)}的內容`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 20 }}>{dayLabel(day)}</h2>
        {canManage && <button type="button" className="btn btn-line btn-sm" onClick={() => onAdd(day)}><Icon name="plus" size={16} />這天新增練習</button>}
      </div>
      {empty && <p className="faint" style={{ margin: 0 }}>這天沒有練習或比賽。</p>}
      {practices.map((p) => <PracticeCard key={p.id} p={p} canManage={canManage} now={now} onEdit={onEdit} />)}
      {matches.map((m) => (
        <Link key={m.id} href={`/t/${teamId}/matches/${m.id}`} className="rowb">
          <span className="dot" /><span className="grow"><b>比賽 vs {m.opponent}</b>
            <span className="faint" style={{ fontSize: 14 }}>{kickoffLabel(m.kickoff)}{m.location ? ` · ${m.location}` : ""}</span></span><Icon name="next" size={18} />
        </Link>
      ))}
    </aside>
  );
}
