"use client";
// 管理專區：能力表進度、球員名單（新增、改姓名／背號／隊長）、成員（認領確認、解除封鎖、移出）、
// Team ID 與管理員碼、球隊設定。還不是球隊管理員的人進來只看到「輸入管理員碼」（v2.6.1）。
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  actions, addPlayer, editPlayer, getChatDiscord, getCoachCodes, remindMissingRatings, setChatDiscord, updateTeam,
  type CoachCode,
} from "@/lib/api";
import { DISCORD_HOOK_URL_RE } from "@/lib/chat";
import { editRoster, removeFromRoster } from "@/lib/optimistic";
import { BADGE_LABEL, badgeHolder, rosterProblem, sortRoster, type Badge, type RosterInput } from "@/lib/roster";
import { useAuth } from "@/lib/auth";
import { message, type RpcResult } from "@/lib/status";
import { useTeamView } from "@/lib/team";
import { useDirty, useLeave, useLeaveGuard } from "@/components/back-button";
import { Claims } from "@/components/claims";
import { Icon } from "@/components/icons";
import { Pop } from "@/components/pop";
import { SecretCode } from "@/components/secret-code";
import { ConfirmButton } from "@/components/confirm-button";
import { SeasonPanel } from "@/components/season-panel";
import { CaptainBadge, dateLabel, ErrorBox, RoleBadge, Soon, useToast } from "@/components/ui";
import { Select } from "@/components/select";
import { Glide } from "@/components/glide";
import { FlowList, Swap } from "@/components/motion";

type Tab = "progress" | "roster" | "members" | "codes" | "season" | "team";
const TABS: [Tab, string][] = [
  ["progress", "能力表進度"], ["roster", "球員名單"], ["members", "成員"], ["codes", "Team ID 與管理員碼"], ["season", "賽季"], ["team", "球隊設定"],
];

export default function CoachPage() {
  const v = useTeamView();
  const auth = useAuth();
  const [tab, setTab] = useState<Tab>(v.archived ? "season" : "progress");
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (TABS.some(([k]) => k === t)) setTab(t as Tab);
  }, []);
  const isAdmin = !!auth.profile?.is_admin;
  if (!v.isCoach && !isAdmin) return <Redeem />;
  // 舊賽季只能看：管理工具都收起來，只留「賽季」（說明、進步排行）
  const tabs = v.archived ? TABS.filter(([k]) => k === "season") : TABS;
  const cur: Tab = v.archived ? "season" : tab;

  return (
    <div className="page-stack">
      <h1 className="hide-sm" style={{ margin: 0, fontSize: 24 }}>管理專區</h1>
      <div className="tabs many" role="tablist" aria-label="管理專區">
        <Glide />
        {tabs.map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tabbtn" aria-selected={cur === k} onClick={() => setTab(k)}>
            {l}{k === "members" && v.claims.length > 0 && <span className="badge">{v.claims.length}</span>}
          </button>
        ))}
        {!v.archived && <span className="tabbtn hide-sm" aria-disabled="true" style={{ cursor: "default" }}>排裁判 <Soon /></span>}
      </div>
      <Swap at={TABS.findIndex(([k]) => k === cur)}>
      {!v.archived && cur === "progress" && <Progress />}
      {!v.archived && cur === "roster" && <Roster />}
      {!v.archived && cur === "members" && <Members isAdmin={isAdmin} />}
      {!v.archived && cur === "codes" && <Codes />}
      {cur === "season" && <SeasonPanel />}
      {!v.archived && cur === "team" && <TeamSettings />}
      </Swap>
      {/* 網站管理員看得到所有球隊的管理工具，但不一定是這一隊的球隊管理員（例如被取消過）：一樣可以用管理員碼升級 */}
      {!v.isCoach && isAdmin && !v.archived && <Redeem compact />}
      {v.isCoach && !v.archived && (
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>
          你是這一隊的球隊管理員。要讓其他人也變成球隊管理員：到「Team ID 與管理員碼」產生管理員碼私訊給他，他在這一頁輸入就可以。
        </p>
      )}
    </div>
  );
}

