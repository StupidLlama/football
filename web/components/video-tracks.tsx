"use client";
// v3.1 比賽頁的「追蹤編號」；v3.1.1 改成修正工具：
// - 依球員分組（同一人可以有好幾個編號），沒對應的放最下面
// - 勾好幾個編號 →「都是 某某」一次對應
// - AI 沒把握的地方變成問題：「編號 b 是不是編號 a？」「擦身而過之後有沒有換人？」
// - 上面顯示「還要修幾次」。沒有畫面截圖：時間＋畫面位置讓球隊管理員自己對照影片。
// v3.1.2：小圖（只有球隊管理員）、「可能不是場上球員」分開列、放大小圖時可以把一個編號從某一秒切成兩個。
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { answerVideoHint, assignVideoTracks, getVideoHints, getVideoThumbs, getVideoTracks, moveVideoTracks, setVideoSide, splitVideoTrack } from "@/lib/api";
import { differentShirts, teamShirt, type Pixels } from "@/lib/shirt";
import { useTeamView } from "@/lib/team";
import type { Shirts } from "@/lib/team-color";
import {
  clock, confidenceText, crossingPlan, fixesLeft, groupTracks, hintQuestions, parseClock, questionId, questionLooks, screenArea, splitGuess, splitProblem, teamSides,
  thumbSrc, thumbsByTrack, trackLine,
  type CrossQuestion, type HintQuestion, type Look, type OurSide, type SameQuestion, type VideoHint, type VideoThumb, type VideoTrack,
} from "@/lib/video";
import { Kpi, useToast } from "./ui";

/** 小圖 → 像素（給 lib/shirt.ts 算顏色）。圖是我們自己的 base64，不會有跨網站的問題。 */
async function pixelsOf(src: string): Promise<Pixels | null> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  } catch { return null; }
}

/** v3.5：兩邊球衣明顯不同色的題目（紅衣和藍衣）不用問。 */
function useClashes(hints: VideoHint[], pics: Map<number, VideoThumb[]>) {
  const [clashes, setClashes] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true;
    const of = async (no: number) => (await Promise.all((pics.get(no) ?? []).map((t) => thumbSrc(t.jpeg)).filter((x): x is string => Boolean(x)).map(pixelsOf))).filter((p): p is Pixels => p !== null);
    void Promise.all(hints.filter((h) => !h.answer).map(async (h) => (differentShirts(await of(h.a_no), await of(h.b_no)) ? h.id : null)))
      .then((ids) => { if (alive) setClashes(new Set(ids.filter((x): x is string => x !== null))); });
    return () => { alive = false; };
  }, [hints, pics]);
  return clashes;
}

/** v3.2：兩隊球衣的顏色，用小圖裡的草地扣掉光線。還沒算好、小圖過期時是空的，畫面先用原本的平均。 */
function useTeamShirts(sides: ReturnType<typeof teamSides>, pics: Map<number, VideoThumb[]>) {
  const [shirts, setShirts] = useState<Shirts>({});
  useEffect(() => {
    let alive = true;      // 算好之前先留著上一次的：改一個編號，球場圖的圓圈才不會閃一下
    void Promise.all((sides ?? []).map(async (s) => {
      const srcs = s.numbers.flatMap((no) => pics.get(no) ?? []).map((t) => thumbSrc(t.jpeg)).filter((x): x is string => Boolean(x));
      const px = (await Promise.all(srcs.map(pixelsOf))).filter((p): p is Pixels => p !== null);
      return [s.side, teamShirt(px)] as const;
    })).then((out) => { if (alive) setShirts(Object.fromEntries(out)); });
    return () => { alive = false; };
  }, [sides, pics]);
  return shirts;
}

