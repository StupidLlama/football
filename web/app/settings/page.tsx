"use client";
// 設定：個人資料、我的球隊（離隊）、我的生涯（哪幾隊放進生涯）、文字大小、隱私與帳號（同意紀錄、下載資料、刪除帳號）、網站管理員（建立隊伍；回饋管理在 /feedback）。
import Link from "next/link";
import { SaveButton, useSaved } from "@/components/save-button";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { actions, setDisplayName } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { safeNext } from "@/lib/nav";
import { TEXT_SIZES, setTextSize, textSize } from "@/lib/prefs";
import { message } from "@/lib/status";
import { DATA_REGION, POLICY_VERSION } from "@/lib/policies";
import { RequireLogin } from "@/components/guard";
import { useLeaveGuard } from "@/components/back-button";
import { ConfirmButton } from "@/components/confirm-button";
import { Icon } from "@/components/icons";
import { Pop } from "@/components/pop";
import { InstallGuideLink } from "@/components/install-guide";
import { dateLabel, ErrorBox, Footer, RoleBadge, Soon, useToast } from "@/components/ui";
import { Glide } from "@/components/glide";

function Settings() {
  const auth = useAuth();
  const say = useToast();
  const router = useRouter();
  const [back, setBack] = useState("/teams");
  const [name, setName] = useState(auth.profile?.display_name ?? "");
  const [size, setSize] = useState("std");
  const [error, setError] = useState("");
  const guard = useLeaveGuard(name.trim() !== (auth.profile?.display_name ?? "").trim());

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("team");
    setBack(safeNext(t ? `/t/${encodeURIComponent(t)}` : null) ?? "/teams");
    setSize(textSize());
  }, []);
  useEffect(() => { setName(auth.profile?.display_name ?? ""); }, [auth.profile?.display_name]);

  const [saved, flash] = useSaved();
  const [saving, setSaving] = useState(false);
  async function saveName(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) { setError("顯示名稱不能空白"); return; }
    setSaving(true);
    try { await setDisplayName(auth.userId!, n); await auth.reload(); void flash(); say("已儲存"); setError(""); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    setSaving(false);
  }

  async function leave(teamId: string, teamName: string) {
    const r = await actions.leave(teamId);
    if (r.status === "ok") { await auth.reload(); say(`已離開${teamName}`); setBack("/teams"); }
    else setError(message(r));
  }

  return (
    <div className="page-stack" style={{ maxWidth: 720, margin: "0 auto", padding: "16px 20px 48px" }}>
      <Link className="btn btn-line btn-sm" href={back} style={{ alignSelf: "flex-start" }}><Icon name="back" size={16} />返回</Link>
      <h1 style={{ margin: 0, fontSize: 24 }}>設定</h1>
      {error && <ErrorBox text={error} />}

      <section aria-labelledby="s-profile" className="sec">
        <h2 id="s-profile">個人資料</h2>
        {guard}
        <form onSubmit={saveName}>
          <label className="label">顯示名稱（隊友在成員名單看到的名字；連到名單後會改顯示名單上的名字）
            <span style={{ display: "flex", gap: 8 }}>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} style={{ flex: 1, minWidth: 0 }} />
              <SaveButton busy={saving} saved={saved} />
            </span>
          </label>
        </form>
        <div className="row" style={{ marginTop: 16 }}><span className="faint" style={{ width: 96, flex: "none" }}>Email</span><span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{auth.email}</span></div>
        <div className="row"><span className="faint" style={{ width: 96, flex: "none" }}>登入方式</span><span style={{ flex: 1 }}>{auth.provider === "google" ? "Google" : auth.provider === "email" ? "Email 和密碼" : auth.provider}</span></div>
        {auth.profile?.is_admin && <div className="row"><span className="faint" style={{ width: 96, flex: "none" }}>身分</span><span className="accent" style={{ flex: 1 }}>網站管理員</span></div>}
      </section>

      <section aria-labelledby="s-teams" className="sec">
        <h2 id="s-teams">我的球隊</h2>
        {(auth.teams ?? []).length === 0 && <p className="faint">還沒有加入任何球隊。</p>}
        {(auth.teams ?? []).map(({ team, membership }) => (
          <div key={team.id} className="row" style={{ flexWrap: "wrap" }}>
            <span style={{ flex: "1 1 160px", minWidth: 0 }}><Link className="linkname" href={`/t/${team.id}`}>{team.name}</Link><br /><span className="faint" style={{ fontSize: 14 }}>{team.season}</span></span>
            <RoleBadge coach={membership.role === "coach"} />
            <ConfirmButton label="離開" title={`離開${team.name}？`} confirm="離開" onConfirm={() => leave(team.id, team.name)}
              detail={<>{team.season ? `${team.season}。` : ""}你會看不到這一隊的任何資料。名單上的名字和能力表會留著；要回來的話，用 Team ID 重新加入、再認領一次。</>} />
          </div>
        ))}
        <Link className="btn btn-line" href="/join" style={{ alignSelf: "flex-start" }}>加入另一隊</Link>
      </section>

      <MyCareer />

      <section aria-labelledby="s-look" className="sec">
        <h2 id="s-look">顯示</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>文字大小（只影響這台裝置）</p>
        <div role="radiogroup" aria-label="文字大小" className="seg">
          <Glide />
          {TEXT_SIZES.map((s) => (
            <button key={s.key} type="button" role="radio" aria-checked={size === s.key} style={{ fontSize: s.px, minHeight: 44 }}
              onClick={() => { setSize(s.key); setTextSize(s.key); }}>{s.label}</button>
          ))}
        </div>
        <p className="muted" style={{ margin: "8px 0 0", fontSize: 14 }}>主題</p>
        <p style={{ margin: 0 }}>深色<span className="faint">（淺色 <Soon />）</span></p>
        <p className="muted" style={{ margin: "8px 0 0", fontSize: 14 }}>加到手機主畫面，打開就像 App 一樣</p>
        <div className="acts"><InstallGuideLink className="btn btn-line btn-sm" /></div>
      </section>

      {auth.profile?.is_admin && <AdminCreateTeam onCreated={() => auth.reload()} />}
      <section aria-labelledby="s-fb" className="sec">
        <h2 id="s-fb">意見回饋</h2>
        <p className="faint" style={{ margin: 0, fontSize: 14 }}>每一頁右下角的「回饋」按鈕可以回報問題、提建議；網站管理員的回覆會出現在「我的回饋」。</p>
        <div className="chips">
          <Link className="btn btn-line btn-sm" href="/feedback">我的回饋</Link>
          {auth.profile?.is_admin && <Link className="btn btn-main btn-sm" href="/feedback?tab=admin">回饋管理（網站管理員）</Link>}
        </div>
      </section>

      <PrivacyAndAccount />
      <Footer />
    </div>
  );
}

