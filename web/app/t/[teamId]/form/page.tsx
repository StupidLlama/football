"use client";
// 能力表（F9）：21 項能力 1–5 分（分 5 步，一個類別一步）＋ 位置、弱腳、暱稱、給球隊的話。
// 每改一次就存草稿在這台裝置，關掉再回來會接著填；送出後草稿清掉。目標：手機 3 分鐘內填完。
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { actions } from "@/lib/api";
import { ABILITIES, RULES } from "@/lib/config";
import { read, write } from "@/lib/prefs";
import type { Scores } from "@/lib/rating";
import { addOnce, itemReady, stepsReady } from "@/lib/refill";
import { message } from "@/lib/status";
import { useTeamView } from "@/lib/team";
import type { PlayerView } from "@/lib/teamview";
import { fromChoice, PositionPicker, toChoice, WeakFootPicker, type PosChoice } from "@/components/position-picker";
import { ErrorBox, Radar, type RadarSeries } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { Icon } from "@/components/icons";
import { Bump, Swap } from "@/components/motion";
import { burst } from "@/components/motion-kit";
import { ScoreSlider } from "@/components/score-slider";

const SCALE = ["很弱", "偏弱", "普通", "不錯", "很強"];
type Draft = { scores: Scores; pos: PosChoice; weak: "" | "left" | "right"; nick: string; msg: string; step: number; savedAt: string; touched: string[]; passed: number[] };

export default function FormPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const p = v.myPlayer;
  if (!p) {
    const pending = !!(v.me.claim_player_id || v.me.claim_new_name);
    return (
      <div className="panel pad" style={{ maxWidth: 640 }}>
        <h1 style={{ margin: "0 0 4px", fontSize: 24 }}>能力表</h1>
        <p className="muted" style={{ margin: "0 0 12px" }}>
          {pending ? "你的認領還在等球隊管理員確認。確認後就可以填能力表了。" : "要先連到名單上的自己，才能填能力表。"}
        </p>
        {!pending && <Link className="btn btn-main" href={`/t/${teamId}/claim`}>找到名單上的自己</Link>}
      </div>
    );
  }
  if (v.archived) {
    return (
      <div className="panel pad" style={{ maxWidth: 640 }}>
        <h1 style={{ margin: "0 0 4px", fontSize: 24 }}>能力表</h1>
        <p className="muted" style={{ margin: 0 }}>這是舊賽季，不能再填能力表。請到最新的賽季填；這一季的能力表都還在，可以在球員報告的「進步」分頁看。</p>
      </div>
    );
  }
  return <AbilityForm p={p} teamId={teamId} key={p.id} />;
}