// 還不是球隊管理員：輸入管理員碼升級。輸錯 5 次會被封鎖（資料庫 redeem_coach_code 處理）。
function Redeem({ compact = false }: { compact?: boolean }) {
  const v = useTeamView();
  const say = useToast();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const banned = v.data.guards.some((g) => g.user_id === v.me.user_id && g.banned_at);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true); setError("");
    const r = await actions.redeem(v.data.team.id, code.trim());
    setBusy(false);
    if (r.status === "ok" || r.status === "already_coach") { setCode(""); await v.reload(); say("你現在是球隊管理員了"); }
    else setError(message(r));
  }

  return (
    <>
      {!compact && <h1 className="hide-sm" style={{ margin: "0 0 12px", fontSize: 24 }}>管理專區</h1>}
      <form onSubmit={submit} className="sec" style={{ maxWidth: 560 }}>
        <h2>{compact ? "你是網站管理員，但還不是這一隊的球隊管理員" : "成為球隊管理員"}</h2>
        <p className="faint" style={{ margin: 0, fontSize: 14 }}>
          球隊管理員可以確認認領、新增和編輯球員、建立比賽、發公告。跟現在的球隊管理員要一組「管理員碼」，貼在下面就能升級；
          隊長、副隊長的標記不會受影響。
        </p>
        {banned
          ? <ErrorBox text="管理員碼輸錯太多次，已被封鎖；請找這一隊的球隊管理員到「成員」解除" />
          : (
            <>
              {error && <ErrorBox text={error} />}
              <label className="label">管理員碼
                <input className="field num" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40}
                  autoComplete="off" autoCapitalize="characters" placeholder="XXXXX-XXXXX" style={{ letterSpacing: "0.06em" }} />
              </label>
              <button type="submit" className="btn btn-main" disabled={busy || !code.trim()} style={{ alignSelf: "flex-start" }}>
                {busy ? "確認中…" : "升級成球隊管理員"}
              </button>
            </>
          )}
      </form>
    </>
  );
}

/** 隊長（副隊長）換人：先拿掉原本那位的標記，再存新的；第二步沒成功就還給他，還不回去就說清楚。 */
async function withBadge(holder: { id: string; name: string; jersey_number: string | null; badge: Badge } | null, save: () => Promise<RpcResult>): Promise<RpcResult> {
  if (!holder) return save();
  const set = async (badge: Badge): Promise<RpcResult> => {
    try { return await editPlayer(holder.id, holder.name, holder.jersey_number ?? "", badge); } catch { return { status: "network" }; }
  };
  const first = await set(null);
  if (first.status !== "ok") return first;
  let r: RpcResult;
  try { r = await save(); } catch { r = { status: "network" }; }
  if (r.status === "ok" || (await set(holder.badge)).status === "ok") return r;
  return { status: "invalid", detail: `沒有存成功，而且「${holder.name}」的${BADGE_LABEL[holder.badge!]}標記已經拿掉了，請再設定一次` };
}

