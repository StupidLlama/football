"use client";
// v3.3 影片分析：先選比賽 → 沒有影片就上傳、影片已經在 Drive 就直接開始、分析好了就看結果（Evan 2026-12-26 的點子）。
// 只給電腦、平板用：手機畫面太小，看不清楚影片和球場圖，只顯示進度。網址 ?match= 是選到的比賽（從比賽頁也連得過來）。
import { IconButton } from "@/components/icon-button";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { cloudReady } from "@/lib/api";
import { analyseState, isSmallScreen, rowsToAnalyse } from "@/lib/analyse";
import { readStored } from "@/lib/drive";
import { driveReady } from "@/lib/drive-client";
import { isLocked, kickoffLabel } from "@/lib/matches";
import { useTeamView } from "@/lib/team";
import { latestVideo } from "@/lib/video";
import { MatchForm } from "@/components/match-form";
import { MatchVideo } from "@/components/match-video";
import { Loading } from "@/components/skeleton";
import { useNow, useToast } from "@/components/ui";
import { Icon } from "@/components/icons";

export default function AnalysePage() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const say = useToast();
  const now = useNow();
  const [small, setSmall] = useState<boolean | null>(null);      // null = 還不知道螢幕多大
  const [picked, setPicked] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);                       // 剛剛親手選的才自動開始；重新整理不會又開始一次
  const [adding, setAdding] = useState(false);
  const [cloud, setCloud] = useState(false);
  const [stored, setStored] = useState<Set<string>>(new Set());  // 影片已經在 Drive 的比賽
  const { matches, videos } = v.data;

  useEffect(() => {
    const read = () => setPicked(new URLSearchParams(window.location.search).get("match"));
    const size = () => setSmall(isSmallScreen(window.screen.width, window.screen.height));
    read(); size();
    window.addEventListener("popstate", read);
    window.addEventListener("resize", size);
    return () => { window.removeEventListener("popstate", read); window.removeEventListener("resize", size); };
  }, []);
  useEffect(() => { if (driveReady()) void cloudReady().then(setCloud); }, []);
  useEffect(() => {
    try { setStored(new Set(matches.filter((m) => readStored(localStorage.getItem(`fap.drive.${m.id}`))).map((m) => m.id))); } catch { /* 無痕模式 */ }
  }, [matches, picked]);

  const manage = v.isCoach && !v.archived;
  const go = (id: string | null) => {
    window.history.pushState(null, "", id ? `?match=${id}` : window.location.pathname);
    setAuto(id !== null); setAdding(false); setPicked(id);
    window.scrollTo({ top: 0 });
  };
  const match = matches.find((m) => m.id === picked) ?? null;
  const rows = rowsToAnalyse(matches, videos, now, manage);

  if (small === null) return <Loading />;
  if (small) return (
    <section className="stack" style={{ gap: 16 }}>
      <h1 className="hide-sm" style={{ margin: 0, fontSize: 24 }}>影片分析</h1>
      <p style={{ margin: 0, fontWeight: 600 }}>請用電腦或平板打開這一頁</p>
      <p className="muted" style={{ margin: 0 }}>影片和球場圖要一起看，手機的畫面太小看不清楚。這裡可以看進度：</p>
      {rows.length === 0 && <p className="faint" style={{ margin: 0 }}>還沒有比賽分析過影片。</p>}
      <div>
        {rows.filter((m) => latestVideo(videos, m.id)).map((m) => (
          <div key={m.id} className="row"><span style={{ flex: 1, minWidth: 0 }}><b>vs {m.opponent}</b> <span className="faint num" style={{ fontSize: 13 }}>{kickoffLabel(m.kickoff)}</span></span>
            <span className="muted" style={{ fontSize: 14 }}>{analyseState(latestVideo(videos, m.id), false, false).text}</span></div>
        ))}
      </div>
    </section>
  );

  if (match) return (
    <section className="stack" style={{ gap: 14 }}>
      <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px" }}>
        <IconButton icon="back" say="換一場比賽" className="ib-back" onClick={() => go(null)} />
        <h1 style={{ margin: 0, fontSize: 24 }}>vs {match.opponent}</h1>
        <span className="muted num">{kickoffLabel(match.kickoff)}</span>
      </header>
      {isLocked(match, now)
        ? <MatchVideo key={match.id} matchId={match.id} ended auto={auto} />
        : <p className="muted" style={{ margin: 0 }}>這場比賽還沒開始，踢完再來分析。</p>}
      {isLocked(match, now) && !manage && !latestVideo(videos, match.id) && <p className="muted" style={{ margin: 0 }}>這場比賽還沒有影片，等球隊管理員上傳。</p>}
    </section>
  );

  return (
    <section className="stack" style={{ gap: 16 }}>
      <header className="stack" style={{ gap: 4 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>影片分析</h1>
        <p className="muted" style={{ margin: 0 }}>{manage ? "要分析哪一場比賽？" : "看哪一場比賽的分析？"}</p>
      </header>
      {adding ? (
        <MatchForm teamId={teamId} match={null} onCancel={() => setAdding(false)}
          onSaved={(id) => { say("已建立比賽"); void v.reload().then(() => go(id)); }} />
      ) : (
        <>
          {rows.length === 0 && <p className="faint" style={{ margin: 0 }}>{manage ? "還沒有踢完的比賽。" : "還沒有比賽分析過影片。"}</p>}
          <div className="pick-list">
            {rows.map((m) => {
              const s = analyseState(latestVideo(videos, m.id), cloud && stored.has(m.id), manage);
              return (
                <button key={m.id} type="button" className="pick-row" onClick={() => go(m.id)}>
                  <span className="num muted">{kickoffLabel(m.kickoff)}</span>
                  <b>vs {m.opponent}</b>
                  <span className={`pick-state ${s.tone}`}>{s.text}</span>
                  <span className="faint"><Icon name="next" size={14} /></span>
                </button>
              );
            })}
          </div>
          {manage && <p style={{ margin: 0 }}><button type="button" className="btn btn-line btn-sm" onClick={() => setAdding(true)}>比賽不在這裡？新增一場</button></p>}
          <p className="faint" style={{ margin: 0, fontSize: 13 }}><Link href="/video-guide">怎麼拍比賽影片，分析才會準</Link></p>
        </>
      )}
    </section>
  );
}
