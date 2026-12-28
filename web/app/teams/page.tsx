"use client";
// 好幾支球隊：選要看哪一隊，名字下面是給你的提醒。版面跟登入頁一樣（components/split.tsx）。
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTeamNotes, type TeamNote } from "@/lib/api";
import { displayName, useAuth } from "@/lib/auth";
import { todayISO } from "@/lib/nav";
import { groupSeasons } from "@/lib/seasons";
import { RequireLogin } from "@/components/guard";
import { Icon } from "@/components/icons";
import { Loading } from "@/components/skeleton";
import { Split } from "@/components/split";
import { Footer, Logo, RoleBadge } from "@/components/ui";

const NOTE_STYLE: Record<TeamNote["kind"], { icon: string; color: string; kind: string }> = {
  form: { icon: "✎", color: "var(--main)", kind: "能力表" },
  claim: { icon: "?", color: "var(--main)", kind: "認領" },
  pending: { icon: "…", color: "var(--faint)", kind: "認領" },
  claims: { icon: "!", color: "var(--acc)", kind: "管理" },
  match: { icon: "◷", color: "var(--acc)", kind: "比賽" },
};

function Picker() {
  const auth = useAuth();
  const router = useRouter();
  const teams = auth.teams ?? [];
  const groups = groupSeasons(teams);   // 同一支隊伍的各賽季收成一張卡
  const [notes, setNotes] = useState<Record<string, TeamNote[]> | null>(null);

  useEffect(() => {
    if (teams.length === 0) { router.replace("/join"); return; }
    getTeamNotes(teams, todayISO()).then(setNotes).catch(() => setNotes({}));
  }, [teams, router]);

  // 只有球隊清單會捲：上面或下面還有的時候，那一邊淡出
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState("");
  const look = useCallback(() => {
    const e = list.current;
    if (e) setMore([e.scrollTop > 2 && "up", e.scrollTop + e.clientHeight < e.scrollHeight - 2 && "down"].filter(Boolean).join(" "));
  }, []);
  useEffect(() => { look(); window.addEventListener("resize", look); return () => window.removeEventListener("resize", look); }, [look, notes, groups.length]);

  const news = notes !== null && groups.some((g) => notes[g.current.team.id]?.length);
  return (
    <>
      <header className="split-top"><Logo size={28} text />
        <div style={{ display: "flex", gap: 8 }}>
          <Link className="btn btn-line ico-tip" href="/settings" aria-label="設定" data-say="設定"><Icon name="settings" size={21} /></Link>
          <button type="button" className="btn btn-danger ico-tip" onClick={auth.signOut} aria-label="登出" data-say="登出"><Icon name="logout" size={21} /></button>
        </div>
      </header>
      <div className="split-form tms">
        <h1>嗨 {displayName(auth)}</h1>
        <p className="muted split-intro">今天看哪一隊？{news && "點提醒可以直接處理。"}</p>
        <div ref={list} className="tm-list" data-more={more} onScroll={look}>
          {groups.map(({ current, past }) => {
            const { team, membership } = current;
            const tips = notes?.[team.id] ?? [];
            return (
              <article key={team.id} className="tm">
                <Link className="tm-go" href={`/t/${team.id}`}>
                  <span className="tm-who">
                    <b>{team.name}</b>
                    <span className="tm-sub">
                      {team.season && <span>{team.season}</span>}
                      <RoleBadge coach={membership.role === "coach"} />
                      {team.archived_at && <span className="tag" style={{ border: "1px dashed var(--line-2)", color: "var(--faint)" }}>舊賽季</span>}
                    </span>
                  </span>
                  <span className="tm-in">進入<Icon name="next" size={18} /></span>
                </Link>
                {tips.map((n) => {
                  const s = NOTE_STYLE[n.kind];
                  return (
                    <Link key={n.kind + n.text} className="note" href={n.href}>
                      <span aria-hidden="true" style={{ width: 24, height: 24, borderRadius: 99, display: "inline-flex", alignItems: "center",
                        justifyContent: "center", border: `1px solid ${s.color}`, color: s.color, fontSize: 13, flex: "none" }}>{s.icon}</span>
                      <span style={{ flex: 1 }}>{n.text}</span>
                      <span className="faint" style={{ fontSize: 13 }}>{s.kind}</span>
                    </Link>
                  );
                })}
                <p className="tm-foot">
                  {notes === null ? "讀取提醒中…" : tips.length === 0 && "沒有新消息"}
                  {past.length > 0 && <span>舊賽季（只能看）：{past.map((p, i) => (
                    <span key={p.team.id}>{i > 0 && "、"}<Link href={`/t/${p.team.id}`}>{p.team.season ?? p.team.name}</Link></span>
                  ))}</span>}
                </p>
              </article>
            );
          })}
        </div>
        <p className="faint" style={{ margin: "20px 0 0", fontSize: 14, textAlign: "center" }}>要加入另一隊？<Link href="/join">輸入 Team ID</Link></p>
      </div>
    </>
  );
}

// 卡片在 RequireLogin 外面：讀取的時候卡片和球場就在畫面上，不會整張換掉
export default function TeamsPage() {
  return <Split foot={<Footer />}><RequireLogin loading={<div className="split-form"><Loading /></div>}><Picker /></RequireLogin></Split>;
}