function AbilityForm({ p, teamId }: { p: PlayerView; teamId: string }) {
  const v = useTeamView();
  const draftKey = `fap:form:${teamId}:${p.id}`;
  const fresh = (): Draft => ({
    scores: { ...(p.scores ?? {}) }, pos: toChoice(p.good_positions, p.bad_positions), weak: p.weak_side,
    nick: p.nickname, msg: p.message, step: 0, savedAt: "", touched: [], passed: [],
  });
  const [d, setD] = useState<Draft>(fresh);
  const [restored, setRestored] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);

  // 讀草稿：比最新一筆能力表還新才用
  useEffect(() => {
    const raw = read(draftKey);
    if (raw) {
      try {
        const saved = JSON.parse(raw) as Draft;
        if (!p.submittedAt || Date.parse(saved.savedAt) > Date.parse(p.submittedAt)) { setD({ ...fresh(), ...saved }); setRestored(true); }
      } catch { /* 壞掉的草稿就不管 */ }
    }
    loaded.current = true;
  }, [draftKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = ({ scores, ...patch }: Partial<Omit<Draft, "scores">> & { scores?: (cur: Scores) => Scores }) => {
    setD((cur) => {
      const next = { ...cur, ...patch, ...(scores ? { scores: scores(cur.scores) } : {}), savedAt: new Date().toISOString() };
      if (loaded.current) write(draftKey, JSON.stringify(next));
      return next;
    });
  };

  const touch = (key: string) => { if (!d.touched.includes(key)) update({ touched: addOnce(d.touched, key) }); };
  /** 全部重填：只清掉分數，位置和介紹留著。以前送出的紀錄不受影響。 */
  const refillAll = () => {
    update({ scores: () => ({}), touched: [], passed: [], step: 0 });
    setItem(""); setGrow(false); setRestored(false); setCleared(true); setError("");
  };

  const steps = [...RULES.categories.map((c) => c.name), "位置和介紹"];
  const last = steps.length - 1;
  const refill = !!p.scores;
  const answered = RULES.categories.reduce((n, c, i) => n + c.abilities.filter((a) => itemReady(d, a.key, i, refill)).length, 0);
  const missing = ABILITIES.filter((a) => typeof d.scores[a.key] !== "number").length;
  const ready = [...stepsReady(d, RULES.categories.map((c) => c.abilities.map((a) => a.key)), refill),
    Object.keys(d.pos).length > 0 && (!refill || d.touched.includes("pos"))];
  const missingCats = RULES.categories.map((c, i) => ({ name: c.name, i, n: c.abilities.filter((a) => typeof d.scores[a.key] !== "number").length }))
    .filter((c) => c.n > 0);
  const radarValues = useMemo(() => ABILITIES.map((a) => d.scores[a.key] ?? 0), [d.scores]);

  // 雷達圖跟著正在填的那一項：換一步就轉到那一步的第一項；按著滑桿時放大，放開再變回來
  const [item, setItem] = useState("");
  const [grow, setGrow] = useState(false);
  const feed = useRef<(key: string, v: number) => void>(() => {});
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (rest.current) clearTimeout(rest.current); }, []);
  const hold = (key: string, on: boolean) => {
    if (rest.current) clearTimeout(rest.current);
    if (on) { setItem(key); setGrow(true); touch(key); } else rest.current = setTimeout(() => setGrow(false), 550);
  };
  const inStep = RULES.categories[d.step]?.abilities ?? [];
  const at = ABILITIES.findIndex((a) => a.key === (inStep.some((x) => x.key === item) ? item : inStep[0]?.key));

  const go = (step: number) => {
    update({ step });
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  async function submit(e: MouseEvent<HTMLButtonElement>) {
    const b = e.currentTarget.getBoundingClientRect(), x = e.clientX || b.left + b.width / 2, y = e.clientY || b.top + b.height / 2;
    if (missingCats.length) { setError(`還有 ${missing} 項沒填：${missingCats.map((c) => c.name).join("、")}`); return; }
    setBusy(true); setError("");
    const { good, bad } = fromChoice(d.pos);
    const scores = Object.fromEntries(ABILITIES.map((a) => [a.key, d.scores[a.key]]));
    const r = await actions.submitRating(teamId, { scores, good, bad, weakSide: d.weak, nickname: d.nick.trim(), message: d.msg.trim() });
    if (r.status === "ok") {
      write(draftKey, null);
      await v.reload();
      setDone(true); burst(x, y);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      setError(message(r));
    }
    setBusy(false);
  }

  if (done) {
    return (
      <div className="panel rise" style={{ maxWidth: 640, borderTop: "3px solid var(--main)" }}>
        <h1 style={{ margin: "0 0 4px", fontSize: 24 }}>送出了，謝謝！</h1>
        <p className="muted" style={{ margin: "0 0 16px" }}>隊友現在看得到你的能力雷達圖和擅長位置。之後有進步，隨時可以回來重填（舊的紀錄會保留）。</p>
        <div className="chips">
          <Link className="btn btn-main" href={`/t/${teamId}/players/${p.id}`}>看我的球員報告</Link>
          <Link className="btn btn-line" href={`/t/${teamId}/players`}>看全隊能力</Link>
        </div>
      </div>
    );
  }

  const cat = RULES.categories[d.step];
  return (
    <div ref={top} style={{ scrollMarginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 4 }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>{p.scores ? "重新填能力表" : "能力表"}</h1>
        <ConfirmButton safe className="btn btn-line btn-sm" disabled={missing === ABILITIES.length} label={<><Icon name="updates" size={16} />全部重填</>}
          title="把分數清空，從頭填？" confirm="清空重填" onConfirm={refillAll}
          detail={<>21 項分數會變回「還沒選」，位置和介紹留著。{p.scores ? "送出新的之前，隊友看到的還是你上次的分數。" : ""}</>} />
      </div>
      <p className="muted" style={{ margin: "0 0 12px" }}>
        {v.data.team.name}{v.data.team.season ? `（${v.data.team.season}）` : ""}・照你現在的程度誠實填，沒有對錯。每一步都會自動存在這台裝置。
      </p>
      {restored && (
        <p className="status" role="status">
          已接著你上次沒填完的部分。
          <button type="button" className="btn btn-text" onClick={() => { write(draftKey, null); setD(fresh()); setRestored(false); }}>清掉草稿重來</button>
        </p>
      )}
      {cleared && p.scores && (
        <p className="status" role="status">
          分數清空了。
          <button type="button" className="btn btn-text" onClick={() => { write(draftKey, null); setD(fresh()); setItem(""); setCleared(false); }}>拿回上次的分數</button>
        </p>
      )}

      <div style={{ position: "sticky", top: "var(--bar-top)", zIndex: 5, background: "var(--bg)", padding: "8px 0 12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, marginBottom: 6, gap: 8 }}>
          <span><b>第 {d.step + 1} / {steps.length} 步</b>：{steps[d.step]}</span>
          <span className="faint num"><Bump value={answered} /> / {ABILITIES.length} 項</span>
        </div>
        {/* 一步一條：這次填完的從左邊慢慢填滿藍色，還沒填的（包括帶入的舊分數）維持灰色 */}
        <div className="step-bars">
          {steps.map((s, i) => {
            const c = RULES.categories[i], full = ready[i];
            return (
              <button key={s} type="button" aria-current={i === d.step ? "step" : undefined} aria-label={`${s}，${full ? "填完了" : "還沒填完"}`} onClick={() => go(i)}>
                <span className={full ? "sb full" : "sb"}><i /></span><span>{c ? s : "位置"}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="form-cols">
        <section className="panel pad" style={{ minWidth: 0 }} aria-label={steps[d.step]}>
          <Swap at={d.step}>{cat ? (
            <>
              <p className="faint" style={{ margin: "0 0 4px", fontSize: 13 }}>1 {SCALE[0]}・2 {SCALE[1]}・3 {SCALE[2]}・4 {SCALE[3]}・5 {SCALE[4]}</p>
              {cat.abilities.map((a) => (
                <ScoreSlider key={a.key} label={a.label} words={SCALE} value={d.scores[a.key] ?? null}
                  onHold={(on) => hold(a.key, on)} onLive={(n) => feed.current(a.key, n)}
                  onChange={(n) => update({ scores: (cur) => ({ ...cur, [a.key]: n }) })} />
              ))}
            </>
          ) : (
            <div className="stack" style={{ gap: 16 }}>
              <div>
                <p style={{ margin: "0 0 4px", fontWeight: 700 }}>擅長和不擅長的位置</p>
                <p className="faint" style={{ margin: "0 0 8px", fontSize: 14 }}>點球場上的位置：一下是「擅長」，再一下是「不擅長」，第三下取消。可以不選。</p>
                <PositionPicker value={d.pos} onChange={(pos) => update({ pos, touched: addOnce(d.touched, "pos") })} />
              </div>
              <div>
                <p style={{ margin: "0 0 8px", fontWeight: 700 }}>弱腳是哪一腳</p>
                <WeakFootPicker value={d.weak} onChange={(weak) => update({ weak })} />
              </div>
              <label className="label">暱稱（希望別人怎麼叫你，可以空白）
                <input className="field" value={d.nick} maxLength={20} onChange={(e) => update({ nick: e.target.value })} placeholder="例如：阿成" />
              </label>
              <label className="label">有什麼是你希望球隊上的人知道的？（可以空白）
                <textarea className="field" value={d.msg} maxLength={300} onChange={(e) => update({ msg: e.target.value })} placeholder="例如：想多練弱腳、週三晚上不能練球" />
              </label>
              {missing === 0 && ready.slice(0, -1).includes(false) && (
                <p className="faint" style={{ margin: 0, fontSize: 14 }}>灰色的步驟這次還沒看過，直接送出會沿用上次的分數。</p>
              )}
              {missingCats.length > 0 && (
                <div className="status warn" role="status">
                  還有 {missing} 項能力沒填：
                  {missingCats.map((c) => (
                    <button key={c.name} type="button" className="btn btn-text" onClick={() => go(c.i)}>{c.name}（{c.n}）</button>
                  ))}
                </div>
              )}
            </div>
          )}</Swap>
          {error && <div style={{ marginTop: 12 }}><ErrorBox text={error} /></div>}
          <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
            {d.step > 0 && <button type="button" className="btn btn-line" onClick={() => go(d.step - 1)}>上一步</button>}
            {d.step < last
              ? <button type="button" className="btn btn-main" style={{ flex: 1 }} onClick={() => { update({ passed: addOnce(d.passed, d.step) }); go(d.step + 1); }}>下一步：{steps[d.step + 1]}</button>
              : <button type="button" className="btn btn-main" style={{ flex: 1 }} onClick={submit} disabled={busy}>{busy ? "送出中…" : "送出能力表"}</button>}
          </div>
        </section>
        <figure className="form-radar">
          <figcaption className="faint" style={{ fontSize: 13, marginBottom: 4 }}>你的雷達圖：正在填的那一項會轉到最左邊（灰色虛線是全隊平均）</figcaption>
          <LiveRadar feed={feed} held={item} active={at < 0 ? undefined : at} grow={grow} series={[
            ...(v.rated.length ? [{ values: ABILITIES.map((a) => v.teamScores[a.key] ?? 0), color: "var(--faint)", dashed: true, width: 0.6, name: "全隊平均" }] : []),
            { values: radarValues, color: "var(--main)", fill: "rgba(59,130,246,.22)", width: 1, name: "你" },
          ]} />
        </figure>
      </div>
    </div>
  );
}

/** 跟著滑桿動的雷達圖。拉的時候只重畫這一塊，不重畫整張表單，手機才跟得上手指。 */
function LiveRadar({ feed, held, active, grow, series }: {
  feed: { current: (key: string, v: number) => void }; held: string; active?: number; grow: boolean; series: RadarSeries[];
}) {
  const [live, setLive] = useState<{ i: number; v: number } | null>(null);
  const now = useRef(held);
  now.current = held;
  useEffect(() => {
    feed.current = (key, v) => { if (key === now.current) setLive({ i: ABILITIES.findIndex((a) => a.key === key), v }); };
    return () => { feed.current = () => {}; };
  }, [feed]);
  return <Radar abilities={ABILITIES} active={active} grow={grow} live={live && held && live.i === active ? live : null} label="目前填的能力雷達圖" series={series} />;
}