export function VideoTracks({ videoId, ourSide, onState, refresh = 0, ask, onAsk, onLook, slot, backs, noAsk }: {
  /** v3.5：這些編號的「是不是同一人」不用問 */
  noAsk: Set<number>;
  /** v3.4：讀得到背號的編號，先寫背號 */
  backs: Map<number, number>;
  videoId: string; ourSide: OurSide | null;
  /** v3.2（v3.3 加球衣顏色）：編號、對應或「哪一隊是我們」一改就告訴上層（即時球場圖要用） */
  onState?: (tracks: VideoTrack[], our: OurSide | null, shirts: Shirts, questions: HintQuestion[]) => void;
  /** v3.2：數字一變就重讀編號（球場圖把場邊的人移走之後） */
  refresh?: number;
  /** v3.4：問球隊管理員時跳到影片上（Evan 2026-12-29）。ask = 正在影片旁邊問的那一題，slot = 影片旁邊放問題的地方（影片還沒打開是 null） */
  ask: string | null; onAsk: (id: string | null) => void; onLook: (look: Look) => void; slot: HTMLElement | null;
}) {
  const v = useTeamView();
  const say = useToast();
  const [tracks, setTracks] = useState<VideoTrack[] | null>(null);
  const [hints, setHints] = useState<VideoHint[]>([]);
  const [thumbs, setThumbs] = useState<VideoThumb[]>([]);
  const [zoom, setZoom] = useState<number | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [our, setOur] = useState(ourSide);
  useEffect(() => { setOur(ourSide); }, [ourSide]);
  const manage = v.isCoach && !v.archived;
  const players = v.data.players;

  const [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true;
    getVideoTracks(videoId).then((t) => { if (alive) setTracks(t); }).catch(() => { if (alive) setTracks([]); });
    getVideoHints(videoId).then((h) => { if (alive) setHints(h); }).catch(() => { if (alive) setHints([]); });
    getVideoThumbs(videoId).then((t) => { if (alive) setThumbs(t); }).catch(() => { if (alive) setThumbs([]); });
    return () => { alive = false; };
  }, [videoId, reload, refresh]);

  const pics = useMemo(() => thumbsByTrack(thumbs), [thumbs]);
  const clashes = useClashes(hints, pics);
  const questions = useMemo(() => (tracks ? hintQuestions(hints, tracks, our).filter((q) => q.kind !== "same" || !(clashes.has(q.hint.id) || noAsk.has(q.hint.a_no) || noAsk.has(q.hint.b_no))) : []), [hints, tracks, our, clashes, noAsk]);
  const sides = useMemo(() => (tracks ? teamSides(tracks, (no) => Boolean(pics.get(no)?.length)) : null), [tracks, pics]);
  const shirts = useTeamShirts(sides, pics);
  useEffect(() => { if (tracks) onState?.(tracks, our, shirts, questions); }, [tracks, our, shirts, questions, onState]);
  /** 問這一題：影片跳到那個人、暫停、把他標出來。 */
  const start = (q: HintQuestion | undefined) => { onAsk(q ? questionId(q) : null); if (q) onLook(questionLooks(q)[0]); };
  const asking = questions.findIndex((q) => questionId(q) === ask), next = useRef(0);
  useEffect(() => {
    if (ask === null) return;
    if (asking >= 0) { next.current = asking; return; }
    start(questions[next.current] ?? questions[0]);      // 剛剛那題答完了，直接看下一題
  });
  if (!tracks || tracks.length === 0) return null;

  const nameOf = (id: string | null) => {
    const p = players.find((x) => x.id === id);
    return p ? `${p.jersey_number ? `#${p.jersey_number} ` : ""}${p.name}` : "還沒對應";
  };
  const { groups, unmatched, others, opponents } = groupTracks(tracks, players.map((p) => p.id), our);
  const left = fixesLeft(tracks, questions, our);
  const known = our === "A" || our === "B";
  const ourInfo = sides?.find((s) => s.side === our);
  const theirs = our === "A" ? "B" : "A";

  /** 對應好幾個編號；成功就更新畫面。 */
  const assign = async (ids: string[], player: string | null): Promise<boolean> => {
    if (ids.length === 0) return true;
    const r = await assignVideoTracks(ids, player);
    if (r.status !== "ok") { say(r.detail ?? "對應失敗"); return false; }
    setTracks((ts) => ts && ts.map((x) => (ids.includes(x.id) ? { ...x, player_id: player } : x)));
    return true;
  };
  const answer = async (hs: VideoHint[], a: "yes" | "no") => {
    for (const h of hs) {
      const r = await answerVideoHint(h.id, a);
      if (r.status !== "ok") { say(r.detail ?? "回答失敗"); return; }
    }
    const ids = hs.map((h) => h.id);
    setHints((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, answer: a } : x)));
  };
  const run = async (f: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await f(); } finally { setBusy(false); }
  };

  /** 切開成功：重新讀編號和小圖（新編號、小圖換到新編號）。 */
  const split = (t: VideoTrack, at: number) => run(async () => {
    const r = await splitVideoTrack(t.id, at);
    if (r.status !== "ok") { say(r.detail ?? "切不開"); return; }
    say(`切好了：${clock(at)} 之後是編號 ${r.track_no}`);
    setZoom(null);
    setReload((n) => n + 1);
  });

  const toggle = (id: string) => setPicked((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  /** 選哪一隊是我們：只改這支影片，選錯可以改。 */
  const chooseSide = (side: OurSide | null) => run(async () => {
    const r = await setVideoSide(videoId, side);
    if (r.status !== "ok") { say(r.detail ?? "存不起來"); return; }
    setOur(side);
    setPicked(new Set());
    void v.reload();
  });
  const bulk = () => run(async () => {
    const to = MOVES[target];
    if (to) {      // 不是選球員，是把編號換隊
      const side = to === "ours" ? (our as "A" | "B") : to === "theirs" ? theirs : "other";
      const r = await moveVideoTracks([...picked], side);
      if (r.status !== "ok") { say(r.detail ?? "移不過去"); return; }
      setPicked(new Set());
      setTarget("");
      setReload((n) => n + 1);
      return;
    }
    if (await assign([...picked], target || null)) { setPicked(new Set()); setTarget(""); }
  });

  const playerSelect = (value: string, onChange: (id: string) => void, label: string, empty = "選球員", more?: ReactNode) => (
    <select className="field" style={{ width: "auto", maxWidth: 200 }} value={value} aria-label={label}
            onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {players.map((p) => <option key={p.id} value={p.id}>{nameOf(p.id)}</option>)}
      {more}
    </select>
  );

  const row = (t: VideoTrack) => (
    <li key={t.id}>
      {manage && (
        <input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)}
               aria-label={`選編號 ${t.track_no}`} style={{ width: 18, height: 18 }} />
      )}
      <span className="swatch" style={{ background: t.color ?? "transparent" }} aria-hidden />
      <span className="num" style={{ fontWeight: 600, minWidth: 48 }}>{backs.has(t.track_no) && !t.player_id && <><b>#{backs.get(t.track_no)}</b> · </>}編號 {t.track_no}</span>
      <ThumbStrip list={pics.get(t.track_no)} no={t.track_no} onOpen={setZoom} />
      <span className="muted" style={{ fontSize: 13, flex: 1, minWidth: 0 }}>{trackLine(t, our)}</span>
      {manage && slot && <button type="button" className="btn btn-line btn-sm" onClick={() => { onAsk(null); onLook({ no: t.track_no, name: true }); }}>到影片上看</button>}
    </li>
  );

  const answers = (q: HintQuestion) => (q.kind === "same"
              ? <SameRow key={q.hint.id} q={q} see={slot && questionId(q) !== ask ? () => start(q) : undefined} nameOf={nameOf} pics={pics} onOpen={setZoom} playerSelect={playerSelect} busy={busy}
                         onYes={(player) => run(async () => {
                           if (player && !(await assign([q.a, q.b].filter((t) => !t.player_id).map((t) => t.id), player))) return;
                           await answer([q.hint], "yes");
                         })}
                         onNo={(pa, pb) => run(async () => {
                           if (pa && !(await assign([q.a.id], pa))) return;
                           if (pb && !(await assign([q.b.id], pb))) return;
                           await answer([q.hint], "no");
                         })} />
              : <CrossRow key={q.hints[0].id} q={q} onName={slot ? (no) => { onAsk(null); onLook({ no, name: true }); } : undefined} see={slot && questionId(q) !== ask ? () => start(q) : undefined} nameOf={nameOf} pics={pics} onOpen={setZoom} busy={busy}
                          onPick={(swapped) => run(async () => {
                            const plan = crossingPlan(q, swapped);
                            for (const p of plan) if (!(await assign([p.track], p.player))) return;
                            await answer(q.hints, swapped ? "no" : "yes");
                          })} />);
  const open = slot && asking >= 0 ? questions[asking] : null;

  return (
    <div className="stack" style={{ gap: 10 }}>
      {open && slot && createPortal(
        <div className="stack" style={{ gap: 6 }}>
          <div className="ask-head">
            <span className="chips" style={{ gap: 4 }}>{questionLooks(open).reverse().map((x) => <button key={x.no} type="button" className="btn btn-line btn-sm" onClick={() => onLook(x)}>{x.say} {x.no}</button>)}</span>
            <button type="button" className="btn btn-text btn-sm" onClick={() => start(questions[(asking + 1) % questions.length])}>下一題</button>
          </div>
          <ul className="track-list">{answers(open)}</ul>
        </div>, slot)}
      <ThumbZoom no={zoom} list={zoom === null ? undefined : pics.get(zoom)} onClose={() => setZoom(null)}
                 track={manage ? tracks.find((t) => t.track_no === zoom) : undefined} busy={busy} onSplit={split} />
      <p style={{ margin: 0, fontWeight: 700 }}>追蹤編號</p>
      <div className="kpis">
        <Kpi label="對應好的球員" value={<span className="num">{groups.length}</span>} sub={`${groups.reduce((n, g) => n + g.tracks.length, 0)} 個編號`} />
        <Kpi label="還沒對應" value={<span className="num">{left.unassigned}</span>} sub={known ? `對手 ${opponents.length} 個不用對應` : others.length ? `另外 ${others.length} 個可能不是場上球員` : "裁判、對手不用選"} />
        {manage && <Kpi label="要確認的問題" value={<span className="num">{left.questions}</span>} sub="AI 沒把握的地方" />}
      </div>

      {manage && sides && our === null && (
        <div className="stack" style={{ gap: 8 }}>
          <p id="our-side-h" style={{ margin: 0, fontWeight: 600 }}>哪一隊是我們？</p>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>AI 用球衣顏色分成兩隊。選好之後，對手會收起來，不用對應。</p>
          <div className="side-pick" role="group" aria-labelledby="our-side-h">
            {sides.map((s) => (
              <button key={s.side} type="button" disabled={busy} onClick={() => { void chooseSide(s.side); }}>
                <span className="side-name"><span className="swatch swatch-team" style={{ background: shirts[s.side] ?? s.color ?? "transparent" }} aria-hidden />這隊是我們</span>
                <span className="side-pics" aria-hidden>
                  {s.examples.map((no) => {
                    const src = thumbSrc(pics.get(no)![0].jpeg);
                    return src ? <img key={no} src={src} alt="" width={64} height={106} /> : null;
                  })}
                </span>
                <span className="faint">{s.side} 隊 · <span className="num">{s.count}</span> 個編號</span>
              </button>
            ))}
          </div>
          <p style={{ margin: 0 }}>
            <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { void chooseSide("unsure"); }}>分不出來，全部列出來</button>
          </p>
        </div>
      )}
      {manage && sides && our !== null && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          {known ? (
            <><span>我們是這隊</span>
              <span className="swatch swatch-team" style={{ background: (ourInfo && (shirts[ourInfo.side] ?? ourInfo.color)) ?? "transparent" }} aria-hidden />
              <span style={{ display: "inline-flex", gap: 2 }} aria-hidden>
                {ourInfo?.examples.slice(0, 3).map((no) => {
                  const src = thumbSrc(pics.get(no)![0].jpeg);
                  return src ? <img key={no} src={src} alt="" width={32} height={53} style={{ borderRadius: 4 }} /> : null;
                })}
              </span></>
          ) : <span className="muted">兩隊分不出來，全部列出來</span>}
          <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { void chooseSide(null); }}>重新選</button>
        </div>
      )}

      {opponents.length > 0 && (
        <details className="opponents">
          <summary>對手（<span className="num">{opponents.length}</span> 個編號，不用對應）</summary>
          {manage && (
            <p className="faint" style={{ margin: "2px 0 0", fontSize: 13 }}>裡面有我們的人？勾起來，直接選是哪位球員，或選「我們的人，還不知道是誰」。</p>
          )}
          <ul className="track-list">{opponents.map(row)}</ul>
        </details>
      )}

      {manage && questions.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <p style={{ margin: 0, fontWeight: 600 }}>AI 沒把握的地方</p>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>{slot ? "按「到影片上看」，影片會跳到那個人、把他標出來，在旁邊就能回答。" : "先打開上面的影片和球場圖，就能直接跳到那個人。"}答一題通常就省掉好幾次對應。</p>
          <ul className="track-list">
            {questions.slice(0, 10).map((q) => (questionId(q) === ask && slot ? <li key={questionId(q)} className="muted">正在影片旁邊問這一題</li> : answers(q)))}
          </ul>
          {questions.length > 10 && <p className="faint" style={{ margin: 0, fontSize: 13 }}>還有 {questions.length - 10} 題，答完上面的就會出現。</p>}
        </div>
      )}

      {manage && picked.size > 0 && (
        <div className="pick-bar">
          <span>選了 <span className="num">{picked.size}</span> 個編號，都是</span>
          {playerSelect(target, setTarget, "選了的編號都是哪位球員", "（清掉對應）", (
            <optgroup label="AI 分錯了">
              {known && <option value="@ours">我們的人，還不知道是誰</option>}
              {known && <option value="@theirs">對手</option>}
              <option value="@other">不是場上球員（裁判、場邊）</option>
            </optgroup>
          ))}
          <button className="btn btn-main btn-sm" disabled={busy} onClick={() => { void bulk(); }}>確定</button>
          <button className="btn btn-text btn-sm" onClick={() => setPicked(new Set())}>取消</button>
        </div>
      )}

      {groups.map((g) => (
        <div key={g.player_id} className="stack" style={{ gap: 0 }}>
          <p style={{ margin: "6px 0 0", fontWeight: 600 }}>
            {nameOf(g.player_id)}{" "}
            <span className="muted" style={{ fontWeight: 400, fontSize: 13 }}>
              {g.tracks.length} 個編號 · 看得到 {Math.round(g.seen_s / 60)} 分鐘
            </span>
          </p>
          <ul className="track-list">{g.tracks.map(row)}</ul>
        </div>
      ))}

      {unmatched.length > 0 && (
        <div className="stack" style={{ gap: 0 }}>
          <p style={{ margin: "6px 0 0", fontWeight: 600 }}>還沒對應</p>
          {manage && (
            <p className="faint" style={{ margin: "2px 0 0", fontSize: 13 }}>
              打開你的影片，跳到「出現」的時間、看畫面那個位置。同一位球員的編號可以一起勾，再選「都是 某某」。
            </p>
          )}
          <ul className="track-list">{unmatched.map(row)}</ul>
        </div>
      )}

      {others.length > 0 && (
        <div className="stack" style={{ gap: 0 }}>
          <p style={{ margin: "6px 0 0", fontWeight: 600 }}>可能不是場上球員</p>
          <p className="faint" style={{ margin: "2px 0 0", fontSize: 13 }}>
            球衣跟兩隊都不一樣：裁判、邊審、場邊的人，或穿不同顏色的守門員。AI 用猜的，是球員的話一樣可以勾起來對應。
          </p>
          <ul className="track-list">{others.map(row)}</ul>
        </div>
      )}

    </div>
  );
}

