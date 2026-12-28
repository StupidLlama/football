"use client";
// 我的（進到球隊的預設頁）：我的球員卡、待辦、裁判任務、編輯我的介紹。
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useLeaveGuard } from "@/components/back-button";
import { updateMyPlayer } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ABILITIES, POSITIONS, RULES } from "@/lib/config";
import { rank, strengths } from "@/lib/rating";
import { useTeamView } from "@/lib/team";
import { whenLabel, type PlayerView } from "@/lib/teamview";
import { todosFor } from "@/lib/todos";
import { fromChoice, PositionPicker, toChoice, WeakFootPicker, type PosChoice } from "@/components/position-picker";
import { TodoList } from "@/components/todos";
import { AttendanceRateCard } from "@/components/attendance-rate";
import { AnimatedNumber } from "@/components/anim";
import { Avatar, CaptainBadge, Kpi, Radar, RoleBadge, useToast } from "@/components/ui";
import { PositionMap } from "@/components/position-map";

export default function MePage() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const auth = useAuth();
  const p = v.myPlayer;
  const todos = todosFor(v, teamId, !!auth.profile?.is_admin);
  const myDuties = v.duties.filter((d) => p && d.player_id === p.id);

  return (
    <div className="page-stack">
      <header className="who-top">
        <Avatar size={72} />
        <div style={{ minWidth: 0 }}>
          <h1 className="who-name">{p ? p.name : auth.profile?.display_name || "歡迎"}
            {v.isCoach && <RoleBadge coach />}{p && <CaptainBadge badge={p.badge} />}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {p ? [p.jersey_number ? `${p.jersey_number} 號` : "還沒有背號", p.good_positions.join("、"), p.nickname && `暱稱：${p.nickname}`].filter(Boolean).join(" · ")
              : "你還沒連到名單上的球員，所以還看不到自己的球員卡。"}
          </p>
        </div>
      </header>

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
      {p && !v.archived && <EditMine p={p} key={p.id + (p.submittedAt ?? "")} />}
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
        <div className="sec-head"><h2 id="me-ab">我的能力</h2>{p.scores && <Link href={`/t/${teamId}/players/${p.id}`}>完整的球員報告</Link>}</div>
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
      <section className="sec" aria-labelledby="me-pos">
        <h2 id="me-pos">我的位置</h2>
        <PositionMap good={p.good_positions} bad={p.bad_positions} />
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>實心：擅長　虛線 ✕：不擅長　灰色：沒有選　進攻方向朝右</p>
      </section>
    </div>
  );
}

function EditMine({ p }: { p: PlayerView }) {
  const v = useTeamView();
  const say = useToast();
  const [nick, setNick] = useState(p.nickname);
  const [msg, setMsg] = useState(p.message);
  const [pos, setPos] = useState<PosChoice>(toChoice(p.good_positions, p.bad_positions));
  const [weak, setWeak] = useState(p.weak_side);
  const [busy, setBusy] = useState(false);
  const { teamId } = useParams<{ teamId: string }>();
  // 跟「已儲存的內容」比；儲存後 v.reload() 讓 p 更新，就不算改過
  const dirty = JSON.stringify([nick, msg, pos, weak]) !== JSON.stringify([p.nickname, p.message, toChoice(p.good_positions, p.bad_positions), p.weak_side]);
  const guard = useLeaveGuard(dirty);

  async function save() {
    setBusy(true);
    try {
      const { good, bad } = fromChoice(pos);
      await updateMyPlayer(p.id, { nickname: nick.trim(), message: msg.trim(), good_positions: good, bad_positions: bad, weak_side: weak });
      await v.reload();
      say("已儲存，隊友看得到你的新介紹");
    } catch (e) {
      say(`沒有儲存成功：${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="me-edit">
      {guard}
      <h2 id="me-edit" style={{ margin: "0 0 4px", fontSize: 20 }}>編輯我的介紹</h2>
      <p className="faint" style={{ margin: "0 0 12px", fontSize: 14 }}>隊友會在你的球員報告看到這些。名字、背號、隊長標記要請球隊管理員改。</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
        <label className="label">暱稱（希望別人怎麼叫你）
          <input className="field" value={nick} onChange={(e) => setNick(e.target.value)} placeholder="例如：阿成" maxLength={20} />
        </label>
        <label className="label">給球隊的話
          <input className="field" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="例如：想多練弱腳" maxLength={300} />
        </label>
      </div>
      <p className="muted" style={{ margin: "16px 0 6px", fontSize: 14 }}>位置：點一下是「擅長」，再點一下是「不擅長」，第三下取消</p>
      <PositionPicker positions={POSITIONS} value={pos} onChange={setPos} />
      <p className="muted" style={{ margin: "16px 0 6px", fontSize: 14 }}>弱腳是哪一腳</p>
      <WeakFootPicker value={weak} onChange={setWeak} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
        <button type="button" className="btn btn-main" onClick={save} disabled={busy}>{busy ? "儲存中…" : "儲存"}</button>
        <Link className="btn btn-line" href={`/t/${teamId}/form`}>{p.scores ? "重新填能力表" : "填能力表"}</Link>
      </div>
    </section>
  );
}