// 球員名單：新增球員、改姓名／背號／角色。同隊的背號不能重複（瀏覽器先擋，資料庫再擋一次）；選新的隊長會換掉原本那位。
function Roster() {
  const v = useTeamView();
  const say = useToast();
  const [editing, setEditing] = useState<{ id: string; from: HTMLElement | null } | null>(null);   // 正在編輯的球員 id；"new" = 新增
  const [failed, setFailed] = useState<{ id: string; input: RosterInput; error: string } | null>(null);   // 沒存成功的那一次
  const rows = sortRoster(v.players);
  const self = editing && rows.find((p) => p.id === editing.id);
  const open = (id: string, from: HTMLElement) => { setFailed(null); setEditing({ id, from }); };

  return (
    <section className="sec">
      <div className="sec-head">
        <h2>球員名單（{rows.length}）</h2>
        <button type="button" className="btn btn-main btn-sm" onClick={(e) => open("new", e.currentTarget)}><Icon name="plus" size={16} />新增球員</button>
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 14 }}>
        新增的球員還沒有帳號；他加入球隊後在「找到自己」認領這個名字，你確認後就連起來了。暱稱、位置、慣用腳由球員自己填。
      </p>
      <FlowList className="tbl" role="table" aria-label="球員名單">
        {rows.map((p) => (
          <div key={p.id} className="tr" role="row" style={{ gridTemplateColumns: "44px minmax(0, 1fr) 44px" }}>
            <span role="cell" className="num">{p.jersey_number ?? "–"}</span>
            <span role="cell">
              <span className="cm-top"><b>{p.name}</b>
                {p.accountId && v.data.members.some((m) => m.user_id === p.accountId && m.role === "coach") && <RoleBadge coach />}<CaptainBadge badge={p.badge} /></span>
              <span className="faint" style={{ display: "block", fontSize: 13 }}>{p.accountId ? `帳號：${v.data.profiles.find((x) => x.user_id === p.accountId)?.display_name?.trim() || "（還沒取名字）"}` : "還沒有帳號"}</span>
            </span>
            <span role="cell"><button type="button" className="btn btn-ico" aria-label={`編輯 ${p.name}`} aria-haspopup="dialog" onClick={(e) => open(p.id, e.currentTarget)}><Icon name="edit" /></button></span>
          </div>
        ))}
      </FlowList>
      {editing?.id === "new" && (
        <PlayerForm rows={rows} from={editing.from} onCancel={() => setEditing(null)}
          onSave={async (input) => {
            // 要換掉現在的隊長：先把人加進來，再換標記；換標記失敗時新球員還是在名單上
            const holder = badgeHolder(rows, input), who = input.name.trim();
            const r = await addPlayer(v.data.team.id, who, input.jersey, holder ? null : input.badge);
            if (r.status !== "ok") return message(r);
            if (holder && r.id) {
              const next = await withBadge(holder, () => editPlayer(r.id!, who, input.jersey, input.badge));
              if (next.status !== "ok") { setEditing(null); void v.reload(); say(`已新增「${who}」，但沒有設成${BADGE_LABEL[input.badge!]}：${message(next)}`); return null; }
            }
            setEditing(null); void v.reload(); say(`已新增「${input.name.trim()}」`); return null;
          }} />
      )}
      {editing && self && (
        <PlayerForm key={self.id} rows={rows} self={self} from={editing.from} failed={failed?.id === self.id ? failed : undefined} onCancel={() => { setEditing(null); setFailed(null); }}
          onSave={async (input) => {
            // 先關掉表單、改好畫面；沒存成功就把表單連同剛剛打的內容再打開
            const holder = badgeHolder(rows, input, self.id), edit = editRoster(self.id, input);
            const drop = holder && editRoster(holder.id, { name: holder.name, jersey: holder.jersey_number ?? "", badge: null });
            setEditing(null); setFailed(null);
            const r = await v.optimistic(holder ? "badge" : `player:${self.id}`, (d) => edit(drop ? drop(d) : d),
              () => withBadge(holder, () => editPlayer(self.id, input.name.trim(), input.jersey, input.badge)));
            if (r.status === "ok") say(holder ? `已儲存，${input.name.trim()} 是新的${BADGE_LABEL[input.badge!]}` : "已儲存");
            else { if (holder) void v.reload(); setFailed({ id: self.id, input, error: message(r) }); setEditing({ id: self.id, from: null }); say("沒有存成功，請再看一次"); }
            return null;
          }} />
      )}
    </section>
  );
}