/** 「都是 …」選單裡換隊的選項（球員 id 是 uuid，不會跟 @ 開頭的撞到）。 */
const MOVES: Record<string, "ours" | "theirs" | "other" | undefined> = { "@ours": "ours", "@theirs": "theirs", "@other": "other" };

type NameOf = (id: string | null) => string;
type Pics = Map<number, VideoThumb[]>;

/** 一個編號的小圖（縮成一半大小排一排），按下去放大。沒有小圖（一般球員、超過 30 天）就什麼都不顯示。 */
function ThumbStrip({ list, no, onOpen }: { list?: VideoThumb[]; no: number; onOpen: (no: number) => void }) {
  if (!list || list.length === 0) return null;
  return (
    <button type="button" className="thumb-strip" onClick={() => onOpen(no)} aria-label={`放大編號 ${no} 的小圖`}>
      {list.map((p) => {
        const src = thumbSrc(p.jpeg);
        return src ? <img key={p.idx} src={src} alt="" width={32} height={53} /> : null;
      })}
    </button>
  );
}

/** 問題裡的兩個編號並排：「編號 18 → 編號 74」。 */
function PairPics({ a, b, pics, onOpen }: { a: number; b: number; pics: Pics; onOpen: (no: number) => void }) {
  if (!pics.get(a)?.length && !pics.get(b)?.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 6 }}>
      <span className="faint num" style={{ fontSize: 13 }}>{a}</span><ThumbStrip list={pics.get(a)} no={a} onOpen={onOpen} />
      <span className="faint" aria-hidden>→</span>
      <span className="faint num" style={{ fontSize: 13 }}>{b}</span><ThumbStrip list={pics.get(b)} no={b} onOpen={onOpen} />
    </div>
  );
}

