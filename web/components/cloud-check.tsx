"use client";
// v3.3 測試連線（只有網站管理員看得到）：瀏覽器、Google Drive、雲端、網站資料庫之間真的送得出去、收得回來嗎？
// 用一個幾十個字的小檔走完整條路，測完就刪。不分析影片、不開顯示卡，也不會動到這場比賽現在的結果。
import { useState } from "react";
import { checkCloud, pingCloud } from "@/lib/api";
import { DriveError, askDrive, dropNote, putNote, readNote } from "@/lib/drive-client";
import { message } from "@/lib/status";

type Row = { name: string; ok: boolean | null; why?: string };   // null = 還在測
const NAMES = ["網站 → 雲端（鑰匙對不對）", "這台電腦 → 你的 Google Drive", "雲端讀得到你的 Drive", "雲端的結果回到你的 Drive，網站讀得到", "雲端 → 網站的資料庫"];

export function CloudCheckBox({ matchId }: { matchId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const list: Row[] = [];
    const next = () => { list.push({ name: NAMES[list.length], ok: null }); setRows([...list]); };
    const mark = (ok: boolean, why = "") => { list[list.length - 1] = { ...list[list.length - 1], ok, why }; setRows([...list]); return ok; };
    setBusy(true);
    let token = "";
    const notes: string[] = [];
    next();
    try {
      const alive = pingCloud(matchId);
      const grant = askDrive(new AbortController().signal);      // 一定要在按下按鈕後馬上開視窗
      grant.catch(() => undefined);
      const a = await alive;
      if (!mark(a.status === "ok", a.status === "ok" ? "" : message(a))) return;
      next();
      token = (await grant).token;
      const word = `potato ${crypto.randomUUID()}`;
      notes.push(await putNote(token, word));
      mark(true);
      next();
      const r = await checkCloud(matchId, notes[0], token);
      if (r.status !== "ok") { mark(false, message(r)); return; }
      const { drive, reply, site } = r as { drive?: string; reply?: string; site?: boolean };
      if (reply) notes.push(reply);
      if (mark(!drive, drive)) { next(); mark(Boolean(reply) && (await readNote(token, reply!)) === word, "讀回來的內容不一樣"); }
      list.push({ name: NAMES[4], ok: site === true, why: "雲端連不到網站的資料庫" });
      setRows([...list]);
    } catch (e) {
      mark(false, e instanceof DriveError ? e.message : "沒有成功，請再試一次。");
    } finally {
      for (const id of notes) await dropNote(token, id);
      setBusy(false);
    }
  };

  const done = !busy && rows.length > 0, good = done && rows.length === NAMES.length && rows.every((r) => r.ok);
  return (
    <div className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
      <div className="chips" style={{ alignItems: "center" }}>
        <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => void run()}>{busy ? "測試中…" : "測試連線"}</button>
        <span className="faint" style={{ fontSize: 13 }}>只測送得出去、收得回來。不分析影片，幾乎不用額度。</span>
      </div>
      {rows.length > 0 && (
        <ul className="check-list" aria-live="polite">
          {rows.map((r) => (
            <li key={r.name} className={r.ok === null ? "" : r.ok ? "yes" : "no"}>
              <span aria-hidden>{r.ok === null ? "…" : r.ok ? "✓" : "✗"}</span>
              <span>{r.name}{r.ok === false && r.why && <><br /><span style={{ color: "var(--orange)" }}>{r.why}</span></>}</span>
            </li>
          ))}
        </ul>
      )}
      {done && <p role="status" style={{ margin: 0, fontWeight: 600 }}>{good ? "全部都通，可以開始分析了。" : "還沒全通，先處理上面打 ✗ 的那一項。"}</p>}
    </div>
  );
}