function PlayerForm({ rows, self, failed, from, onSave, onCancel }: {
  rows: { id: string; name: string; jersey_number: string | null; badge: Badge }[];
  self?: { id: string; name: string; jersey_number: string | null; badge: Badge };
  failed?: { input: RosterInput; error: string }; from: HTMLElement | null;
  onSave: (input: RosterInput) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(failed?.input.name ?? self?.name ?? "");
  const [jersey, setJersey] = useState(failed?.input.jersey ?? self?.jersey_number ?? "");
  const [badge, setBadge] = useState<Badge>(failed ? failed.input.badge : self?.badge ?? null);
  const [error, setError] = useState(failed?.error ?? "");
  const [busy, setBusy] = useState(false);
  const dirty = useDirty([name, jersey, badge]) || !!failed;
  const { leave, dialog } = useLeave(dirty, onCancel);
  const guard = useLeaveGuard(dirty && !busy);
  const input = { name, jersey, badge };
  const holder = badgeHolder(rows, input, self?.id);
  // 隊長、副隊長換人時會先拿掉原本那位的標記，所以檢查時當作他已經沒有標記
  const problem = rosterProblem(rows.map((r) => (r.id === holder?.id ? { ...r, badge: null } : r)), input, self);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem) { setError(problem); return; }
    setBusy(true); setError("");
    const err = await onSave(input);
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <Pop from={from} onClose={onCancel} labelledBy="player-form" width={460} hold={dirty ? leave : null}>{(close) => (
    <form onSubmit={submit} className="stack" style={{ gap: 14 }}>
      {dialog}{guard}
      <h2 id="player-form" style={{ margin: 0, fontSize: 20 }}>{self ? `編輯 ${self.name}` : "新增球員"}</h2>
      {error && <ErrorBox text={error} />}
      <div style={{ display: "grid", gridTemplateColumns: "96px minmax(0, 1fr)", gap: 12 }}>
        <label className="label">背號
          <input className="field num" value={jersey} onChange={(e) => { setJersey(e.target.value.replace(/[^0-9]/g, "")); setError(""); }} inputMode="numeric" maxLength={3} placeholder="可空白" autoComplete="off" />
        </label>
        <label className="label">姓名
          <input className="field" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} maxLength={40} required autoFocus={!self} autoComplete="off" />
        </label>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        <span className="faint" style={{ fontSize: 14 }}>角色</span>
        <div className="seg" role="radiogroup" aria-label="角色"><Glide />
          {([null, "VC", "C"] as Badge[]).map((b) => (
            <button key={b ?? "none"} type="button" role="radio" aria-checked={badge === b} onClick={() => setBadge(b)}>{b ? BADGE_LABEL[b] : "一般"}</button>
          ))}
        </div>
      </div>
      <p role="status" style={{ margin: 0, minHeight: "1.65em", fontSize: 14, color: problem && dirty && name.trim() ? "#F59AA8" : "var(--faint)" }}>
        {problem && dirty && name.trim() && !error ? problem : holder ? `存檔後會換掉現在的${BADGE_LABEL[input.badge!]}「${holder.name}」。` : "隊長、副隊長各一位。"}
      </p>
      <div className="pop-acts">
        <button type="button" className="btn btn-line" disabled={busy} onClick={dirty ? leave : () => close()}>取消</button>
        <button type="submit" className="btn btn-main" disabled={busy}>{busy ? "儲存中…" : self ? "儲存" : "新增"}</button>
      </div>
    </form>
    )}</Pop>
  );
}

