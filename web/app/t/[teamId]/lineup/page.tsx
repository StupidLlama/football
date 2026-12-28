"use client";
// 組隊（F3）：選賽制和陣型、自動排、拖曳／點選換人（替補在場邊，同一張圖）、鎖定重排、「為什麼是他」、存檔。
// 分享連結和陣容圖片在 LineupShare（v2.4 D）。
import { IconButton } from "@/components/icon-button";
import { useEffect, useMemo, useRef, useState } from "react";
import { SaveButton, useSaved } from "@/components/save-button";
import Link from "next/link";
import { useParams } from "next/navigation";
import { LINEUP_RULES } from "@/lib/config";
import {
  assign, autoLineup, candidates, carryOver, cleanLocked, findFormation, formationsOf, LineupError, manualLineup,
  picksOf, reason, refit, swapSlots, type Formation, type Lineup, type LineupPlayer, type Picks,
} from "@/lib/lineup";
import { teamFormations } from "@/lib/more-formations";
import { playsSlot } from "@/lib/rating";
import { deleteLineup, getLineups, saveLineup, type LineupKind, type LineupRow } from "@/lib/api";
import { answerOf, kickoffLabel } from "@/lib/matches";
import { message } from "@/lib/status";
import { useTeamView } from "@/lib/team";
import type { PlayerView } from "@/lib/teamview";
import { Loading } from "@/components/skeleton";
import { ErrorBox, useToast } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { Pop } from "@/components/pop";
import { Glide } from "@/components/glide";
import { emptyKey, isEmptyKey, Pitch, type Fit, type Man, type Printed, type Ring } from "@/components/lineup-pitch";
import { LineupShare } from "@/components/lineup-share";
import { BackButton, useGuardedAction, useLeaveGuard } from "@/components/back-button";
import { Select } from "@/components/select";

const SIZES = [11, 8] as const;
const FORMS = teamFormations(LINEUP_RULES.formations);

function toLineupPlayer(p: PlayerView): LineupPlayer {
  return { id: p.id, name: p.name, scores: p.scores, good_positions: p.good_positions, bad_positions: p.bad_positions };
}