/** 我的生涯：每一隊一個開關，打開的隊伍會出現在我在其他隊的球員報告「生涯」分頁。只有本人能開關，預設關閉。 */
function MyCareer() {
  const auth = useAuth();
  const say = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const teams = auth.teams ?? [];
  const loaded = auth.teams !== null;   // null = 還在讀

  // 直接打開 /settings#s-career 時，頁面是登入後才畫出來的，瀏覽器原本的「跳到 #」已經錯過了，所以畫好後自己捲過去
  useEffect(() => {
    if (!loaded || window.location.hash !== "#s-career") return;
    const t = setTimeout(() => document.getElementById("s-career")?.scrollIntoView({ block: "start" }), 50);
    return () => clearTimeout(t);
  }, [loaded]);

  // 按下去畫面馬上切換（樂觀更新），存好再跟資料庫對齊；失敗就切回原本的狀態並顯示原因
  const [pending, setPending] = useState<Record<string, boolean>>({});
  async function flip(teamId: string, teamName: string, shared: boolean) {
    if (busy) return;
    setBusy(teamId);
    setPending((p) => ({ ...p, [teamId]: shared }));
    try {
      const r = await actions.setCareerShared(teamId, shared);
      if (r.status === "ok") { await auth.reload(); setError(""); say(shared ? `已把${teamName}放進生涯` : `已把${teamName}從生涯拿掉`); }
      else setError(message(r));
    } finally {
      setPending((p) => { const n = { ...p }; delete n[teamId]; return n; });
      setBusy(null);
    }
  }

  return (
    <section id="s-career" aria-labelledby="s-career-h" className="sec" style={{ scrollMarginTop: 16 }}>
      <h2 id="s-career-h">我的生涯</h2>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        打開的球隊會串成你的生涯，出現在你球員報告的「生涯」分頁：你<b>現在所有球隊</b>的隊友都看得到那幾隊的能力表、背號和擅長位置。
        關掉的球隊只有你自己看得到。隨時可以改。
      </p>
      {error && <ErrorBox text={error} />}
      {teams.length === 0 && <p className="faint">還沒有加入任何球隊。</p>}
      {teams.map(({ team, membership }) => {
        const linked = !!membership.player_id;
        const on = linked && (pending[team.id] ?? membership.career_shared);
        const saving = busy === team.id;
        const id = `career-${team.id}`;
        return (
          <div key={team.id} className="row" style={{ flexWrap: "wrap" }}>
            <span style={{ flex: "1 1 200px", minWidth: 0 }}>
              <label htmlFor={id} style={{ cursor: linked ? "pointer" : "default" }}>{team.name}</label><br />
              <span className="faint" style={{ fontSize: 14 }}>{team.season ?? "沒有填賽季"}{!linked ? " · 還沒認領名單上的自己，不能放進生涯" : saving ? " · 儲存中…" : on ? " · 已放進生涯" : " · 沒放進生涯"}</span>
            </span>
            <button id={id} type="button" role="switch" className="switch" aria-checked={on} aria-busy={saving} disabled={!linked || (busy !== null && !saving)}
              aria-label={`${team.name}${team.season ? `（${team.season}）` : ""}放進生涯`}
              onClick={() => flip(team.id, team.name, !on)} />
          </div>
        );
      })}
    </section>
  );
}