function Progress() {
  const v = useTeamView();
  const say = useToast();
  const [error, setError] = useState("");
  const [reminding, setReminding] = useState(false);
  const done = v.players.filter((p) => p.scores);
  const todo = v.players.filter((p) => !p.scores);
  const unlinked = v.data.members.filter((m) => !m.player_id);
  
  async function removeName(id: string, name: string) {
    setError("");
    const r = await v.optimistic(`player:${id}`, removeFromRoster(id), () => actions.deleteUnlinkedPlayer(id));
    if (r.status === "ok") { say(`已從名單刪除「${name}」`); } else setError(message(r));
  }

  async function remind() {
    setReminding(true); setError("");
    const r = await remindMissingRatings(v.data.team.id, todo.map((p) => p.nickname.trim() || p.name));
    setReminding(false);
    if (r.status === "ok") say("已在聊天室發一則置頂提醒"); else setError(message(r));
  }

  return (
    <section className="sec">
      <div className="kpis three">
        <div className="kpi"><div className="faint" style={{ fontSize: 14 }}>已填能力表</div><div className="v num">{done.length}/{v.players.length}</div><div className="faint" style={{ fontSize: 13 }}>名單上的人</div></div>
        <div className="kpi"><div className="faint" style={{ fontSize: 14 }}>還沒填</div><div className="v num">{todo.length}</div><div className="faint" style={{ fontSize: 13 }}>其中 {todo.filter((p) => !p.accountId).length} 人還沒有帳號</div></div>
        <div className="kpi"><div className="faint" style={{ fontSize: 14 }}>還沒連到名單</div><div className="v num">{unlinked.length}</div><div className="faint" style={{ fontSize: 13 }}>{v.claims.length} 個認領等你確認</div></div>
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 14 }}>還沒有帳號的人：把 Team ID 傳給他，加入後認領自己就能填。沒有帳號的名字可以從名單刪除（例如離隊、刪除帳號的人），他的能力自評會一起刪掉。</p>
      {todo.length > 0 && (
        <button type="button" className="btn btn-line btn-sm" disabled={reminding} onClick={remind} style={{ alignSelf: "flex-start" }}>
          {reminding ? "發送中…" : "在聊天室提醒還沒填的人"}
        </button>
      )}
      {error && <ErrorBox text={error} />}
      <div className="tbl" role="table" aria-label="能力表進度">
        <div className="tr head prog" role="row">
          <span role="columnheader">球員</span><span role="columnheader">帳號</span><span role="columnheader">能力表</span><span role="columnheader"><span className="sr-only">動作</span></span>
        </div>
        {[...todo, ...done].map((p) => (
          <div key={p.id} className="tr prog" role="row">
            <span role="cell">{p.name}{p.jersey_number && <span className="faint num" style={{ marginLeft: 6, fontSize: 13 }}>#{p.jersey_number}</span>}</span>
            <span role="cell" className={p.accountId ? "" : "faint"} style={{ fontSize: 14 }}>{p.accountId ? "已連結" : "還沒有"}</span>
            <span role="cell" style={{ fontSize: 14, color: p.scores ? "var(--ok)" : "var(--acc)" }}>{p.scores ? `✓ ${dateLabel(p.submittedAt)}` : "還沒填"}</span>
            <span role="cell" style={{ textAlign: "right" }}>
              {!p.accountId && <ConfirmButton label="刪除" title={`從名單刪除 ${p.name}？`} confirm="刪除" onConfirm={() => removeName(p.id, p.name)}
                detail={<>{p.jersey_number ? `${p.jersey_number} 號，` : ""}還沒有連到帳號。{p.scores ? "他的能力自評會一起刪掉，" : ""}刪掉就救不回來。</>} />}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Members({ isAdmin }: { isAdmin: boolean }) {
  const v = useTeamView();
  const say = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const team = v.data.team.id;
  const banned = v.data.guards.filter((g) => g.banned_at);

  const run = async (p: Promise<RpcResult>, ok: string) => {
    setBusy(true); setError("");
    const r = await p;
    if (r.status === "ok") { await v.reload(); say(ok); } else setError(message(r));
    setBusy(false);
  };

  return (
    <>
      {error && <ErrorBox text={error} />}
      <Claims />

      <section className="sec">
      <h2>管理員碼封鎖中</h2>
      {banned.length === 0 && <p className="faint" style={{ margin: 0 }}>沒有人被封鎖。</p>}
      {banned.map((g) => (
        <article key={g.user_id} style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "center" }}>
          <span style={{ flex: "1 1 220px" }}><b>{v.nameOf(g.user_id)}</b><span className="faint" style={{ display: "block", fontSize: 14 }}>管理員碼輸錯 {g.failures} 次，{dateLabel(g.banned_at)} 封鎖</span></span>
          <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => run(actions.unban(team, g.user_id), "已解除封鎖")}>解除封鎖</button>
        </article>
      ))}
      </section>

      <section className="sec">
      <h2>成員（{v.data.members.length}）</h2>
      <div className="tbl" role="table" aria-label="成員">
        {v.data.members.slice().sort((a, b) => (a.role === b.role ? 0 : a.role === "coach" ? -1 : 1)).map((m) => {
          const self = m.user_id === v.me.user_id;
          const canRemove = !self && (m.role === "player" || isAdmin);
          return (
            <div key={m.user_id} className="tr" role="row" style={{ gridTemplateColumns: "minmax(0, 1fr) auto auto" }}>
              <span role="cell">{v.nameOf(m.user_id)}{self && <span className="faint" style={{ marginLeft: 6, fontSize: 13 }}>（你）</span>}
                <span className="faint" style={{ display: "block", fontSize: 13 }}>{m.player_id ? "已連到名單" : m.claim_player_id || m.claim_new_name ? "認領中" : "還沒認領"}・{dateLabel(m.joined_at)} 加入</span></span>
              <span role="cell"><RoleBadge coach={m.role === "coach"} /></span>
              <span role="cell" style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {isAdmin && m.role === "coach" && !self && (
                  <ConfirmButton label="取消管理員" title={`取消 ${v.nameOf(m.user_id)} 的管理員身分？`} confirm="取消身分" detail="他會變回一般球員，不能再管理名單、比賽和練習。要恢復的話，再給他一組管理員碼。" className="btn btn-line btn-sm" disabled={busy}
                    onConfirm={() => run(actions.demoteCoach(team, m.user_id), "已取消管理員身分")} />
                )}
                {canRemove && <ConfirmButton label="移出" title={`把 ${v.nameOf(m.user_id)} 移出球隊？`} confirm="移出" detail="他會看不到這一隊的任何資料。名單上的名字和能力表會留著；要回來的話，用 Team ID 重新加入、再認領一次。" disabled={busy} onConfirm={() => run(actions.removeMember(team, m.user_id), "已移出")} />}
              </span>
            </div>
          );
        })}
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>球隊管理員只能移出球員；要移出球隊管理員或取消管理員身分，請找網站管理員。</p>
      </section>
    </>
  );
}

function Codes() {
  const v = useTeamView();
  const say = useToast();
  const team = v.data.team.id;
  const [codes, setCodes] = useState<CoachCode[] | null>(null);
  const [days, setDays] = useState(7);
  const [newCode, setNewCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => getCoachCodes(team).then(setCodes).catch((e) => setError(String(e.message ?? e))), [team]);
  useEffect(() => { load(); }, [load]);

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); say("已複製"); } catch { say("沒辦法自動複製，請手動選取"); }
  };
  const create = async () => {
    setBusy(true); setError("");
    const r = await actions.createCoachCode(team, days);
    if (r.status === "ok") { setNewCode(String(r.code)); await load(); } else setError(message(r));
    setBusy(false);
  };
  const reset = async () => {
    setBusy(true); setError("");
    const r = await actions.resetTeamCode(team);
    if (r.status === "ok") { await v.reload(); say("Team ID 已重設，舊的已經失效"); } else setError(message(r));
    setBusy(false);
  };
  const revoke = async (id: string) => {
    const r = await actions.revokeCoachCode(id);
    if (r.status === "ok") { say("已作廢"); await load(); } else setError(message(r));
  };
  const now = Date.now();

  return (
    <>
      {error && <ErrorBox text={error} />}
      <section className="sec">
        <h2>Team ID</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>傳給隊友，他們輸入就能加入。</p>
        <p className="num" style={{ margin: 0, fontSize: 32, lineHeight: 1.3, letterSpacing: "0.08em" }}>{v.data.team.code}</p>
        <div className="chips">
          <button type="button" className="btn btn-line" onClick={() => copy(v.data.team.code)}>複製 Team ID</button>
          <ConfirmButton label="重設 Team ID" title="重設 Team ID？" confirm="重設" className="btn btn-danger" disabled={busy} onConfirm={reset}
            detail={<>現在的 <b className="num">{v.data.team.code}</b> 會馬上失效，還沒加入的隊友要用新的。已經加入的人不受影響。</>} />
        </div>
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>不小心外流時才重設。</p>
      </section>

      <section className="sec">
        <h2>管理員碼</h2>
        <div className="chips">
          <label className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14 }}>有效
            <Select className="field" value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: "auto", minHeight: 40 }}>
              {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} 天</option>)}
            </Select>
          </label>
          <button type="button" className="btn btn-main" onClick={create} disabled={busy}>產生管理員碼</button>
        </div>
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>期限內可以給好幾位球隊管理員用。輸錯 5 次的人會被封鎖，要在「成員」解除。</p>
        {newCode && (
          <div role="status" className="box stack" style={{ gap: 10 }}>
            <b>新的管理員碼</b>
            <div className="acts"><SecretCode key={newCode} code={newCode} label="管理員碼" />
              <button type="button" className="btn btn-main" style={{ minHeight: 48 }} onClick={() => copy(newCode)}>複製</button></div>
            <span className="accent" style={{ fontSize: 14 }}>只會顯示這一次，請私訊給要當球隊管理員的人。</span>
          </div>
        )}
        {codes === null && <p className="faint">讀取中…</p>}
        {codes?.map((c) => {
          const active = !c.revoked_at && Date.parse(c.expires_at) > now;
          const state = c.revoked_at ? `已作廢（${dateLabel(c.revoked_at)}）` : active ? `有效到 ${dateLabel(c.expires_at)}` : `已過期（${dateLabel(c.expires_at)}）`;
          return (
            <div key={c.id} className="row" style={{ flexWrap: "wrap" }}>
              <span className="num" style={{ width: 64 }}>…{c.hint}</span>
              <span style={{ flex: "1 1 160px" }} className={active ? "muted" : "faint"}>{state}，用過 {c.uses} 次</span>
              {active && <ConfirmButton label="作廢" title="作廢這組管理員碼？" confirm="作廢" onConfirm={() => revoke(c.id)}
                detail={<>結尾是 <b className="num">{c.hint}</b> 的那組，{state}、用過 {c.uses} 次。之後不能再用它變成管理員；已經升級的人不受影響。</>} />}
            </div>
          );
        })}
      </section>
    </>
  );
}