/** 放大看：原本的大小 ×2，下面寫每張的時間。 */
function ThumbZoom({ no, list, onClose, track, busy, onSplit }: {
  no: number | null; list?: VideoThumb[]; onClose: () => void;
  track?: VideoTrack; busy: boolean; onSplit: (t: VideoTrack, at: number) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [splitting, setSplitting] = useState(false);
  const [text, setText] = useState("");
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (no !== null && !d.open) { try { d.showModal(); } catch { d.setAttribute("open", ""); } }
    if (no === null && d.open) d.close();
    setSplitting(false);
    setText("");
  }, [no]);
  const pics = list ?? [];
  const at = parseClock(text);
  const problem = track && splitting ? splitProblem(track, at) : null;
  const from = (k: number) => {
    const g = splitGuess(pics, k);
    if (g !== null) { setSplitting(true); setText(clock(g)); }
  };
  return (
    <dialog ref={ref} className="update-pop" aria-labelledby="thumb-zoom-h" onClose={onClose}>
      <h2 id="thumb-zoom-h" style={{ margin: "0 0 12px", fontSize: 22 }}>編號 {no}</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {pics.map((p, k) => {
          const src = thumbSrc(p.jpeg);
          return src ? (
            <figure key={p.idx} style={{ margin: 0, width: 128 }}>
              <img src={src} alt={`編號 ${no} 在 ${clock(p.t)}`} width={128} height={212} className="thumb-big" />
              <figcaption className="faint num" style={{ fontSize: 13 }}>{clock(p.t)}</figcaption>
              {track && k > 0 && (
                <button type="button" className="btn btn-line btn-sm btn-wide" style={{ marginTop: 6, padding: 0 }}
                  aria-label={`從 ${clock(p.t)} 這張開始是別人`} onClick={() => from(k)}>這張起是別人</button>
              )}
            </figure>
          ) : null;
        })}
      </div>
      {track && (
        splitting ? (
          <div className="stack" style={{ gap: 6, marginTop: 10 }}>
            <label htmlFor="split-at" style={{ fontWeight: 600 }}>從第幾秒開始是另一個人？</label>
            <p className="faint" style={{ margin: 0, fontSize: 13 }}>
              先填了兩張圖中間的時間；打開影片找到換人的那一刻，改成那個時間更準。之後的部分會變成新的編號。
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input id="split-at" className="field num" style={{ width: 110 }} inputMode="decimal" value={text}
                     onChange={(e) => setText(e.target.value)} placeholder="1:23" />
              <button className="btn btn-main btn-sm" disabled={busy || !!problem || at === null}
                      onClick={() => { if (at !== null) onSplit(track, at); }}>切開</button>
              <button className="btn btn-text btn-sm" onClick={() => setSplitting(false)}>取消</button>
            </div>
            {problem && <p className="faint" role="alert" style={{ margin: 0, fontSize: 13 }}>{problem}</p>}
          </div>
        ) : (
          <p style={{ margin: "10px 0 0" }}>
            <button className="btn btn-line btn-sm" onClick={() => setSplitting(true)}>這個編號其實是兩個人？</button>
          </p>
        )
      )}
      <p className="faint" style={{ fontSize: 13, margin: "10px 0 0" }}>小圖只有球隊管理員看得到，分析完 30 天後自動刪掉。</p>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn btn-line btn-sm" onClick={() => ref.current?.close()}>關閉</button>
      </div>
    </dialog>
  );
}