function AdminCreateTeam({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [season, setSeason] = useState("");
  const [league, setLeague] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, flash] = useSaved();
  const [result, setResult] = useState<{ code: string; coach: string } | null>(null);
  const [error, setError] = useState("");

  const [confirming, setConfirming] = useState(false);
  const guard = useLeaveGuard(!result && (name.trim() !== "" || season.trim() !== "" || league.trim() !== ""));

  function review(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) { setConfirming(true); setError(""); setResult(null); }
  }

  async function create() {
    if (busy) return;              // 連按兩次只建一隊
    setBusy(true); setError("");
    const r = await actions.createTeam(name.trim(), season.trim() || null, league.trim() || null);
    if (r.status === "ok") { await flash(); setResult({ code: String(r.code), coach: String(r.coach_code) }); setName(""); setSeason(""); setLeague(""); onCreated(); }
    else setError(message(r));
    setConfirming(false);
    setBusy(false);
  }

  return (
    <section aria-labelledby="s-admin" className="sec">
      {guard}
      <h2 id="s-admin" className="accent">網站管理員：建立隊伍</h2>
      <p className="faint" style={{ margin: 0, fontSize: 14 }}>建立後會給你 Team ID 和第一組管理員碼（7 天有效）。你不會自動加入這一隊。</p>
      {error && <ErrorBox text={error} />}
      {result && (
        <div role="status" className="status ok">
          已建立。Team ID：<b className="num accent">{result.code}</b>，管理員碼：<b className="num accent">{result.coach}</b>
          <span className="faint" style={{ display: "block", fontSize: 13 }}>管理員碼只會顯示這一次，請私訊給這一隊的球隊管理員。</span>
        </div>
      )}
      <form onSubmit={review} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, alignItems: "end" }}>
        <label className="label">隊伍名稱<input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
        <label className="label">賽季<input className="field" value={season} onChange={(e) => setSeason(e.target.value)} maxLength={20} placeholder="2026-27" /></label>
        <label className="label">聯賽隊名<input className="field" value={league} onChange={(e) => setLeague(e.target.value)} maxLength={20} placeholder="例如：資訊" /></label>
        <button type="submit" className="btn btn-main" disabled={busy || !name.trim() || confirming}>建立隊伍</button>
      </form>
      {confirming && (
        <div role="alertdialog" aria-label="確認建立隊伍" className="status warn" style={{ marginTop: 12 }}>
          <p style={{ margin: "0 0 8px" }}>確定要建立「<b>{name.trim()}</b>」{season.trim() ? `（${season.trim()}）` : ""}{league.trim() ? `，聯賽隊名「${league.trim()}」` : ""}嗎？建立後會產生 Team ID 和第一組管理員碼。</p>
          <div className="chips">
            <SaveButton size="sm" label="確定建立" busyLabel="建立中…" doneLabel="已建立" onClick={create} busy={busy} saved={saved} />
            <button type="button" className="btn btn-line btn-sm" onClick={() => setConfirming(false)} disabled={busy}>返回修改</button>
          </div>
        </div>
      )}
    </section>
  );
}