function TeamSettings() {
  const v = useTeamView();
  const say = useToast();
  const t = v.data.team;
  const [name, setName] = useState(t.name);
  const [season, setSeason] = useState(t.season ?? "");
  const [league, setLeague] = useState(t.league_name ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // 跟已儲存的內容比；儲存後 v.reload() 讓 t 更新，就不算改過
  const guard = useLeaveGuard(JSON.stringify([name, season, league]) !== JSON.stringify([t.name, t.season ?? "", t.league_name ?? ""]));
  if (!v.isCoach) return <p className="panel muted pad">只有這一隊的球隊管理員可以改球隊設定。</p>;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("隊伍名稱不能空白"); return; }
    setBusy(true); setError("");
    try {
      await updateTeam(t.id, { name: name.trim(), season: season.trim() || null, league_name: league.trim() || null });
      await v.reload();
      say("已儲存");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  }

  return (
    <div className="page-stack">
      {guard}
      <form onSubmit={save} className="sec" style={{ maxWidth: 560 }}>
        <h2>球隊設定</h2>
        {error && <ErrorBox text={error} />}
        <label className="label">隊伍名稱<input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required /></label>
        <label className="label">賽季（例如 2026-27）<input className="field" value={season} onChange={(e) => setSeason(e.target.value)} maxLength={20} /></label>
        <label className="label">聯賽賽程表上的隊名（例如「資訊」，用來找出我們隊的比賽和裁判任務）
          <input className="field" value={league} onChange={(e) => setLeague(e.target.value)} maxLength={20} />
        </label>
        <button type="submit" className="btn btn-main" disabled={busy} style={{ alignSelf: "flex-start" }}>{busy ? "儲存中…" : "儲存"}</button>
      </form>
      <ChatDiscordSettings />
    </div>
  );
}

