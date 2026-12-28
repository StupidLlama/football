"use client";
// 組隊：分享連結（編輯頁的設定面板）和分享頁本體（/l/[token]，不用登入）。
import { IconButton } from "./icon-button";
import { useEffect, useState, type ReactNode } from "react";
import { getSharedLineup, setLineupShare, type LineupRow, type SharedLineup } from "@/lib/api";
import { findFormation, formationsOf, type Formation } from "@/lib/lineup";
import { teamFormations } from "@/lib/more-formations";
import { kickoffLabel } from "@/lib/matches";
import { LINEUP_RULES } from "@/lib/config";
import { message } from "@/lib/status";
import { downloadPitchPng, emptyKey, Pitch, pitchSvgMarkup, type Man, type Printed } from "@/components/lineup-pitch";
import { Pop } from "@/components/pop";
import { ConfirmButton } from "@/components/confirm-button";
import { Loading } from "@/components/skeleton";
import { ErrorBox, useToast } from "@/components/ui";
import { LogoLink } from "./split";

const FORMS = teamFormations(LINEUP_RULES.formations);

function shareUrl(token: string): string {
  if (typeof window === "undefined") return `/l/${token}`;
  return `${window.location.origin}/l/${token}`;
}

/** 編輯頁的「分享」面板：開關、顯示名字、複製連結、重新產生、下載圖片。 */
export function LineupShare({ row, printed, formation, from, onClose, onChanged }: {
  row: LineupRow; printed: Record<string, Printed | null>; formation: Formation; from: HTMLElement; onClose: () => void; onChanged: () => void;
}) {
  const say = useToast();
  const [token, setToken] = useState<string | null>(row.share_token);
  const [showNames, setShowNames] = useState(row.share_names);
  const [busy, setBusy] = useState(false);

  const act = async (shared: boolean, names = showNames, renew = false) => {
    setBusy(true);
    try {
      const r = await setLineupShare(row.id, shared, names, renew);
      if (r.status === "ok") {
        setToken(r.token ?? null);
        if (shared) setShowNames(names);
        onChanged();
      } else {
        say(message(r));
      }
    } catch (e) {
      say(e instanceof Error ? e.message : "操作失敗");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!token) return;
    try { await navigator.clipboard.writeText(shareUrl(token)); say("已複製連結"); }
    catch { say("複製失敗，請手動選取連結"); }
  };

  // 分享連結選了「不顯示名字」時，圖片也只有背號
  const shown = !token || showNames ? printed : Object.fromEntries(Object.entries(printed).map(([c, m]) => [c, m && { ...m, name: "" }]));
  const download = () => downloadPitchPng(pitchSvgMarkup(formation, shown, row.name || formation.name), `${row.name || "陣容"}.png`);

  return (
    <Pop from={from} onClose={onClose} labelledBy="share-title" width={460}>{(close) => (
    <div className="stack" style={{ gap: 14 }}>
      <h2 id="share-title" style={{ margin: 0, fontSize: 20 }}>分享陣容</h2>
      <p className="faint" style={{ margin: 0, fontSize: 14 }}>
        拿到連結的人都能看，不用登入；只會看到背號和位置，不會看到能力分數，也看不到是誰排的。
      </p>
      <div className="row" style={{ borderTop: 0, paddingTop: 0 }}>
        <button type="button" role="switch" className="switch" aria-checked={!!token} aria-busy={busy} disabled={busy}
          aria-label="開啟分享連結" onClick={() => act(!token)} />
        <span>{token ? "分享連結已開啟" : "分享連結已關閉"}</span>
      </div>
      {token && (
        <>
          <div className="row" style={{ borderTop: 0, paddingTop: 0 }}>
            <button type="button" role="switch" className="switch" aria-checked={showNames} aria-busy={busy} disabled={busy}
              aria-label="分享頁和圖片顯示名字" onClick={() => act(true, !showNames)} />
            <span>顯示名字（沒開只顯示背號）</span>
          </div>
          <div className="field" style={{ display: "flex", alignItems: "center", gap: 8, paddingRight: 2 }}>
            <span className="num" style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: 14 }}>{shareUrl(token)}</span>
            <IconButton icon="copy" say="複製連結" onClick={copy} />
          </div>
          <div className="chips">
            <ConfirmButton safe label="換一個新連結" title="換一個新連結？" confirm="換新連結" className="btn btn-line btn-sm" disabled={busy}
              onConfirm={() => act(true, showNames, true)} detail="舊的連結會馬上失效，已經傳出去的要重新傳。" />
          </div>
        </>
      )}
      <button type="button" className="btn btn-main btn-wide" onClick={download}>下載陣容圖片（PNG）</button>
      <button type="button" className="btn btn-line btn-wide" onClick={() => close()}>關閉</button>
    </div>
    )}</Pop>
  );
}

/** /l/[token]：分享頁本體，給沒登入的人看。 */
export function SharedLineupView({ token }: { token: string }) {
  const [data, setData] = useState<SharedLineup | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    getSharedLineup(token).then((r) => { if (alive) setData(r); }).catch(() => { if (alive) setErr("連不到伺服器，請稍後再試"); });
    return () => { alive = false; };
  }, [token]);

  if (err) return <Centered><ErrorBox text={err} /></Centered>;
  if (!data) return <Centered><Loading /></Centered>;
  if (data.status !== "ok" || !data.size || !data.formation) {
    return <Centered><p className="status warn">這個連結找不到，可能已經被關閉或重新產生過了。</p></Centered>;
  }

  const formation = findFormation(FORMS, data.size, data.formation) ?? formationsOf(FORMS, data.size)[0];
  const printed: Record<string, Printed | null> = Object.fromEntries(Object.entries(data.slots ?? {})
    .map(([code, m]) => [code, m ? { number: m.number, name: m.name ?? "" } : null]));
  const men: Man[] = formation.slots.map((s) => {
    const m = printed[s.code];
    return m ? { key: s.code, slot: s.code, ...m } : { key: emptyKey(s.code), slot: s.code, number: null, name: "" };
  });
  const title = data.name || formation.name;

  return (
    <Centered>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}><LogoLink size={32} /></div>
      <h1 style={{ fontSize: 24, margin: "0 0 4px" }}>{title}</h1>
      <p className="faint" style={{ margin: "0 0 16px" }}>
        {data.team_name}{data.season ? `（${data.season}）` : ""} · {formation.name}
        {data.match && <> · vs {data.match.opponent} · {kickoffLabel(data.match.kickoff)}</>}
      </p>
      <Pitch formation={formation} men={men} bench={false} />
      <button type="button" className="btn btn-main btn-wide" style={{ marginTop: 16 }}
        onClick={() => downloadPitchPng(pitchSvgMarkup(formation, printed, title), `${title}.png`)}>
        下載陣容圖片（PNG）
      </button>
      <p className="faint" style={{ marginTop: 16, fontSize: 13 }}>這個連結只能看，不能編輯。</p>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div style={{ maxWidth: 640, margin: "0 auto", padding: "32px 16px" }}>{children}</div>;
}
