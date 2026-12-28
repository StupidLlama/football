"use client";
// 一則聊天室貼文：作者、時間、類型標籤、附的陣容、置頂／編輯／刪除、回覆列表。
import { IconButton } from "./icon-button";
import Link from "next/link";
import { SaveButton, useSaved } from "@/components/save-button";
import { useState, type ReactNode } from "react";
import { useLeave, useLeaveGuard } from "./back-button";
import { deleteMessage, editMessage, setPinned, type LineupRow, type Message } from "@/lib/api";
import { canDeleteMessage, canEditMessage, kindLabel, relativeTime, type Thread } from "@/lib/chat";
import { FORMATIONS } from "@/lib/config";
import { findFormation } from "@/lib/lineup";
import { teamFormations } from "@/lib/more-formations";
import { message as statusMessage } from "@/lib/status";
import { useTeamView } from "@/lib/team";
import { ConfirmButton } from "./confirm-button";
import { Avatar, CaptainBadge, ErrorBox, RoleBadge, useToast } from "./ui";
import { Icon } from "./icons";
import { LineupMini } from "./lineup-mini";
import type { Badge } from "@/lib/roster";

/** 發言的人：名字和標籤（管理員、隊長、副隊長）。 */
export type Speaker = { name: string; coach: boolean; badge: Badge };

const SHAPES = teamFormations(FORMATIONS);

function Row({ m, teamId, myUserId, isCoach, speaker, lineups, now, onChanged, isReply, more }: {
  m: Message; teamId: string; myUserId: string; isCoach: boolean; speaker: (userId: string) => Speaker;
  lineups: LineupRow[]; now: Date; onChanged: () => void; isReply: boolean;
  /** 打開回覆的按鈕，跟編輯、刪除排在同一列 */
  more?: ReactNode;
}) {
  const say = useToast();
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(m.body);
  const [busy, setBusy] = useState(false);
  const [saved, flash] = useSaved();
  const [error, setError] = useState("");
  const cancelEdit = () => { setEditing(false); setBody(m.body); setError(""); };
  const { leave, dialog } = useLeave(editing && body !== m.body, cancelEdit);
  const guard = useLeaveGuard(editing && body !== m.body);

  const who = m.author_id ? speaker(m.author_id) : { name: "（已離開的成員）", coach: false, badge: null };
  const mine = m.author_id === myUserId;
  const v = useTeamView();
  const lineup = m.lineup_id ? lineups.find((l) => l.id === m.lineup_id) ?? null : null;
  const shape = lineup ? findFormation(SHAPES, lineup.size, lineup.formation) : undefined;
  const label = kindLabel(m.kind);

  const saveEdit = async () => {
    const text = body.trim();
    if (!text) return;
    setBusy(true); setError("");
    const r = await editMessage(m.id, text);
    if (r.status === "ok") await flash();
    setBusy(false);
    if (r.status === "ok") { setEditing(false); onChanged(); } else setError(statusMessage(r));
  };

  const onDelete = async () => {
    const r = await deleteMessage(m.id);
    if (r.status === "ok") { say("已刪除"); onChanged(); } else say(statusMessage(r));
  };
  const togglePin = async () => {
    const r = await setPinned(m.id, !m.pinned_at);
    if (r.status === "ok") onChanged(); else say(statusMessage(r));
  };

  if (m.deleted_at) {
    return <div className="cm-gone"><p className="faint" style={{ margin: 0, fontSize: 14, fontStyle: "italic" }}>這則訊息已刪除</p>{more}</div>;
  }

  return (
    <div className={mine ? "cm me" : "cm"}>
      {!mine && <Avatar size={isReply ? 32 : 40} />}
      <div className="cm-body">
      <div className="cm-top">
        <b>{mine ? "你" : who.name}</b>
        {who.coach && <RoleBadge coach />}<CaptainBadge badge={who.badge} />
        <span className="faint" style={{ fontSize: 13 }}>{relativeTime(m.created_at, now)}{m.edited_at ? "（已編輯）" : ""}</span>
        {label && <span className="tag">{label}</span>}
        {m.pinned_at && !isReply && <span className="pin-tag"><Icon name="pin" size={14} width={2} />置頂</span>}
      </div>

      {error && <ErrorBox text={error} />}
      {editing ? (
        <div className="stack" style={{ gap: 8 }}>
          {dialog}{guard}
          <textarea className="field" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={isReply ? 2 : 3} autoFocus />
          <div className="chips">
            <SaveButton size="sm" onClick={saveEdit} busy={busy} saved={saved} disabled={!body.trim()} />
            <button type="button" className="btn btn-line btn-sm" onClick={leave}>取消</button>
          </div>
        </div>
      ) : (
        <p className="cm-text">{m.body}</p>
      )}

      {lineup && !editing && (
        <Link className="cm-lineup" href={`/t/${teamId}/lineup?open=${lineup.id}`}>
          {shape && <LineupMini formation={shape} picks={lineup.picks} players={v.players} />}
          <span className="cm-lineup-t"><Icon name="lineup" size={16} /><span>{lineup.name || "（未命名）"} · {lineup.size} 人制 {lineup.formation}</span></span>
        </Link>
      )}

      {!editing && (
        <div className="cm-acts">
          {more}
          {canEditMessage(m, myUserId) && <IconButton icon="edit" say="編輯" size={18} onClick={() => setEditing(true)} />}
          {canDeleteMessage(m, myUserId, isCoach) && <ConfirmButton icon="trash" label="刪除" confirm="刪除" title={isReply ? "刪除這則回覆？" : "刪除這則訊息？"} onConfirm={onDelete}
            detail={<><span className="cm-text">「{m.body.length > 80 ? `${m.body.slice(0, 80)}…` : m.body}」</span><br />刪掉就救不回來{isReply ? "。" : "，回覆會留著。"}</>} />}
          {isCoach && !isReply && <IconButton icon="pin" say={m.pinned_at ? "取消置頂" : "置頂"} size={18} className={m.pinned_at ? "on" : ""} onClick={togglePin} />}
        </div>
      )}
      </div>
    </div>
  );
}

export function ChatMessage({ thread, teamId, myUserId, isCoach, speaker, lineups, now, onChanged, open, onToggleOpen, reply }: {
  thread: Thread; teamId: string; myUserId: string; isCoach: boolean; speaker: (userId: string) => Speaker;
  lineups: LineupRow[]; now: Date; onChanged: () => void; open: boolean; onToggleOpen: () => void;
  reply: ReactNode;
}) {
  const { post, replies } = thread;
  return (
    <article className="cm-thread" data-post={post.id}>
      <Row m={post} teamId={teamId} myUserId={myUserId} isCoach={isCoach} speaker={speaker} lineups={lineups} now={now} onChanged={onChanged} isReply={false} more={<IconButton icon="reply" say={open ? "收起回覆" : replies.length > 0 ? `${replies.length} 則回覆` : "回覆"} size={18} className="cm-more" aria-expanded={open} onClick={onToggleOpen}>
        {replies.length > 0 && <span className="num">{replies.length}</span>}
      </IconButton>} />
      {open && (
        <div className="cm-replies">
          {replies.map((r) => (
            <Row key={r.id} m={r} teamId={teamId} myUserId={myUserId} isCoach={isCoach} speaker={speaker} lineups={lineups} now={now} onChanged={onChanged} isReply />
          ))}
          {reply}
        </div>
      )}
    </article>
  );
}