function ChatDiscordSettings() {
  const v = useTeamView();
  const say = useToast();
  const team = v.data.team.id;
  const [state, setState] = useState<{ configured: boolean; updatedAt: string | null } | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const guard = useLeaveGuard(url.trim() !== "");

  const load = useCallback(() => {
    getChatDiscord(team).then((r) => {
      if (r.status === "ok") setState({ configured: !!r.configured, updatedAt: r.updated_at ?? null });
      else setError(message(r));
    });
  }, [team]);
  useEffect(() => { load(); }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = url.trim();
    if (!DISCORD_HOOK_URL_RE.test(trimmed)) { setError("這不是 Discord Webhook 網址"); return; }
    setBusy(true); setError("");
    const r = await setChatDiscord(team, trimmed);
    setBusy(false);
    if (r.status === "ok") { setUrl(""); load(); say("已設定，之後有新的主貼文會推到 Discord"); } else setError(message(r));
  }

  async function clear() {
    setBusy(true); setError("");
    const r = await setChatDiscord(team, "");
    setBusy(false);
    if (r.status === "ok") { load(); say("已關閉 Discord 通知"); } else setError(message(r));
  }

  return (
    <section className="sec" style={{ maxWidth: 560 }}>
      {guard}
      <h2>聊天室的 Discord 通知</h2>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        設定後，聊天室有新的主貼文（不包含回覆）會推到這個 Discord 頻道；沒設定的話只有網站裡的紅點提醒。網址設定後不會再顯示，只能重新貼上覆蓋。
      </p>
      {error && <ErrorBox text={error} />}
      {state === null && <p className="faint">讀取中…</p>}
      {state && (
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          目前：{state.configured ? `已設定${state.updatedAt ? `（${dateLabel(state.updatedAt)} 更新）` : ""}` : "尚未設定"}
        </p>
      )}
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <label className="label">Webhook 網址
          <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/..." />
        </label>
        <div className="chips">
          <button type="submit" className="btn btn-main btn-sm" disabled={busy || !url.trim()}>{busy ? "儲存中…" : "設定"}</button>
          {state?.configured && <ConfirmButton label="關閉通知" title="關閉 Discord 通知？" confirm="關閉" detail="聊天室的新貼文不會再推到 Discord。要再打開的話，得重新貼一次 Webhook 網址。" className="btn btn-line btn-sm" disabled={busy} onConfirm={clear} />}
        </div>
      </form>
    </section>
  );
}