/** 先問「是不是同一個人」；選「是」再選是誰（可以跳過），選「不是」再分別選兩個編號是誰（不知道可以空著）。 */
function SameRow({ q, see, nameOf, pics, onOpen, playerSelect, busy, onYes, onNo }: {
  q: SameQuestion; see?: () => void; nameOf: NameOf; busy: boolean; pics: Pics; onOpen: (no: number) => void;
  playerSelect: (value: string, onChange: (id: string) => void, label: string, empty?: string) => ReactNode;
  onYes: (player: string | null) => void; onNo: (a: string | null, b: string | null) => void;
}) {
  const known = q.a.player_id ?? q.b.player_id;
  const [step, setStep] = useState<"ask" | "yes" | "no">("ask");
  const [pick, setPick] = useState("");
  const [pa, setPa] = useState(q.a.player_id ?? "");
  const [pb, setPb] = useState(q.b.player_id ?? "");
  const tag = (t: VideoTrack) => `編號 ${t.track_no}${t.player_id ? `（${nameOf(t.player_id)}）` : ""}`;
  const buttons = { display: "flex", gap: 8, flexWrap: "wrap" as const, alignItems: "center", marginTop: 8 };
  return (
    <li style={{ display: "block" }}>
      <div style={{ fontWeight: 600 }}>{tag(q.a)} 和 {tag(q.b)} 是同一個人嗎？</div>
      <PairPics a={q.a.track_no} b={q.b.track_no} pics={pics} onOpen={onOpen} />
      <div className="faint" style={{ fontSize: 13, marginTop: 2 }}>
        看影片 <span className="num">{clock(q.hint.t)}</span> 左右、畫面{screenArea(Number(q.b.x), Number(q.b.y))}：
        編號 {q.a.track_no} 跟丟之後，編號 {q.b.track_no} 出現。AI 覺得{confidenceText(Number(q.hint.score))}。
      </div>
      {step === "ask" && (
        <div style={buttons}>
          {see && <button className="btn btn-main btn-sm" onClick={see}>到影片上看</button>}
          <button className="btn btn-line btn-sm" disabled={busy}
                  onClick={() => (known ? onYes(known) : setStep("yes"))}>
            是{known ? `，都是 ${nameOf(known)}` : ""}
          </button>
          <button className="btn btn-line btn-sm" disabled={busy} onClick={() => setStep("no")}>不是</button>
        </div>
      )}
      {step === "yes" && (
        <div style={buttons}>
          <span>是哪位球員？</span>
          {playerSelect(pick, setPick, `編號 ${q.a.track_no} 和 ${q.b.track_no} 是哪位球員`)}
          <button className="btn btn-main btn-sm" disabled={busy || !pick} onClick={() => onYes(pick)}>確定</button>
          <button className="btn btn-text btn-sm" disabled={busy} onClick={() => onYes(null)}>不知道，先跳過</button>
          <button className="btn btn-text btn-sm" disabled={busy} onClick={() => setStep("ask")}>返回</button>
        </div>
      )}
      {step === "no" && (
        <div style={buttons}>
          {!q.a.player_id && <><span>編號 {q.a.track_no} 是</span>{playerSelect(pa, setPa, `編號 ${q.a.track_no} 是哪位球員`, "不知道")}</>}
          {!q.b.player_id && <><span>編號 {q.b.track_no} 是</span>{playerSelect(pb, setPb, `編號 ${q.b.track_no} 是哪位球員`, "不知道")}</>}
          <button className="btn btn-main btn-sm" disabled={busy}
                  onClick={() => onNo(q.a.player_id ? null : pa || null, q.b.player_id ? null : pb || null)}>確定</button>
          <button className="btn btn-text btn-sm" disabled={busy} onClick={() => setStep("ask")}>返回</button>
        </div>
      )}
    </li>
  );
}