function PrivacyAndAccount() {
  const auth = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const [askDelete, setAskDelete] = useState<HTMLElement | null>(null);
  const p = auth.profile;
  const coachTeams = (auth.teams ?? []).filter((t) => t.membership.role === "coach").map((t) => t.team.name);

  async function download() {
    setBusy(true); setError("");
    const r = await actions.exportMyData();
    setBusy(false);
    if (r.status !== "ok") { setError(message(r)); return; }
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `football-potato-我的資料-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function remove() {
    if (typed.trim() !== "刪除") return;
    setBusy(true); setError("");
    const r = await actions.deleteMyAccount();
    if (r.status !== "ok") { setError(message(r)); setBusy(false); return; }
    await auth.signOut();
    router.replace("/?deleted=1");
  }

  return (
    <section aria-labelledby="s-privacy" className="sec">
      <h2 id="s-privacy">隱私與帳號</h2>
      {error && <ErrorBox text={error} />}
      <div className="row"><span className="faint" style={{ width: 112, flex: "none" }}>同意的政策</span>
        <span style={{ flex: 1, minWidth: 0 }}>版本 {p?.policy_version ?? "—"}（{dateLabel(p?.policy_accepted_at)} 同意）
          {p?.policy_version !== POLICY_VERSION && <span className="accent">，有新版本</span>}<br />
          <Link href="/privacy">隱私權政策</Link>　<Link href="/terms">服務條款</Link></span></div>
      <div className="row"><span className="faint" style={{ width: 112, flex: "none" }}>資料存放</span><span style={{ flex: 1 }}>{DATA_REGION}</span></div>
      <div className="row"><span className="faint" style={{ width: 112, flex: "none" }}>誰看得到</span>
        <span style={{ flex: 1 }}>同隊的成員看得到你的名單資料和能力自評；別隊看不到。網站管理員為了維護網站可以存取資料庫。</span></div>
      <div className="row"><span className="faint" style={{ width: 112, flex: "none" }}>瀏覽器存的</span>
        <span style={{ flex: 1 }}>只有登入狀態、文字大小和能力表草稿；沒有追蹤或廣告 Cookie。</span></div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span style={{ flex: "1 1 200px", minWidth: 0 }}><span style={{ display: "block" }}>下載我的資料</span>
          <span className="faint" style={{ fontSize: 14 }}>帳號、球隊、名單資料、每一次的能力自評、聯絡訊息（JSON 檔）</span></span>
        <button type="button" className="btn btn-line btn-sm" onClick={download} disabled={busy}>下載</button>
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span style={{ flex: "1 1 200px", minWidth: 0 }}><span style={{ display: "block" }}>查詢、更正或其他個資要求</span>
          <span className="faint" style={{ fontSize: 14 }}>網站管理員會在 15 天內回覆</span></span>
        <Link className="btn btn-line btn-sm" href="/contact?type=privacy">聯絡網站管理員</Link>
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <span style={{ flex: "1 1 200px", minWidth: 0 }}><span style={{ display: "block" }}>刪除我的帳號</span>
          <span className="faint" style={{ fontSize: 14 }}>帳號、所有球隊的成員身分、你的能力自評和自我介紹都會刪除，無法復原。名單上的名字會留著，由球隊管理員決定要不要刪。</span></span>
        <button type="button" className="btn btn-danger btn-sm" aria-haspopup="dialog" onClick={(e) => { setTyped(""); setAskDelete(e.currentTarget); }}>刪除帳號</button>
      </div>
      {askDelete && (
        <Pop from={askDelete} onClose={() => setAskDelete(null)} labelledBy="del-acc">{(close) => (
          <div className="stack" style={{ gap: 14 }}>
            <h2 id="del-acc" style={{ margin: 0, fontSize: 20 }}>刪除你的帳號？</h2>
            <p className="muted" style={{ margin: 0 }}>{auth.email}。帳號、所有球隊的成員身分、你的能力自評和自我介紹都會刪除，救不回來。</p>
            {coachTeams.length > 0 && <p className="accent" style={{ margin: 0 }}>你是 {coachTeams.join("、")} 的球隊管理員。刪除後如果那一隊沒有其他管理員，要請網站管理員處理。</p>}
            {error && <ErrorBox text={error} />}
            <label className="label">確定的話，請輸入「刪除」兩個字
              <input className="field" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </label>
            <div className="pop-acts">
              <button type="button" className="btn btn-line" disabled={busy} onClick={() => close()}>取消</button>
              <button type="button" className="btn btn-danger-fill" disabled={typed.trim() !== "刪除" || busy} onClick={remove}>{busy ? "刪除中…" : "永久刪除"}</button>
            </div>
          </div>
        )}</Pop>
      )}
      <div className="row"><span style={{ flex: 1 }}>登出這台裝置</span>
        <button type="button" className="btn btn-danger btn-sm" onClick={async () => { await auth.signOut(); router.replace("/"); }}>登出</button></div>
    </section>
  );
}

export default function SettingsPage() {
  return <RequireLogin><Settings /></RequireLogin>;
}
