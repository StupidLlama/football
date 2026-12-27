"use client";
// 發文／回覆的輸入框。主貼文：球員只能發「一般」，球隊管理員可以選類型、附正式陣容；回覆一律「一般」、沒有附件。
import { useState, type KeyboardEvent } from "react";
import { useLeave, useLeaveGuard } from "./back-button";
import { postMessage, type LineupRow, type MessageKind } from "@/lib/api";
import { message } from "@/lib/status";
import { useTeam } from "@/lib/team";
import { ErrorBox } from "./ui";
import { Select } from "./select";
import { Glide } from "./glide";

const KINDS: [MessageKind, string][] = [["general", "一般"], ["note", "筆記"], ["tactic", "戰術"]];
const MAX = 2000;

export function ChatComposer({ teamId, isCoach, lineups, parentId, onPosted, onCancel, autoFocus }: {
  teamId: string; isCoach: boolean; lineups: LineupRow[]; parentId?: string;
  onPosted: (id: string) => void; onCancel?: () => void; autoFocus?: boolean;
}) {
  const [body, setBody] = useState("");
  const [kind, setKind] = useState<MessageKind>("general");
  const [lineupId, setLineupId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isReply = !!parentId;
  const archived = !!useTeam().view?.archived;   // 舊賽季：只能看
  const { leave, dialog } = useLeave(body.trim() !== "", onCancel ?? (() => {}));
  const guard = useLeaveGuard(body.trim() !== "" && !busy);

  const submit = async () => {
    const text = body.trim();
    if (!text) return;
    if (text.length > MAX) { setError(`最多 ${MAX} 個字`); return; }
    setBusy(true); setError("");
    const r = await postMessage(teamId, text, isReply ? "general" : kind, parentId ?? null, isReply ? null : (lineupId || null));
    setBusy(false);
    if (r.status === "ok" && r.id) {
      setBody(""); setKind("general"); setLineupId("");
      onPosted(r.id);
    } else {
      setError(message(r));
    }
  };

  // 電腦：Enter 送出、Shift＋Enter 換行。手機沒有滑鼠，Enter 還是換行；選字中的 Enter 不算
  const keys = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229 || !window.matchMedia("(hover: hover)").matches) return;
    e.preventDefault();
    if (!busy) void submit();
  };

  if (archived) return isReply ? null : <p className="panel faint pad" style={{ margin: 0 }}>這是舊賽季，只能看、不能發文。</p>;

  return (
    <div className="stack" style={{ gap: 10 }}>
      {dialog}{guard}
      {error && <ErrorBox text={error} />}
      {!isReply && isCoach && (
        <div className="seg" role="radiogroup" aria-label="訊息類型">
          <Glide />
          {KINDS.map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{l}</button>
          ))}
        </div>
      )}
      <textarea className="field" value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX} onKeyDown={keys}
        placeholder={isReply ? "回覆…" : "想跟隊友說什麼？"} autoFocus={autoFocus} rows={isReply ? 2 : 3} />
      {!isReply && isCoach && lineups.length > 0 && (
        <label className="label" style={{ fontSize: 13 }}>附上正式陣容（選填）
          <Select className="field" value={lineupId} onChange={(e) => setLineupId(e.target.value)}>
            <option value="">不附陣容</option>
            {lineups.map((l) => <option key={l.id} value={l.id}>{l.name || "（未命名）"} · {l.size} 人制 {l.formation}</option>)}
          </Select>
        </label>
      )}
      <div className="chips">
        <button type="button" className={isReply ? "btn btn-main btn-sm" : "btn btn-main"} disabled={busy || !body.trim()} onClick={submit}>
          {busy ? "送出中…" : isReply ? "回覆" : "發文"}
        </button>
        {onCancel && <button type="button" className="btn btn-line btn-sm" onClick={leave}>取消</button>}
      </div>
    </div>
  );
}