function CrossRow({ q, see, onName, nameOf, pics, onOpen, busy, onPick }: {
  q: CrossQuestion; see?: () => void; onName?: (no: number) => void; nameOf: NameOf; busy: boolean; pics: Pics; onOpen: (no: number) => void; onPick: (swapped: boolean) => void;
}) {
  const ready = Boolean(q.a1.player_id && q.a2.player_id);
  const n1 = q.a1.player_id ? nameOf(q.a1.player_id) : `編號 ${q.a1.track_no}`;
  const n2 = q.a2.player_id ? nameOf(q.a2.player_id) : `編號 ${q.a2.track_no}`;
  return (
    <li style={{ display: "block" }}>
      <div>
        <span className="num" style={{ fontWeight: 600 }}>{clock(q.t)}</span>{" "}
        {n1} 和 {n2} 在畫面{screenArea(Number(q.b1.x), Number(q.b1.y))}擦身而過，之後是誰？
      </div>
      <PairPics a={q.a1.track_no} b={q.b1.track_no} pics={pics} onOpen={onOpen} />
      <PairPics a={q.a2.track_no} b={q.b2.track_no} pics={pics} onOpen={onOpen} />
      {see && <div style={{ marginTop: 6 }}><button className="btn btn-main btn-sm" onClick={see}>到影片上看</button></div>}
      {ready ? (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          <button className="btn btn-line btn-sm" disabled={busy} onClick={() => onPick(false)}>
            編號 {q.b1.track_no} = {n1}、{q.b2.track_no} = {n2}
          </button>
          <button className="btn btn-line btn-sm" disabled={busy} onClick={() => onPick(true)}>
            反過來
          </button>
        </div>
      ) : (
        <p className="faint" style={{ margin: "4px 0 0", fontSize: 13 }}>先寫好擦身而過之前的人是誰，才能回答。{onName && [q.a1, q.a2].filter((t) => !t.player_id).map((t) => <button key={t.id} type="button" className="btn btn-line btn-sm" style={{ marginLeft: 6 }} onClick={() => onName(t.track_no)}>編號 {t.track_no} 是誰？</button>)}</p>
      )}
    </li>
  );
}
