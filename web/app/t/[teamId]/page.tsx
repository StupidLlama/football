"use client";
// 我的（進到球隊的預設頁）：我的球員卡、待辦、裁判任務；最上面按「編輯」改暱稱和給球隊的話，位置直接在球場上點。
import Link from "next/link";
import { SaveButton, useSaved } from "@/components/save-button";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useLeaveGuard } from "@/components/back-button";
import { updateMyPlayer } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ABILITIES, RULES } from "@/lib/config";
import { editMine } from "@/lib/optimistic";
import { rank, strengths } from "@/lib/rating";
import { useTeamView } from "@/lib/team";
import { whenLabel, type PlayerView } from "@/lib/teamview";
import { todosFor } from "@/lib/todos";
import { fromChoice, PositionPicker, sameChoice, toChoice, WeakFootPicker, type PosChoice } from "@/components/position-picker";
import { TodoList } from "@/components/todos";
import { AttendanceRateCard } from "@/components/attendance-rate";
import { AnimatedNumber } from "@/components/anim";
import { Avatar, CaptainBadge, Kpi, Radar, RoleBadge, useToast } from "@/components/ui";
import { Icon } from "@/components/icons";
import { PositionMap } from "@/components/position-map";

export default function MePage() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const auth = useAuth();
  const p = v.myPlayer;
  const [editing, setEditing] = useState(false);
  const todos = todosFor(v, teamId, !!auth.profile?.is_admin);
  const myDuties = v.duties.filter((d) => p && d.player_id === p.id);

  return (
    <div className="page-stack">
      <header className="who-top">
        <Avatar size={72} />
        <div className="grow">
          <h1 className="who-name">{p ? p.name : auth.profile?.display_name || "歡迎"}
            {v.isCoach && <RoleBadge coach />}{p && <CaptainBadge badge={p.badge} />}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {p ? [p.jersey_number ? `${p.jersey_number} 號` : "還沒有背號", p.good_positions.join("、"), p.nickname && `暱稱：${p.nickname}`].filter(Boolean).join(" · ")
              : "你還沒連到名單上的球員，所以還看不到自己的球員卡。"}
          </p>
          {p?.message && <p className="me-words">「{p.message}」</p>}
        </div>
        {p && !v.archived && (
          <button type="button" className="btn btn-line btn-sm" aria-expanded={editing} onClick={() => setEditing(!editing)}><Icon name="edit" size={16} />編輯</button>
        )}
      </header>
      {p && !v.archived && editing && <Intro p={p} onDone={() => setEditing(false)} />}

      {p?.scores && <MyNumbers p={p} />}

      <div className="grid2">
        <section aria-labelledby="me-todo" className="sec">
          <div className="sec-head"><h2 id="me-todo">我的待辦</h2>{todos.length > 0 && <span className="faint">{todos.length} 件</span>}</div>
          <TodoList todos={todos} />
        </section>
        <section aria-labelledby="me-duty" className="sec">
          <div className="sec-head"><h2 id="me-duty">我的裁判任務</h2><span className="faint">這一季 {myDuties.length} 次</span></div>
          {myDuties.length === 0 && <p className="muted" style={{ margin: 0 }}>{p ? "目前沒有排到你。" : "連到名單後，排到你的場次會出現在這裡。"}</p>}
          <div className="list">
            {myDuties.map((d) => {
              const past = d.kickoff ? d.kickoff.getTime() < Date.now() : false;
              return (
                <div key={d.id} className="row">
                  <span className="grow"><b>{d.fixture ? `${d.fixture.home} vs ${d.fixture.away}` : "比賽"}</b>
                    <span className="faint" style={{ fontSize: 14 }}>{d.role}{d.fixture ? ` · ${whenLabel(d.fixture)}` : ""}</span></span>
                  <span className={past ? "faint" : "accent"} style={{ fontSize: 14 }}>{past ? "已結束" : "即將到來"}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {p && <MyCard p={p} />}
      {p && <AttendanceRateCard playerId={p.id} title="我的出席率" />}
    </div>
  );
}

function MyNumbers({ p }: { p: PlayerView }) {
  const v = useTeamView();
  const best = strengths(p.scores!, v.rated.map((x) => x.scores!), RULES, 1).strong[0];
  return (
    <div className="kpis four">
      <Kpi label="能力平均" value={<AnimatedNumber value={p.avg} id={`${p.id} avg`} />} sub={<>比隊平均 <AnimatedNumber value={p.avg - v.teamAvg} signed id={`${p.id} diff`} /></>} />
      <Kpi label="隊內排名" value={<AnimatedNumber value={rank(p.avg, v.rated.map((x) => x.avg))} digits={0} id={`${p.id} rank`} />} sub={`共 ${v.rated.length} 人`} />
      <Kpi label="推薦位置" value={p.rec[0]} sub="用能力推算" />
      <Kpi label="最強能力" value={best.label} sub={`${best.score} 分`} />
    </div>
  );
}

function MyCard({ p }: { p: PlayerView }) {
  const v = useTeamView();
  const { teamId } = useParams<{ teamId: string }>();
  return (
    <div className="grid2">
      <section className="sec" aria-labelledby="me-ab">
        <div className="sec-head"><h2 id="me-ab">我的能力</h2>{p.scores && <span className="me-links"><Link href={`/t/${teamId}/form`}>重新填能力表</Link><Link href={`/t/${teamId}/players/${p.id}`}>完整的球員報告</Link></span>}</div>
        {p.scores ? (
          <figure style={{ margin: 0 }}>
            <Radar abilities={ABILITIES} label={`${p.name} 的 21 項能力，和全隊平均比較`} series={[
              { values: ABILITIES.map((a) => v.teamScores[a.key] ?? 0), color: "var(--faint)", dashed: true, width: 0.7, name: "全隊平均" },
              { values: ABILITIES.map((a) => p.scores![a.key] ?? 0), color: "var(--main)", fill: "rgba(59,130,246,.25)", width: 1, name: p.name },
            ]} />
            <figcaption className="faint" style={{ fontSize: 13, textAlign: "center" }}>藍色是你，灰色虛線是全隊平均；點能力名稱看分數</figcaption>
          </figure>
        ) : (
          <>
            <p className="muted" style={{ margin: 0 }}>填完能力表，這裡會出現你的能力雷達圖。</p>
            <div><Link className="btn btn-main" href={`/t/${teamId}/form`}>填能力表（約 3 分鐘）</Link></div>
          </>
        )}
      </section>
      <MyPositions p={p} key={p.id + (p.submittedAt ?? "")} />
    </div>
  );
}

/** 我的位置：直接在球場上點。改過才亮「儲存」；按鈕一直都在，點位置時下面不會跳動。 */
function MyPositions({ p }: { p: PlayerView }) {
  const v = useTeamView();
  const say = useToast();
  const kept = toChoice(p.good_positions, p.bad_positions);
  const [pos, setPos] = useState<PosChoice>(kept);
  const [weak, setWeak] = useState(p.weak_side);
  const [busy, setBusy] = useState(false);
  const [saved, flash] = useSaved();
  const dirty = !sameChoice(pos, kept) || weak !== p.weak_side;
  const guard = useLeaveGuard(dirty);

  async function save() {
    setBusy(true);
    try {
      const { good, bad } = fromChoice(pos), fields = { good_positions: good, bad_positions: bad, weak_side: weak };
      await updateMyPlayer(p.id, fields);
      v.patch(editMine(p.id, fields));
      void flash();
      say("已儲存，隊友看得到你的位置");
    } catch (e) {
      say(`沒有儲存成功：${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sec" aria-labelledby="me-pos">
      {guard}
      <h2 id="me-pos">我的位置</h2>
      {v.archived ? <PositionMap good={p.good_positions} bad={p.bad_positions} /> : (
        <>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>點一下是「擅長」（實心），再點一下是「不擅長」（虛線 ✕），第三下取消。進攻方向朝右。</p>
          <PositionPicker value={pos} onChange={setPos} />
          <div className="me-save">
            <span className="muted" style={{ fontSize: 14 }}>弱腳</span>
            <WeakFootPicker value={weak} onChange={setWeak} />
            <span className="me-btns">
              <button type="button" className="btn btn-line btn-sm" onClick={() => { setPos(kept); setWeak(p.weak_side); }} disabled={busy || !dirty}>復原</button>
              <SaveButton size="sm" onClick={save} busy={busy} saved={saved} disabled={!dirty} />
            </span>
          </div>
        </>
      )}
    </section>
  );
}

/** 最上面的自我介紹：按「編輯」在原地改暱稱和給球隊的話。 */
function Intro({ p, onDone }: { p: PlayerView; onDone: () => void }) {
  const v = useTeamView();
  const say = useToast();
  const [nick, setNick] = useState(p.nickname);
  const [msg, setMsg] = useState(p.message);
  const [busy, setBusy] = useState(false);
  const [saved, flash] = useSaved();
  const dirty = nick.trim() !== p.nickname || msg.trim() !== p.message;
  const guard = useLeaveGuard(dirty);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!dirty) return onDone();
    setBusy(true);
    try {
      const fields = { nickname: nick.trim(), message: msg.trim() };
      await updateMyPlayer(p.id, fields);
      v.patch(editMine(p.id, fields));
      say("已儲存，隊友看得到你的新介紹");
      await flash();
      onDone();
    } catch (err) {
      say(`沒有儲存成功：${err instanceof Error ? err.message : err}`);
      setBusy(false);
    }
  }

  return (
    <form className="me-intro fade-up" onSubmit={save} onKeyDown={(e) => { if (e.key === "Escape" && !dirty) onDone(); }}>
      {guard}
      <label className="label">暱稱（希望別人怎麼叫你）
        <input className="field" autoFocus value={nick} onChange={(e) => setNick(e.target.value)} placeholder="例如：阿成" maxLength={20} />
      </label>
      <label className="label">給球隊的話
        <input className="field" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="例如：想多練弱腳" maxLength={300} />
      </label>
      <div className="me-btns">
        <button type="button" className="btn btn-line btn-sm" onClick={onDone} disabled={busy}>取消</button>
        <SaveButton size="sm" busy={busy} saved={saved} />
      </div>
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>名字、背號、隊長要請球隊管理員改。</p>
    </form>
  );
}