export default function LineupPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const say = useToast();
  const isCoach = v.isCoach && !v.archived;   // 舊賽季只能看
  const myId = v.me.user_id;

  const [rows, setRows] = useState<LineupRow[] | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [kind, setKind] = useState<LineupKind>(isCoach ? "official" : "draft");
  const [name, setName] = useState("");
  const [size, setSize] = useState<11 | 8>(11);
  const [formationName, setFormationName] = useState(formationsOf(FORMS, 11)[0].name);
  const [attending, setAttending] = useState<Set<string>>(() => new Set(v.players.map((p) => p.id)));
  const [picks, setPicks] = useState<Picks>({});
  const [locked, setLocked] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);      // 點了誰（球員 id）
  const [lift, setLift] = useState<string | null>(null);          // 正在拖誰
  const [choosing, setChoosing] = useState<string | null>(null);  // 正在幫哪個位置選人
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState<HTMLElement | null>(null);
  const [matchId, setMatchId] = useState<string | null>(null);
  // 從比賽詳情或聊天室連過來（網址有 ?match= 或 ?open=）才顯示返回鍵
  const [roomy] = useState(() => typeof window === "undefined" || window.innerWidth > 820);
  const [cameFrom, setCameFrom] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setCameFrom(!!(q.get("match") || q.get("open")));
  }, []);

  // 有沒有沒存的修改：跟「剛打開／剛存檔」的內容比。rebase = 下一次畫面更新後，把現在的內容當作新的基準
  const snap = JSON.stringify([name, kind, size, formationName, picks, [...locked].sort(), [...attending].sort(), matchId]);
  const baseline = useRef<string | null>(null);
  const rebase = useRef(true);
  const [, tick] = useState(0);
  const markClean = () => { rebase.current = true; tick((n) => n + 1); };
  useEffect(() => {
    if (rebase.current && rows !== null && !(currentId === null && Object.keys(picks).length === 0)) {
      baseline.current = snap; rebase.current = false;
      // ref 改了不會重畫：不重畫的話，按鈕手上的 dirty 還是上一次畫面算的（打開陣容後馬上按「開新陣容」會誤跳視窗）
      tick((n) => n + 1);
    }
  });
  const dirty = baseline.current !== null && snap !== baseline.current;
  const guard = useLeaveGuard(dirty && !saving);
  const guarded = useGuardedAction(dirty);

  const formation = findFormation(FORMS, size, formationName) ?? formationsOf(FORMS, size)[0];
  const byId = useMemo(() => new Map(v.players.map((p) => [p.id, p])), [v.players]);
  const attendingPlayers = useMemo(
    () => v.players.filter((p) => attending.has(p.id)).map(toLineupPlayer),
    [v.players, attending]);

  const sortedMatches = useMemo(
    () => v.data.matches.slice().sort((a, b) => new Date(a.kickoff).getTime() - new Date(b.kickoff).getTime()),
    [v.data.matches]);
  const boundMatch = matchId ? v.data.matches.find((m) => m.id === matchId) ?? null : null;
  // 綁定比賽：出席名單跟著比賽的出席登記走（即時）；不綁定：維持手動勾選（attending 這個 state）。
  const attendingIdsFor = (mId: string | null): Set<string> =>
    mId ? new Set(v.players.filter((p) => answerOf(v.data.attendance, mId, p.id) === "in").map((p) => p.id))
        : new Set(v.players.map((p) => p.id));

  const reload = async () => {
    try { setRows(await getLineups(teamId)); setLoadErr(""); }
    catch (e) { setLoadErr(e instanceof Error ? e.message : String(e)); }
  };
  useEffect(() => { reload(); }, [teamId]);

  const applyAuto = (base: Picks = picks) => {
    const lockedPicks = cleanLocked(Object.fromEntries([...locked].map((c) => [c, base[c] ?? null])), attendingPlayers, formation);
    try {
      const lu = autoLineup(attendingPlayers, formation, LINEUP_RULES, lockedPicks);
      setPicks(picksOf(lu));
    } catch (e) {
      say(e instanceof LineupError ? e.message : "自動排人失敗");
    }
  };

  const freshLineup = (mId: string | null = matchId) => {
    const m = mId ? v.data.matches.find((x) => x.id === mId) ?? null : null;
    const size0 = (m?.size as 11 | 8 | undefined) ?? 11;
    const f0 = formationsOf(FORMS, size0)[0];
    markClean();
    setCurrentId(null); setName(""); setKind(isCoach ? "official" : "draft");
    setSize(size0); setFormationName(f0.name); setLocked(new Set()); setPicked(null);
    const ids = attendingIdsFor(mId);
    setAttending(ids);
    const players = v.players.filter((p) => ids.has(p.id)).map(toLineupPlayer);
    try { setPicks(picksOf(autoLineup(players, f0, LINEUP_RULES))); } catch { setPicks({}); }
  };
  useEffect(() => {
    if (rows !== null && currentId === null && Object.keys(picks).length === 0) {
      const params = new URLSearchParams(window.location.search);
      // ?open= 一組既有陣容的 id（例如從聊天室的附件連過來）：直接打開那一組
      const openRow = params.get("open") ? rows.find((r) => r.id === params.get("open")) ?? null : null;
      if (openRow) { loadRow(openRow); return; }
      const fromUrl = params.get("match");
      const m = fromUrl && v.data.matches.some((x) => x.id === fromUrl) ? fromUrl : null;
      setMatchId(m);
      freshLineup(m);
    }
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadRow = (row: LineupRow) => {
    const f = findFormation(FORMS, row.size, row.formation);
    if (!f) { say("這組陣容用的陣型找不到了"); return; }
    markClean();
    setCurrentId(row.id); setName(row.name); setKind(row.kind); setSize(row.size as 11 | 8); setFormationName(row.formation);
    setMatchId(row.match_id);
    setAttending(row.match_id ? attendingIdsFor(row.match_id) : new Set(row.attending));
    setLocked(new Set(row.locked.filter((c) => row.picks[c] && byId.has(row.picks[c]!)))); setPicks(Object.fromEntries(f.slots.map((x) => [x.code, row.picks[x.code] && byId.has(row.picks[x.code]!) ? row.picks[x.code] : null]))); setPicked(null);
  };

  /** 換成綁定（或解除綁定）一場比賽：賽制跟著比賽改、名單換成那場的出席登記，排走的人被踢出去的位置清空。 */
  const bindMatch = (id: string | null) => {
    setMatchId(id);
    const m = id ? v.data.matches.find((x) => x.id === id) ?? null : null;
    const ids = attendingIdsFor(id);
    if (m && m.size !== size) changeSize(m.size as 11 | 8, v.players.filter((p) => ids.has(p.id)).map(toLineupPlayer));
    setAttending(ids);
    setPicks((p) => Object.fromEntries(Object.entries(p).map(([c, pid]) => [c, pid && ids.has(pid) ? pid : null])));
  };

  /** 換陣型或人數：先發的人不變，重新找位置；8 人換成 11 人時，多出來的位置從場邊補。 */
  const changeTo = (f: Formation, pool: LineupPlayer[]) => {
    setSize(f.size as 11 | 8); setFormationName(f.name);
    setPicks((p) => {
      try { return f.size > size ? picksOf(autoLineup(pool, f, LINEUP_RULES, cleanLocked(carryOver(p, f), pool, f))) : refit(p, pool, f, LINEUP_RULES); }
      catch { return carryOver(p, f); }
    });
    setLocked((l) => new Set([...l].filter((c) => f.slots.some((x) => x.code === c))));
    setPicked(null);
  };
  const changeSize = (s: 11 | 8, pool = attendingPlayers) => changeTo(formationsOf(FORMS, s)[0], pool);
  const changeFormation = (fname: string) => {
    const f = findFormation(FORMS, size, fname);
    if (f) changeTo(f, attendingPlayers);
  };

  const toggleAttending = (id: string) => {
    setAttending((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setPicks((p) => Object.fromEntries(Object.entries(p).map(([c, pid]) => [c, pid === id && attending.has(id) ? null : pid])));
  };

  // 鎖定的位置沒有人了：鎖也一起拿掉，不然下一個站進去的人會莫名其妙被鎖住
  useEffect(() => { setLocked((l) => ([...l].every((c) => picks[c]) ? l : new Set([...l].filter((c) => picks[c])))); }, [picks]);

  const lineup: Lineup | null = useMemo(() => {
    // 存檔以後才請假的先發：留在圖上標出來，但不算分
    const here = Object.fromEntries(Object.entries(picks).map(([c, id]) => [c, id && attending.has(id) ? id : null]));
    try { return manualLineup(attendingPlayers, formation, LINEUP_RULES, here); }
    catch { return null; }
  }, [attendingPlayers, attending, formation, picks]);

  const toggleLock = (code: string) => {
    setLocked((prev) => { const next = new Set(prev); if (next.has(code)) next.delete(code); else next.add(code); return next; });
  };

  const [saved, flash] = useSaved();
  const save = async () => {
    setSaving(true);
    try {
      const r = await saveLineup({
        team: teamId, lineup: currentId, kind, name, size, formation: formationName,
        picks, locked: [...locked], attending: [...attending], match: matchId,
      });
      if (r.status === "ok") {
        void flash();
        say("已存檔");
        if (r.id) setCurrentId(r.id);
        baseline.current = snap;
        await reload();
      } else {
        say(message(r, "找不到這組陣容"));
      }
    } catch (e) {
      say(e instanceof Error ? e.message : "存檔失敗");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!currentId) return;
    const r = await deleteLineup(currentId);
    if (r.status === "ok") { say("已刪除"); freshLineup(); await reload(); }
    else say(message(r));
  };

  if (loadErr) return <ErrorBox text={loadErr} onRetry={reload} />;
  if (rows === null) return <Loading />;

  const currentRow = rows.find((r) => r.id === currentId) ?? null;
  const canEdit = !v.archived && (!currentRow || (currentRow.kind === "official" ? isCoach : currentRow.owner_id === myId));

  // ---------- 球場上的人 ----------
  const slotOf = new Map(Object.entries(picks).flatMap(([code, id]) => (id && byId.has(id) ? [[id, code] as const] : [])));
  const starterOf = new Map((lineup?.starters ?? []).map((o) => [o.id, o]));
  const benchOf = new Map((lineup?.bench ?? []).map((o) => [o.id, o]));
  const benchOrder = (lineup?.bench ?? []).map((o) => o.id);
  const men: Man[] = [
    ...v.players.filter((p) => slotOf.has(p.id) || attending.has(p.id)).map((p): Man => {
      const slot = slotOf.get(p.id) ?? null, away = !!slot && !attending.has(p.id);
      const said = away && matchId ? answerOf(v.data.attendance, matchId, p.id) : null;
      return {
        key: p.id, slot, number: p.jersey_number, name: p.name, locked: !!slot && locked.has(slot), odd: !!starterOf.get(p.id)?.bad,
        note: !away ? undefined : said === "out" ? "請假" : matchId ? "未回覆" : "不會來", noteTone: !away ? undefined : said === "out" || !matchId ? "red" : "acc",
      };
    }),
    ...formation.slots.filter((s) => !picks[s.code] || !byId.has(picks[s.code]!)).map((s): Man => ({ key: emptyKey(s.code), slot: s.code, number: null, name: "" })),
  ].sort((a, b) => (a.slot || b.slot ? 0 : benchOrder.indexOf(a.key) - benchOrder.indexOf(b.key)));
  const printed: Record<string, Printed | null> = Object.fromEntries(men.filter((m) => m.slot && !isEmptyKey(m.key))
    .map((m) => [m.slot!, { number: m.number, name: m.name }]));

  const manOf = (key: string | null) => (key ? men.find((m) => m.key === key) ?? null : null);
  const pickedMan = manOf(picked);
  const mover = manOf(lift) ?? pickedMan;
  const fitOf = (key: string): Fit | null => {
    const m = manOf(key), p = mover && byId.get(mover.key);
    const slot = m?.slot ? formation.slots.find((s) => s.code === m.slot) : undefined;
    if (!p || !slot || key === mover!.key || m!.locked) return null;
    return playsSlot(p.good_positions, slot.code, slot.role) ? "good" : playsSlot(p.bad_positions, slot.code, slot.role) ? "bad" : "ok";
  };

  const swap = (a: string, b: string) => {
    const x = manOf(a), y = manOf(b);
    if (!x || !y || (!x.slot && !y.slot)) return;
    if (x.slot && y.slot) setPicks((p) => swapSlots(p, x.slot!, y.slot!));
    else if (x.slot) setPicks((p) => assign(p, x.slot!, y.key).picks);
    else setPicks((p) => assign(p, y.slot!, x.key).picks);
    setPicked(null);
    say(isEmptyKey(b) ? `${x.name} 上場` : x.slot && y.slot ? "已換位置" : `${x.slot ? y.name : x.name} 換上場`);
  };
  const tap = (key: string) => {
    if (!canEdit) return;
    const m = manOf(key);
    if (!m) return;
    if (!pickedMan) { if (isEmptyKey(key)) setChoosing(m.slot); else setPicked(key); return; }
    if (picked === key) { setPicked(null); return; }
    if (!pickedMan.slot && !m.slot) { setPicked(key); return; }                 // 場邊的兩個人不用換，改選新的那位
    if (pickedMan.locked || m.locked) { say("先解除鎖定才能換人"); setPicked(m.locked ? picked : key); return; }
    swap(picked!, key);
  };

  const menu = (key: string, close: () => void): Ring | null => {
    const m = manOf(key), p = byId.get(key), o = starterOf.get(key) ?? benchOf.get(key);
    if (!m || !p) return null;
    const go = (f: () => void) => () => { close(); setPicked(null); f(); };
    const fit = o && p.scores ? `${m.slot ?? `適合 ${o.slot}`} ${Math.round(o.fit)} 分` : "";
    const free = canEdit && m.slot && !m.locked;
    return {
      name: p.name, score: p.scores ? p.avg.toFixed(1) : null,
      detail: [p.scores ? fit : "還沒填能力表", p.good_positions.length ? `擅長 ${p.good_positions.join("、")}` : ""].filter(Boolean).join(" · "),
      options: [
        ...(free ? [{ label: "換替補", run: go(() => setChoosing(m.slot)) }] : []),
        { label: "看報告", href: `/t/${teamId}/players/${key}` },
        ...(free ? [{ label: attending.has(key) ? "放到場邊" : "拿下來", run: go(() => setPicks((q) => assign(q, m.slot!, null).picks)) }] : []),
        ...(canEdit && m.slot ? [{ label: m.locked ? "解除鎖定" : "鎖定", run: go(() => toggleLock(m.slot!)) }] : []),
      ],
    };
  };

  const away = men.filter((m) => m.note), odd = men.filter((m) => m.odd).length, empty = men.filter((m) => isEmptyKey(m.key)).length;
  const missing = !empty ? "" : lineup?.bench.length || away.length ? `還有 ${empty} 個位置沒有人` : `人數不夠，還缺 ${empty} 個人`;
  const warn = [missing, away.length ? `先發有 ${away.length} 人不會來或還沒回覆` : "", odd ? `${odd} 人不在擅長的位置` : ""].filter(Boolean).join("・");
  const state = !canEdit ? "" : dirty ? "改過，還沒存" : currentId ? "已存檔" : "系統建議，還沒存";
  const choosingSlot = choosing ? formation.slots.find((s) => s.code === choosing) ?? null : null;

  return (
    <section className="page-stack">
      {guard}{guarded.dialog}
      {cameFrom && <BackButton fallback={`/t/${teamId}/matches`} />}
      <header className="sec-head">
        <h1 className="hide-sm" style={{ margin: 0, fontSize: 24 }}>組隊</h1>
        {canEdit && <div className="acts">
          <button type="button" className="btn btn-line" onClick={() => applyAuto()}>自動排人</button>
          <SaveButton label="存檔" busyLabel="存檔中…" doneLabel="已存檔" onClick={save} busy={saving} saved={saved} />
          <IconButton icon="share" say="分享" aria-haspopup="dialog"
            onClick={(e) => { if (!currentRow || dirty) say("先存檔才能分享"); else setSharing(e.currentTarget); }} />
        </div>}
      </header>

      {/* 先決定誰會來、這組叫什麼，再排（Evan 2026-12-28：放到最上面）；手機先收起來，球場才不會太遠 */}
      <div className="lineup-top">
        <details open={!boundMatch && roomy}>
          <summary className="fold">{boundMatch ? "出席名單" : "今天誰會來"}（{attending.size} / {v.players.length}）</summary>
          {boundMatch ? (
            <p className="faint" style={{ fontSize: 14, margin: "4px 0 0" }}>
              跟著 vs {boundMatch.opponent} 的出席登記自動更新；要改名單請去
              <Link href={`/t/${teamId}/matches/${boundMatch.id}`}>比賽詳情</Link>登記。
            </p>
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              <div className="acts">
                <button type="button" className="btn btn-line btn-sm" onClick={() => setAttending(new Set(v.players.map((p) => p.id)))} disabled={!canEdit}>全選</button>
                <button type="button" className="btn btn-line btn-sm" onClick={() => { setAttending(new Set()); setPicks((p) => Object.fromEntries(Object.keys(p).map((c) => [c, null]))); }} disabled={!canEdit}>全不選</button>
              </div>
              <div className="chips">
                {v.players.map((p) => (
                  <button key={p.id} type="button" className="chip" aria-pressed={attending.has(p.id)} onClick={() => toggleAttending(p.id)} disabled={!canEdit}>
                    {p.jersey_number ? `${p.jersey_number} ` : ""}{p.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </details>
        {canEdit && (
          <div className="sec">
            <h2>名稱和誰看得到</h2>
            <label className="label">陣容名稱（選填）
              <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
            {isCoach && (
              <div role="radiogroup" aria-label="陣容種類" className="seg"><Glide />
                <button type="button" role="radio" aria-checked={kind === "official"} onClick={() => setKind("official")}>正式陣容（全隊看得到）</button>
                <button type="button" role="radio" aria-checked={kind === "draft"} onClick={() => setKind("draft")}>我的草稿</button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="stack" style={{ gap: 12 }}>
        <div className="lineup-set">
          <label className="label">哪一組陣容
            <Select className="field" value={currentId ?? ""} onChange={(e) => {
              const row = rows.find((r) => r.id === e.target.value);
              guarded.run(() => (row ? loadRow(row) : freshLineup()));
            }}>
              <option value="">新陣容</option>
              {rows.map((r) => <option key={r.id} value={r.id}>{`${r.name || "（未命名）"}・${r.formation}${r.kind === "draft" ? "・草稿" : ""}${r.share_token ? "・已分享" : ""}`}</option>)}
            </Select>
          </label>
          <label className="label">哪一場比賽
            <Select className="field" value={matchId ?? ""} disabled={!canEdit} onChange={(e) => bindMatch(e.target.value || null)}>
              <option value="">不綁定（從全隊選）</option>
              {sortedMatches.map((m) => <option key={m.id} value={m.id}>{`${kickoffLabel(m.kickoff)} vs ${m.opponent}`}</option>)}
            </Select>
          </label>
          <label className="label">陣型
            <Select className="field" value={formation.name} disabled={!canEdit} onChange={(e) => changeFormation(e.target.value)}>
              {formationsOf(FORMS, size).map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
            </Select>
          </label>
          <div role="radiogroup" aria-label="賽制" className="seg"><Glide />
            {SIZES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={size === s} onClick={() => { if (s !== size) changeSize(s); }}
                disabled={!canEdit || !!boundMatch} title={boundMatch ? "賽制跟著綁定的比賽，不能單獨改" : undefined}>{s} 人制</button>
            ))}
          </div>
        </div>
        {canEdit && boundMatch && <p className="faint" style={{ margin: 0, fontSize: 13 }}>賽制跟著這場比賽（{boundMatch.size} 人制），要改的話：把上面改成「不綁定」，或去比賽詳情改賽制。</p>}

        <div className="turf-say" role="status">
          <span>{state}{state && dirty && <button type="button" className="say-btn" onClick={() => guarded.run(() => (currentRow ? loadRow(currentRow) : freshLineup()))}>重新開始</button>}{state && warn ? "・" : ""}<span className={away.length || empty ? "accent" : "faint"}>{warn}</span></span>
          {!canEdit ? <span className="faint">{v.archived ? "舊賽季只能看。" : "這是別人的陣容，你只能看。"}</span>
            : pickedMan ? <span className="key-row"><span>已選 {pickedMan.name}，點要換的人</span><span><i className="good" />擅長</span><span><i />還可以</span><span><i className="bad" />不擅長</span></span>
            : <span className="faint">拖到另一個人身上換位置，或點兩個人。</span>}
        </div>

        <Pitch formation={formation} men={men} picked={picked} editable={canEdit} onTap={tap} onSwap={swap} fitOf={fitOf} onLift={(k) => { setLift(k); if (k) setPicked(null); }}
          menu={menu} label={`${formation.name} 陣容圖，最後面是場邊的替補`} />
      </div>

      {canEdit && currentId && currentRow && (
        <div className="acts">
          <ConfirmButton icon="trash" label="刪除這組陣容" title="刪除這組陣容？" confirm="刪除" onConfirm={remove}
            detail={<>{currentRow.name || "（未命名）"}・{currentRow.size} 人制 {currentRow.formation}{currentRow.kind === "official" ? "・正式陣容，全隊都會看不到" : "・草稿"}。{currentRow.share_token ? "分享連結也會失效。" : ""}刪掉就救不回來。</>} />
        </div>
      )}

      {choosingSlot && (
        <Pop onClose={() => setChoosing(null)} labelledBy="pick-title" width={460}>
          {(close) => {
            const now = picks[choosingSlot.code];
            return (
              <div className="stack" style={{ gap: 12 }}>
                <h2 id="pick-title" style={{ margin: 0, fontSize: 20 }}>誰踢 {choosingSlot.code}？</h2>
                <p className="faint" style={{ margin: 0, fontSize: 14 }}>場邊的人在前面，最適合的排最上面。</p>
                <div className="sub-list">
                  {candidates(attendingPlayers, choosingSlot, LINEUP_RULES).filter((c) => c.id !== now)
                    .sort((a, b) => Number(slotOf.has(a.id)) - Number(slotOf.has(b.id))).map((c) => {
                    const from = slotOf.get(c.id), stuck = !!from && locked.has(from);
                    return (
                      <button key={c.id} type="button" className="sub-row" disabled={stuck}
                        onClick={() => close(() => { setPicks((p) => assign(p, choosingSlot.code, c.id).picks); say(from ? "已換位置" : `${c.name} 上場`); })}>
                        <span>{byId.get(c.id)?.jersey_number ? `${byId.get(c.id)?.jersey_number} ` : ""}{c.name}<small>{reason(c)}</small></span>
                        <span className="faint">{stuck ? "已鎖定" : from ? `跟 ${from} 互換` : "場邊"}</span>
                      </button>
                    );
                  })}
                </div>
                {!attendingPlayers.length && <p className="status">名單上沒有人會來。</p>}
                <button type="button" className="btn btn-line" onClick={() => close()}>取消</button>
              </div>
            );
          }}
        </Pop>
      )}
      {sharing && currentRow && (
        <LineupShare row={currentRow} printed={printed} formation={formation} from={sharing} onClose={() => setSharing(null)} onChanged={reload} />
      )}
    </section>
  );
}
