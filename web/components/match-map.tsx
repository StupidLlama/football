"use client";
// v3.2 影片＋即時球場圖：影片播到哪，球場圖就顯示那一刻每個人在哪。
// 兩個檔案（影片、.stitched.csv）只在這個瀏覽器裡打開，不上傳、不進資料庫；場地校正的點存在 localStorage。
// v3.3 直接從使用者自己的 Google Drive 讀（雲端分析完就放在那裡）；Colab 跑的或別的情況一樣可以自己選檔案。
import { IconButton } from "./icon-button";
import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type ChangeEvent, type PointerEvent, type ReactNode } from "react";
import { fanOut, ballSpots, packed, scrumNow, spread, steadyScrum, stackOf } from "@/lib/scrum";
import { assignVideoTracks, collectResult, getVideoTracks, moveVideoTracks, splitVideoTrack } from "@/lib/api";
import { ballAt, type BallAt, holdAt, lastTouches, possession, readBall, suggestEvents } from "@/lib/ball";
import { spotAt, steady } from "@/lib/covered";
import { grassGamma } from "@/lib/grass";
import { findKeepers, keeperAt } from "@/lib/keeper";
import { FORMATIONS } from "@/lib/config";
import { pairOf } from "@/lib/drive";
import { DriveError, askDrive, driveReady, freshToken, matchFiles, readResult } from "@/lib/drive-client";
import { driveVideoUrl } from "@/lib/drive-video";
import { camAt, camPath, panOf, WIDE } from "@/lib/follow-cam";
import { gapOf, toPlayed, toResult } from "@/lib/film-time";
import { findSides, STEP, type Spot } from "@/lib/heatmap";
import { dotsAt, dropFurniture, furnitureNumbers, lostSpots, matchRate, footAt, PathReader, pathTeams, recent, sideRoles, smoothLine, splitNumber, type Dot, type Path, type Team } from "@/lib/livemap";
import { CODES, findRoles, isOfficial, OFFICIAL, PLAYER, readMarks, sidesFromKeepers, type Chosen, type Marks } from "@/lib/match-roles";
import { justReached, nextUnsure, stillNear, unsureSpots, type Unsure } from "@/lib/unsure";
import { readNumber, shirtNumbers, trackName } from "@/lib/shirt-number";
import { clearMoment, doubles, nearMoment, toName } from "@/lib/naming";
import { calibrate, FULL_SIZE, gridLines, toFrame, toPitch, type Click, type Size, type XY } from "@/lib/pitch";
import { findReferee, refereeAt, refereePlan, sideOf, type RefPlan } from "@/lib/referee";
import { findExtras, findFlips, findStill } from "@/lib/squads";
import { findStops, STOP_TEXT, stopAt } from "@/lib/stoppage";
import { useTeamView } from "@/lib/team";
import { teamPaints, type Shirts } from "@/lib/team-color";
import { clock, isOpponent, maySaveStill, noResultText, notPlayer, type HintQuestion, type Look, type MatchVideo, type OurSide, type VideoTrack } from "@/lib/video";
import { bodyOutline, CloseView, Divider } from "./film-tools";
import { HeatMap, type Person } from "./heat-map";
import { keyOf, MatchEvents, useAnswers } from "./match-events";
import { FadingTrail, LivePitch, type PassLine } from "./live-pitch";
import { ScoreBug } from "./turf";
import { PlayBar } from "./play-bar";
import { PitchPoints } from "./pitch-points";
import { useToast } from "./ui";
import { CloseUp, PlayerChoices } from "./who-is-this";
import { Glide } from "./glide";

/** 一般影片（16:9）和球場圖左右排：影片佔幾成寬（%）。全景影片一律佔滿最上面一整排。 */
const SPLIT = [40, 72] as const, USUAL = 64;

/** 格線（對齊禁區、球門區）照鏡頭畫回影片上。 */
function gridOnFrame(fit: NonNullable<ReturnType<typeof calibrate>>, H: number): string {
  return gridLines(fit.camera.size).map((line) => {
    let d = "", pen = false;
    for (const [x, y] of line) { const f = toFrame(fit.camera, x, y), ok = f !== null && Math.abs(f[0] - 0.5) < 0.6 && Math.abs(f[1] - 0.5) < 0.8; if (f && ok) d += `${pen ? "L" : "M"}${(f[0] * 1000).toFixed(1)} ${(f[1] * H).toFixed(1)}`; pen = ok; }
    return d;
  }).join("");
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const SWAP: Partial<Record<Team, Team>> = { ours: "theirs", theirs: "ours", A: "B", B: "A" };

type Clip = { url: string; name: string; key: string; drive?: boolean };

/** 記住這支影片點過的點（同一個檔名＋大小就是同一支）。 */
function loadPoints(key: string): { clicks: Click[]; size: Size } | null {
  try {
    const d = JSON.parse(localStorage.getItem(`fap.pitch.${key}`) ?? "null");
    const ok = Array.isArray(d?.clicks) && d.clicks.every((c: Click) => typeof c.id === "string" && Number.isFinite(c.u) && Number.isFinite(c.v));
    return ok && Number.isFinite(d.size?.length) && Number.isFinite(d.size?.width) ? d : null;
  } catch { return null; }
}

/** 可以從 Drive 直接打開時，自己選檔案收在下面。 */
function Pick({ fold, children }: { fold: boolean; children: ReactNode }) {
  if (!fold) return <>{children}</>;
  return (
    <details>
      <summary className="faint" style={{ cursor: "pointer", fontSize: 14 }}>自己選電腦裡的檔案</summary>
      <div className="stack" style={{ gap: 6, marginTop: 8 }}>{children}</div>
    </details>
  );
}

export function MatchMap({ matchId, run, tracks, our, shirts, questions, ask, onAsk, look, setSlot, onMoved, onNumbers, onNoAsk }: { onNoAsk: (nos: Set<number>) => void; onNumbers: (backs: Map<number, number>) => void;  matchId: string; run: MatchVideo; tracks: VideoTrack[]; questions: HintQuestion[]; our: OurSide | null; shirts: Shirts; ask: string | null; onAsk: (id: string | null) => void; look: Look | null; setSlot: (el: HTMLElement | null) => void; onMoved: () => void }) {
  const { id: videoId, file_name: fileName } = run;
  const { data, isCoach, archived } = useTeamView();
  const say = useToast();
  const paints = useMemo(() => teamPaints(shirts, our), [shirts, our]);      // 圓圈用球衣的顏色
  const [busy, setBusy] = useState(false);
  const [clip, setClip] = useState<Clip | null>(null);
  const [paths, setPaths] = useState<Path[] | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [aspect, setAspect] = useState(0);
  const [clicks, setClicksRaw] = useState<Click[]>([]);
  const [size, setSizeRaw] = useState<Size>(FULL_SIZE);
  const [marking, setMarking] = useState(true);
  const [sorting, setSorting] = useState(false);     // 整場比賽要算幾秒鐘：先把「整理中」畫出來再開始算
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tags, setTags] = useState(true);
  const [passesOn, setPassesOn] = useState(true);
  const [solid, setSolid] = useState(false);         // 球場圖放斜、球浮起來（3D）
  const [grid, setGrid] = useState(true);            // 對齊禁區、球門區的格線（球場圖和影片上）
  const [lens, setLens] = useState(false);           // 放大鏡：滑鼠指哪裡，特寫就放大哪裡
  const [aim, setAim] = useState({ u: 0.5, v: 0.5 });
  const [skipStops, setSkipStops] = useState(true);  // 比賽暫停的時間：播放時跳過，也不算進分析
  const [swapped, setSwapped] = useState(false);     // 球場圖和影片換位置、換大小（Evan 2026-12-29）
  const [two, setTwo] = useState(false);             // 旁邊放得下兩格特寫（球、球員）
  const [low, setLow] = useState(false);             // 特寫放在下面一整排
  const [pan, setPan] = useState<number | null>(null);      // 自己拖到哪（0 = 最左、1 = 最右）；null = 跟著比賽
  const [menu, setMenu] = useState(false);           // 球場圖旁邊的選單，按了才打開
  const [picked, setFilm] = useState<number | null>(null);     // 自己拉過分隔線才有
  const [room, setRoom] = useState({ w: 0, h: 0 });
  // 平常：影片盡量大，但整排剛好放進一個畫面
  const film = picked ?? Math.min(USUAL, Math.max(SPLIT[0], room.w ? ((room.h - 80) * WIDE * 100) / room.w : USUAL));
  const [full, setFull] = useState(false);           // 蓋滿整個視窗
  const [heat, setHeat] = useState(false);           // 球場圖那一格：即時位置，還是熱區圖
  const [selected, setSelected] = useState<number | null>(null);
  const [naming, setNaming] = useState(false);       // 正在問「這是誰」：選球員的地方搬到影片旁邊
  const [stack, setStack] = useState<number[]>([]);      // 球場圖上攤開的那一疊人
  const [loading, setLoading] = useState(false);     // 播到還沒讀到的地方（從 Drive 播、網路太慢）
  const [tick, setTick] = useState(0);               // 影片畫面真的換好了（跳時間之後）：放大畫面要重畫
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [spotNames, setSpotNames] = useState(true);  // 圓圈裡寫位置（ST、CM…），還是號碼
  const [marks, setMarks] = useState<Marks>({});     // 手動標的位置、裁判：只存在這個瀏覽器
  const [chosen, setChosen] = useState<Chosen>({});  // 自己選的陣型
  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  // 影片開頭的空白幾秒（lib/film-time.ts）。這個檔案裡的 time、length 都是分析時間，只有跟 <video> 說話時才換算
  const gap = useRef(0), measured = useRef(false);

  useEffect(() => () => { if (clip && !clip.drive) URL.revokeObjectURL(clip.url); }, [clip]);

  useEffect(() => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(`fap.roles.${videoId}`); } catch { /* 無痕模式 */ }
    const old = readMarks(raw);
    setMarks(old.marks); setChosen(old.chosen);
  }, [videoId]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem("fap.film") ?? "null")?.side;
      if (Number.isFinite(v) && v >= SPLIT[0] && v <= SPLIT[1]) setFilm(v);
    } catch { /* 無痕模式，或存壞了：用平常的大小 */ }
  }, []);
  // 開著放大鏡：在哪裡點一下都會關掉（Evan 12-29）；特寫的 −、+ 和放大鏡按鈕自己不算，鍵盤（detail 0）也不算
  useEffect(() => {
    if (!lens) return;
    const off = (e: MouseEvent) => {
      const on = e.target as Element;
      if (e.detail === 0 || on.closest('[data-i="zoom"], .view-keys')) return;
      if (on.closest(".frame-pad")) e.stopPropagation();       // 點影片只關放大鏡，不要順便播放
      setLens(false);
    };
    document.addEventListener("click", off, true);
    return () => document.removeEventListener("click", off, true);
  }, [lens]);
  const saveMarks = (m: Marks, c: Chosen) => {
    setMarks(m); setChosen(c);
    try { localStorage.setItem(`fap.roles.${videoId}`, JSON.stringify({ marks: m, chosen: c })); } catch { /* 無痕模式：這次用得到，下次要重標 */ }
  };

  const save = (c: Click[], s: Size) => {
    if (clip) try { localStorage.setItem(`fap.pitch.${clip.key}`, JSON.stringify({ clicks: c, size: s })); } catch { /* 無痕模式：這次用得到，下次要重點 */ }
  };
  const setClicks = (c: Click[]) => { setClicksRaw(c); save(c, size); };
  const setSize = (s: Size) => { setSizeRaw(s); save(clicks, s); };

  const openFilm = (url: string, name: string, bytes: number, drive = false) => {
    const key = `${name}.${bytes}`, old = loadPoints(key);
    setClip({ url, name, key, drive });
    gap.current = 0; measured.current = false;
    setAspect(0); setTime(0); setPlaying(false); setSelected(null);
    setClicksRaw(old?.clicks ?? []); setSizeRaw(old?.size ?? FULL_SIZE); setMarking(!old || old.clicks.length < 6);
  };
  const [poles, setPoles] = useState<number[]>([]);
  const readPaths = async (stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<Path[]> => {
    const reader = new PathReader(), text = stream.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) { const { done, value } = await text.read(); if (done) break; reader.push(value); }
    const raw = reader.done(), got = dropFurniture(raw);
    setPoles(furnitureNumbers(raw, got));
    if (got.length === 0) throw new Error("not-tracks");
    return got;
  };

  // ---------- 從自己的 Google Drive 打開 ----------
  const [opening, setOpening] = useState("");          // 現在做到哪（空的 = 沒有在開）
  const [expired, setExpired] = useState(false);       // 看到一半 Google 的允許過期（1 小時）
  const fromDrive = driveReady() && isCoach && !archived;
  const began = useRef(false);
  const alive = useRef(true);                          // 離開這一頁就不要再等
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const openDrive = async () => {
    began.current = true;
    setProblem(""); setOpening("等 Google 的允許…");
    try {
      const { token } = await askDrive(new AbortController().signal);      // 要在按下按鈕後馬上開視窗；還沒過期就不會跳
      setOpening("在你的 Drive 找影片…");
      let pair = pairOf(await matchFiles(token, matchId), videoId);
      if (!pair) throw new DriveError("你的 Google Drive 裡沒有這場的影片。可能是別的帳號或別的球隊管理員上傳的。");
      if (!pair.result) {      // 跑完時允許已經過期：結果還在雲端等
        // 雲端才有結果可以拿。剛完成的話，雲端可能還在存檔：每 5 秒看一次，最多等 2 分鐘
        const until = Date.now() + (maySaveStill(run) ? 120_000 : 0);
        for (let n = 0; run.runner === "cloud"; n++) {
          setOpening("把分析結果放進你的 Drive…");
          if (n % 4 === 0) await collectResult(matchId, videoId, pair.video.id, token);
          pair = pairOf(await matchFiles(token, matchId), videoId) ?? pair;
          if (pair.result || !alive.current || Date.now() >= until) break;
          await new Promise((ok) => setTimeout(ok, 5000));
        }
        if (!alive.current) return;
      }
      if (!pair.result) throw new DriveError(noResultText(run.runner));
      setOpening("讀追蹤結果…");
      const [url, got] = await Promise.all([driveVideoUrl(pair.video), readResult(token, pair.result.id).then(readPaths)]);
      setPaths(got);
      openFilm(url, pair.video.name, Number(pair.video.size), true);
    } catch (e) { setProblem(e instanceof DriveError ? e.message : "打不開，請再試一次。"); }
    setOpening("");
  };
  const goOn = async () => {
    try { await askDrive(new AbortController().signal); } catch (e) { setProblem(e instanceof DriveError ? e.message : "沒有成功，請再試一次。"); return; }
    setExpired(false); setProblem("");
    video.current?.load();      // 讀到影片資訊之後會回到剛剛的時間（onLoadedMetadata）
  };
  // 剛剛上傳、允許還有效：分析好了就自己打開，不用按
  useEffect(() => {
    if (!began.current && fromDrive && freshToken()) void openDrive();
  });

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    setProblem("");
    const csv = files.find((f) => /\.csv$/i.test(f.name)), film = files.find((f) => !/\.csv$/i.test(f.name));
    if (film) openFilm(URL.createObjectURL(film), film.name, film.size);
    if (csv) {
      setPaths(null); setReading(csv.name);
      try { setPaths(await readPaths(csv.stream())); } catch { setProblem(`「${csv.name}」不是追蹤結果。要選 Colab 存在影片旁邊、檔名結尾是 .stitched.csv 的檔`); }
      setReading(null);
    }
  };

  // 影片每換一格就更新時間（requestVideoFrameCallback = 畫面真的換了才叫；沒有的瀏覽器用 rAF）
  useEffect(() => {
    const el = video.current;
    if (!el || !playing) return;
    let id = 0, on = true;
    const rvfc = "requestVideoFrameCallback" in el;
    const tick = (_: number, meta?: { mediaTime: number }) => {
      if (!on) return;
      setTime(toResult(meta?.mediaTime ?? el.currentTime, gap.current));
      id = rvfc ? el.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };
    id = rvfc ? el.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    // 有的電腦播 4K 時解碼會自己停住（下一段明明已經讀到了）：3 秒沒前進就往前跳一格，讓它重新開始（Evan 2026-12-29：卡在 0:09）
    let at = -1, still = 0;
    const nudge = setInterval(() => {
      const now = el.currentTime, ready = Array.from({ length: el.buffered.length }, (_, i) => i).some((i) => el.buffered.start(i) <= now && el.buffered.end(i) > now + 1);
      still = now === at && ready && !el.paused ? still + 1 : 0;
      at = now;
      if (still >= 3) { still = 0; el.currentTime = now + 0.05; }
    }, 1000);
    return () => { on = false; clearInterval(nudge); if (rvfc) el.cancelVideoFrameCallback(id); else cancelAnimationFrame(id); };
  }, [playing, clip]);

  /** 剛打開、還沒跳過時間：第一格畫面在第幾秒 = 開頭的空白。校正和看圖切換時 <video> 會重建，量過就不再量。 */
  const measure = (el: HTMLVideoElement) => {
    if (measured.current || time > 0 || !("requestVideoFrameCallback" in el)) return;
    let moved = false;
    el.addEventListener("seeking", () => { moved = true; }, { once: true });
    el.requestVideoFrameCallback((_, meta) => {
      if (moved || measured.current) return;
      measured.current = true;
      gap.current = gapOf(meta.mediaTime);
      if (gap.current) { setLength(toResult(el.duration || 0, gap.current)); setTime(toResult(el.currentTime, gap.current)); }
    });
  };

  const fit = useMemo(() => (aspect ? calibrate(clicks, aspect, size) : null), [clicks, aspect, size]);
  const rate = useMemo(() => (paths ? matchRate(paths, tracks) : 1), [paths, tracks]);
  // 寫名字不會改變誰站在哪、誰是裁判：下面幾個整場的計算（一場要好幾秒）只有隊伍、角色、切開的地方變了才重算
  const shape = tracks.map((t) => [t.track_no, t.team_side, t.role, t.split_from, t.split_at].join()).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const basis = useMemo(() => tracks, [shape]);
  // 看球場位置猜的：一直在邊線或場外的編號。對應過球員的不動
  const sides = useMemo(() => (paths && fit && !marking && rate >= 0.5 ? sideRoles(paths, fit.camera, basis) : null), [paths, fit, marking, rate, basis]);
  // 扣掉場邊的人，場內穿得跟兩隊都不一樣的那一個 = 主審（一段一段，追蹤編號會換）
  const refs = useMemo(() => (sides && paths && fit ? findReferee(paths, fit.camera, basis, sides) : []), [sides, paths, fit, basis]);
  // 手動標的裡會改變「誰是裁判、誰是球員」的那些（只改位置的不算）：整場的計算只有這些變了才重算
  const refNos = useMemo(() => new Set(refs.map((x) => x.no)), [refs]);
  const dutyKey = Object.entries(marks).flatMap(([no, c]) => (isOfficial(c) || c === "GK" ? [`${no}:${c}`] : sides?.has(Number(no)) || refNos.has(Number(no)) ? [`${no}:P`] : [])).join();
  const duty = useMemo<Marks>(() => Object.fromEntries(dutyKey.split(",").filter(Boolean).map((x) => x.split(":"))), [dutyKey]);
  // 場邊的人裡，寫過名字的還是算球員
  const nameKey = tracks.filter((t) => t.player_id && sides?.has(t.track_no)).map((t) => t.track_no).join();
  const teamOf = useMemo(() => {
    if (!paths) return null;
    const base = pathTeams(paths, tracks, our), named = new Set(tracks.filter((t) => t.player_id).map((t) => t.track_no));
    return (p: Path, t: number) => { const no = splitNumber(p.no, t, tracks); return isOfficial(duty[no]) || (sides?.has(no) && !named.has(no) && !duty[no]) ? "other" : base(p, t); };
  }, [paths, tracks, our, sides, duty]);
  const plan = useMemo<RefPlan>(() => (refs.length && paths ? refereePlan(refs, paths, tracks) : { whole: [], cuts: [] }), [refs, paths, tracks]);
  const wrong = tracks.filter((t) => !t.player_id && !notPlayer(t) && (marks[t.track_no] ? isOfficial(marks[t.track_no]) : sides?.has(t.track_no) || plan.whole.includes(t)));
  const live = Boolean(clip && paths && aspect && fit && !marking);
  // 三個框的大小只看視窗多大（和分隔線拉到哪），播放時不會變。左邊影片、右上球場圖、右下特寫；右下太矮就把特寫放到下面一整排
  useEffect(() => {
    const el = stage.current;
    if (!live || !el) return;
    const measureRoom = () => {
      const w = el.clientWidth, left = (w * film) / 100;
      setRoom((was) => (was.w === w && was.h === window.innerHeight ? was : { w, h: window.innerHeight }));
      setTwo(w >= 640);
      setLow(left / Math.min(aspect, WIDE) + 52 - ((w - left - 22) * (size.width + 10)) / (size.length + 10) < 130);
    };
    const look = new ResizeObserver(measureRoom);
    look.observe(el);
    window.addEventListener("resize", measureRoom);
    return () => { look.disconnect(); window.removeEventListener("resize", measureRoom); };
  }, [live, aspect, size, film]);
  // ---- 蓋滿視窗（Evan 2026-12-29）：按了放大才蓋滿；平常留在頁面裡，側邊欄和下面的東西都看得到。不用瀏覽器的全螢幕 ----
  useEffect(() => {
    if (!live) setFull(false);
  }, [live]);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", key);
    return () => { document.body.style.overflow = old; document.removeEventListener("keydown", key); stage.current?.scrollIntoView({ block: "nearest", behavior: "auto" }); };
  }, [full]);
  // 開始看球場圖時捲到剛好：影片和球場圖一起在畫面裡
  useEffect(() => { if (live) stage.current?.scrollIntoView({ block: "nearest", behavior: "auto" }); }, [live]);
  // 手動標的主審在場上的那幾秒：這時候自動找到的主審就不算（主審只有一個）
  const told = useMemo(() => {
    const secs = new Set<number>();
    if (Object.values(duty).includes("R")) for (const p of paths ?? []) if (!p.ball) for (const t of p.t) if (!secs.has(Math.round(t)) && duty[splitNumber(p.no, t, basis)] === "R") secs.add(Math.round(t));
    return secs;
  }, [paths, duty, basis]);
  /** 第 t 秒，no 號是不是主審：手動標的優先，沒標過的才看自動找的。 */
  const isRef = useCallback((no: number, t: number) => (duty[no] ? duty[no] === "R" : refereeAt(refs, t) === no && !told.has(Math.round(t))), [duty, refs, told]);
  const notOurs = useCallback((no: number, t: number) => isRef(no, t) || (duty[no] ? duty[no] === "AR" : Boolean(sides?.has(no))), [sides, duty, isRef]);
  const keepers = useMemo(() => (live && paths && fit ? findKeepers(paths, fit.camera, basis, notOurs) : []), [live, paths, fit, basis, notOurs]);
  const play = useMemo(() => (live && paths && fit ? readBall(paths, fit.camera, basis, notOurs) : null), [live, paths, fit, basis, notOurs]);
  // 一隊最多 11 個人（lib/squads.ts）：追到一半跳到對手身上的那幾秒換隊、多出來的人改成灰色。寫過名字、說過是球員的不動
  const sureKey = [...tracks.filter((t) => t.player_id).map((t) => t.track_no), ...Object.entries(marks).filter(([, c]) => !isOfficial(c)).map(([no]) => Number(no))].join();
  const crew = useMemo(() => {
    if (!live || !paths || !fit) return null;
    const raw = pathTeams(paths, basis, null), told = new Set(sureKey.split(",").map(Number));
    const base = (p: Path, no: number, t: number) => { const s = notOurs(no, t) ? null : raw(p, t); return s === "A" || s === "B" ? s : null; };
    const flips = findFlips(paths, basis, (p, no, t) => (told.has(no) || keeperAt(keepers, no, t) ? null : base(p, no, t)));
    const flip = (p: Path, t: number) => flips.get(p)?.has(Math.round(t)) ?? false;
    const extras = findExtras(paths, fit.camera, basis, {
      side: (p, no, t) => { const s = keeperAt(keepers, no, t)?.team ?? base(p, no, t); return s && flip(p, t) ? (s === "A" ? "B" : "A") : s; },
      keeper: (no, t) => keeperAt(keepers, no, t) !== null, sure: (no) => told.has(no),
    });
    const still = findStill(paths, fit.camera, basis, { keeper: (no, t) => keeperAt(keepers, no, t) !== null, sure: (no) => told.has(no) });
    return { flip, still, ...extras };
  }, [live, paths, fit, basis, notOurs, keepers, sureKey]);
  // 被前面的人擋住的那幾秒：不跟著近的人飄，從最後看到的地方走到再出現的地方
  const calm = useMemo(() => (live && paths ? steady(paths, aspect) : null), [live, paths, aspect]);
  /** 第 t 秒場上的人（裁判、門將、換隊、手動標的都算進去了）。 */
  const dotsNow = useCallback((time: number): Dot[] => {
    if (!live || !paths || !fit || !teamOf || !calm) return [];
    const teamName = (side: "A" | "B"): Team => (our !== "A" && our !== "B" ? side : side === our ? "ours" : "theirs");
    const now = (p: Path, t: number): Team => { const x = teamOf(p, t); return crew?.drop(p, t) ? "other" : (crew?.flip(p, t) && SWAP[x]) || x; };
    return dotsAt(paths, time, fit.camera, tracks, now, (p, t) => spotAt(calm.get(p)!, t)).filter((d) => !crew?.still.gone(d.no, time)).map((d) => {
      const mark = marks[d.no], k = keeperAt(keepers, d.no, time);
      if (crew?.still.unsure(d.no, time)) return { ...d, team: "other" as const };
      if (isRef(d.no, time)) return { ...d, team: "referee" as const };
      if (mark === "AR") return { ...d, assistant: true };
      if (mark && mark !== "GK" && mark !== PLAYER) return d;
      if (k || mark === "GK") return { ...d, keeper: true, team: k?.team ? teamName(k.team) : d.team };
      return d.team === "other" && sides?.get(d.no) === "assistant" ? { ...d, assistant: true } : d;
    });
  }, [live, paths, fit, calm, teamOf, crew, tracks, isRef, marks, keepers, sides, our]);
  const dots = useMemo(() => dotsNow(time), [dotsNow, time]);

  // ---- 熱區圖和猜位置用的：每 0.5 秒記一次兩隊每個人在哪（裁判、場邊的人不算）----
  const allSpots = useMemo<Spot[] | null>(() => {
    if (!live || !paths || !fit || !calm) return null;
    const team = pathTeams(paths, basis, null), out: Spot[] = [], named = new Set(nameKey.split(",").map(Number));
    const end = paths.reduce((n, p) => (p.ball || !p.t.length ? n : Math.max(n, p.t[p.t.length - 1])), 0);
    for (const p of paths) {
      if (p.ball || !p.t.length) continue;
      for (let t = Math.ceil(p.t[0] / STEP) * STEP; t <= Math.min(end, p.t[p.t.length - 1]); t += STEP) {
        const no = splitNumber(p.no, t, basis);
        if (isRef(no, t) || (duty[no] ? duty[no] === "AR" : sides?.has(no) && !named.has(no))) continue;
        const f = spotAt(calm.get(p)!, t), at = f && toPitch(fit.camera, f.u, f.v), k = keeperAt(keepers, no, t), own = team(p, t), s = k?.team ?? (crew?.drop(p, t) ? null : crew?.flip(p, t) ? (own === "A" ? "B" : own === "B" ? "A" : own) : own);
        if (at && (s === "A" || s === "B")) out.push({ t, no, side: s, at, keeper: duty[no] ? duty[no] === "GK" : k !== null, u: f!.u });
      }
    }
    return out;
  }, [live, paths, fit, calm, crew, basis, isRef, duty, nameKey, sides, keepers]);
  // ---- 比賽暫停（受傷、慶祝、球出界）：不算進熱區圖、位置、控球和傳球 ----
  const stops = useMemo(() => (allSpots ? findStops(allSpots, play, size) : []), [allSpots, play, size]);
  const spots = useMemo(() => (skipStops && stops.length ? allSpots?.filter((s) => !stopAt(stops, s.t)) ?? null : allSpots), [allSpots, stops, skipStops]);
  // ---- 全景太扁：放進 16:9 的框，跟著比賽左右移；自己拖過就停在那裡，按「跟著比賽」才回來 ----
  const cam = useMemo(() => camPath(allSpots ?? [], play), [allSpots, play]);
  const wide = Math.max(1, aspect / WIDE), pans = wide > 1.05, target = !playing && selected !== null ? dots.find((d) => d.no === selected) : undefined,
    view16 = pan ?? (target && pans ? clamp((target.u * wide - 0.5) / (wide - 1)) : panOf(camAt(cam, time), wide));      // 停下來看一個人：他在畫面中間
  const drag = useRef<{ x: number; pan: number; moved: boolean } | null>(null), screen = useRef<HTMLDivElement>(null);
  const slide = (from: number, px: number) => { const w = screen.current?.clientWidth ?? 0; if (w) setPan(clamp(from - px / (w * (wide - 1)))); };
  const slideNow = useRef(slide), panNow = useRef(view16);
  useEffect(() => { slideNow.current = slide; panNow.current = view16; });
  useEffect(() => {      // 觸控板左右滑、按著 Shift 轉滾輪。React 的 onWheel 不能擋掉瀏覽器的「上一頁」手勢
    const el = screen.current;
    if (!el || !live || !pans) return;
    const wheel = (e: WheelEvent) => {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!d) return;
      e.preventDefault();
      slideNow.current(panNow.current, -d);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [live, pans]);
  const paused = skipStops ? stopAt(stops, time) : null;
  const was = useRef(0);
  useEffect(() => {
    const from = was.current, el = video.current;
    was.current = time;
    if (!paused || !playing || !el || from >= paused.from || time - from > 2) return;      // 自己跳進去的就讓他看，播到的才跳過
    if (paused.to >= length - 2) { el.pause(); say("後面都是比賽暫停，想看的話再按播放"); return; }
    el.currentTime = toPlayed(paused.to, gap.current);
    say(`比賽暫停，跳過 ${Math.round(paused.to - paused.from)} 秒`);
  }, [time, paused, playing, length, say]);
  // ---- 球：現在在哪、剛剛怎麼飛、最近幾次是誰碰到 ----
  /** 某個編號第 t 秒的腳在球場哪裡。 */
  const feet = useCallback((no: number, t: number): XY | null => {
    for (const p of paths ?? []) {
      if (p.ball || splitNumber(p.no, t, tracks) !== no) continue;
      const f = footAt(p, t);
      if (f && fit) return toPitch(fit.camera, f.u, f.v);
    }
    return null;
  }, [paths, tracks, fit]);
  /** 猜的球在影片上的哪裡：地上的才算得回去，畫面上的線才不會斷（Evan 2026-12-29）。 */
  const onScreen = useCallback((b: BallAt | null) => {
    const f = b && !b.px && b.z < 0.5 && fit ? toFrame(fit.camera, ...b.at) : null;
    return f ? { u: f[0], v: f[1] } : b?.px;
  }, [fit]);
  const spot = play ? ballAt(play, time, feet) : null, ball = spot && (spot.how === "guess" || spot.how === "seen") ? { ...spot, px: onScreen(spot) } : spot;
  // 一群人在搶球：前後半秒看 5 次，有 2 次在才算。圈裡的人在圖上稍微推開，看得到每一個是誰
  const scrum = useMemo(() => steadyScrum(play && !paused ? [-2, -1, 0, 1, 2].map((k) => scrumNow(k ? dotsNow(time + k * 0.25) : dots, ballSpots(play, time + k * 0.25), size)) : []), [play, dotsNow, dots, time, size]);
  const shown = useMemo(() => spread(dots, scrum.nos, scrum.sure), [dots, scrum]);
  const trail = useMemo(() => {
    return play && passesOn ? recent(time, 2.5, 0.1, (t) => ballAt(play, t, feet)?.at ?? null).map((l) => smoothLine(l, 1)) : [];
  }, [play, passesOn, time, feet]);
  const sky = useMemo(() => {      // 3D：球剛剛在空中的位置（高度是推算的）
    if (!solid) return null;
    return play ? Array.from({ length: 16 }, (_, i) => ballAt(play, time - (15 - i) * 0.1, feet)).flatMap((b): [number, number, number][] => (b && b.z > 0.3 ? [[b.at[0], b.at[1], b.z]] : [])) : [];
  }, [solid, play, time, feet]);
  const onFilm = useMemo(() => (play && tags ? recent(time, 1.5, 0.1, (t) => { const px = onScreen(ballAt(play, t, feet)); return px ? [px.u * 1000, px.v * 1000] : null; }).map((l) => smoothLine(l, 1)) : []), [play, tags, time, feet, onScreen]);
  // 點選的人剛剛 5 秒跑過的路線。位置跟圓圈用同一套（被擋住的時候走直線）
  const ran = useMemo(() => {
    if (selected === null || !live || !paths || !fit || !calm) return [];
    return recent(time, 5, 0.2, (t) => {
      for (const p of paths) {
        if (p.ball || splitNumber(p.no, t, tracks) !== selected) continue;
        const f = spotAt(calm.get(p)!, t), at = f && toPitch(fit.camera, f.u, f.v);
        if (at) return at;
      }
      return null;
    }).map((l) => smoothLine(l, 4));
  }, [selected, live, paths, fit, calm, tracks, time]);
  const touches = useMemo(() => (play ? lastTouches(play, time) : []), [play, time]);
  const teamAt = (no: number, t: number): Team => {
    const k = keeperAt(keepers, no, t)?.team, p = paths?.find((x) => !x.ball && splitNumber(x.no, t, tracks) === no && footAt(x, t));
    return k ? (our !== "A" && our !== "B" ? k : k === our ? "ours" : "theirs") : p && teamOf ? (crew?.flip(p, t) && SWAP[teamOf(p, t)]) || teamOf(p, t) : "other";
  };
  const manage = isCoach && !archived;
  const suggested = useMemo(() => (manage && play && fit ? suggestEvents(play, (no, t) => { const s = teamAt(no, t); return s === "other" || s === "referee" ? null : s; }, fit.camera.size).filter((e) => !skipStops || !stopAt(stops, e.t)) : []),
    // teamAt 每次畫面更新都是新的函式，列它裡面用到的東西
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manage, play, fit, keepers, paths, tracks, teamOf, crew, our, skipStops, stops]);
  const [said, saveSaid] = useAnswers(videoId);
  const teamWord = (s: string) => (s === "A" || s === "B" ? (our !== "A" && our !== "B" ? `${s} 隊` : s === our ? "我們" : "對手") : s === "ours" ? "我們" : "對手");
  const no = new Set(said.filter(([, yes]) => !yes).map(([k]) => k)), sofar = suggested.filter((e) => e.t <= time && !no.has(keyOf(e)));
  const sidesSeen = [...new Set(suggested.map((e) => e.team))].sort((a, b) => Number(a === "theirs") - Number(b === "theirs") || a.localeCompare(b));
  const counted = suggested.length ? `約 ${(["pass", "shot"] as const).map((k) => `${k === "pass" ? "傳球" : "射門"} ${sidesSeen.map((s) => `${teamWord(s)} ${sofar.filter((e) => e.kind === k && e.team === s).length}`).join("・")}`).join("｜")}` : "";
  // v3.5 哪一隊有球：到現在這一刻為止的比例
  const side = (no: number, t: number) => { const s = teamAt(no, t); return s === "other" || s === "referee" ? null : s; };
  const has = play && fit ? possession(play.touches, side, time, (t) => skipStops && !!stopAt(stops, t)) : null;
  const both = (our === "A" || our === "B" ? (["ours", "theirs"] as const) : (["A", "B"] as const)).map((s) => ({ s, secs: has?.secs.get(s) ?? 0 })), held2 = both[0].secs + both[1].secs;
  const trailColor = has?.now ? paints[has.now as keyof typeof paints]?.fill : undefined;
  const latest = sofar.at(-1), flash = latest && time - latest.t < 2 ? `${teamWord(latest.team)}${latest.kind === "pass" ? "傳球" : latest.kind === "lost" ? "丟球" : "射門"}` : "";
  const passes: PassLine[] = passesOn && !paused ? touches.slice(1).flatMap((b, i) => {
    const a = touches[i];
    if (skipStops && stops.some((s) => s.from < b.from && s.to > a.to)) return [];      // 中間比賽停過，不是傳球
    return { key: `${a.no}-${a.to}`, from: a.at, to: b.at, team: teamAt(a.no, a.to), air: a.air > 1 };
  }) : [];

  // ---- 猜每個人踢什麼位置 ----
  const settled = useDeferredValue(tracks);          // 寫名字時先讓名字出現，位置晚一點再重猜
  const personOf = useCallback((no: number) => settled.find((t) => t.track_no === no)?.player_id ?? `#${no}`, [settled]);
  const roles = useMemo(() => {
    if (!spotNames || !spots) return null;
    const way = findSides(spots) ?? sidesFromKeepers(keepers);
    const fixed = new Map(Object.entries(marks).filter(([, c]) => !isOfficial(c) && c !== "GK" && c !== PLAYER).map(([no, c]) => [personOf(Number(no)), c]));
    return way && findRoles(spots, size, way, FORMATIONS, personOf, fixed, chosen);
  }, [spotNames, spots, keepers, marks, chosen, personOf, size]);
  /** 第 t 秒他踢什麼位置：手動標的 → 猜的 → 不知道。 */
  const placeOf = useCallback((no: number) => (marks[no] !== PLAYER ? marks[no] : undefined) ?? roles?.at(personOf(no), time) ?? null, [marks, roles, personOf, time]);
  const people = useMemo<Person[]>(() => data.players.flatMap((p) => {
    const numbers = tracks.filter((t) => t.player_id === p.id).map((t) => t.track_no);
    return numbers.length ? [{ id: p.id, label: `${p.jersey_number ? `#${p.jersey_number} ` : ""}${p.name}`, numbers }] : [];
  }), [data.players, tracks]);

  const playerOf = useCallback((no: number) => {
    const id = tracks.find((t) => t.track_no === no)?.player_id;
    return id ? data.players.find((p) => p.id === id) ?? null : null;
  }, [tracks, data.players]);
  /** 讀得到背號的編號，畫面上先寫背號 */
  const backs = useMemo(() => shirtNumbers(paths ?? [], tracks, our, data.players.map((p) => Number(p.jersey_number)).filter((n) => n > 0)), [paths, tracks, our, data.players]);
  useEffect(() => { onNumbers(backs); }, [backs, onNumbers]);
  // v3.5 不用問「是不是同一人」的編號：被柱子搶走的、整段都在場外的
  useEffect(() => { onNoAsk(new Set([...poles, ...[...(sides ?? [])].filter(([, r]) => r === "outside").map(([no]) => no)])); }, [poles, sides, onNoAsk]);
  const labelOf = useCallback((d: Dot, tight = false) => { if (d.team === "referee") return "R"; if (d.keeper) return "GK"; const p = playerOf(d.no); if (!p && d.assistant) return "AR"; const place = spotNames ? placeOf(d.no) : null; if (tight && !p && d.no !== selected) return ""; return place && !tight ? place : p ? String(p.jersey_number ?? p.name.slice(0, 1)) : backs.has(d.no) ? `#${backs.get(d.no)}` : String(d.no); }, [playerOf, spotNames, placeOf, selected, backs]);

  const seek = (t: number) => { const el = video.current; if (!el) return; el.currentTime = toPlayed(t, gap.current); setTime(t); };
  /** 前後跳幾秒：從影片真正的時間算，畫面上的時間可能慢一點點（剛按播放、連按兩下的時候）。 */
  const jump = (s: number) => { const el = video.current; if (el) seek(Math.max(0, Math.min(length || Infinity, toResult(el.currentTime, gap.current) + s))); };
  const toggle = () => { const el = video.current; if (!el) return; if (el.paused) void el.play().catch(() => setProblem("這個瀏覽器播不了這支影片")); else el.pause(); };
  const known = our === "A" || our === "B";
  const nameOf = (id: string) => { const p = data.players.find((x) => x.id === id); return p ? `${p.jersey_number ? `#${p.jersey_number} ` : ""}${p.name}` : "？"; };

  // ---- 幫編號寫名字：一次問一個，跳到他旁邊沒有人的那一刻 ----
  const waiting = useMemo(() => toName(tracks, our, new Set([...[...(sides?.keys() ?? []), ...plan.whole.map((t) => t.track_no)].filter((no) => !marks[no]), ...tracks.filter((t) => isOfficial(marks[t.track_no])).map((t) => t.track_no)])), [tracks, our, sides, plan, marks]);
  const named = tracks.filter((t) => t.player_id).length;
  const twice = useMemo(() => (live && paths && fit ? doubles(paths, tracks, fit.camera) : []), [live, paths, fit, tracks]);
  /** 一隊超過 11 個人時多出來的編號：問球隊管理員他是不是球員（已經改成不是球員的不問）。 */
  const tooMany = useMemo(() => (crew?.ask ?? []).flatMap((x) => { const track = tracks.find((t) => t.track_no === x.no); return track && !notPlayer(track) ? [{ ...x, track }] : []; }), [crew, tracks]);
  const sideName = useCallback((side: "A" | "B") => (our !== "A" && our !== "B" ? `${side} 隊` : side === our ? "我們這隊" : "對手"), [our]);
  // ---- 播到 AI 沒把握的地方就提醒一次（只給球隊管理員，回答還是用下面原本的問題）----
  const unsure = useMemo(() => (manage && live ? unsureSpots(questions, twice, plan.cuts, tooMany, sideName).filter((x) => !skipStops || !stopAt(stops, x.t)) : []), [manage, live, questions, twice, plan, tooMany, sideName, skipStops, stops]);
  const [alertId, setAlertId] = useState<string | null>(null);
  const before = useRef(0);
  useEffect(() => {
    const from = before.current;
    before.current = time;
    const hit = justReached(unsure, from, time);
    if (hit) setAlertId(hit.id);
  }, [time, unsure]);
  const found = unsure.find((x) => x.id === alertId), notice = found && stillNear(found, time) ? found : null;
  /** 跳到影片上那一刻、暫停、把他標出來（Evan 2026-12-29：問球隊管理員的時候都回到影片上看）。 */
  const showAt = (no: number, t: number) => {
    video.current?.pause();
    setHeat(false); setLens(false); setStack([]); setPan(null); setSelected(no); seek(t);
    if (!full) stage.current?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  /** 重播那幾秒（Evan 2026-12-29：按了才播，不自動）。 */
  const rerun = useRef<[number, number] | null>(null);
  const [marked, setMarked] = useState<{ nos: number[]; from: number; to: number; last: Dot[] } | null>(null);      // 重播時標出在說誰：球場圖和影片都亮起來（Evan：編號看不出是誰）
  const replay = (no: number, t: number, other?: number) => {
    const from = Math.max(0, t - 3);
    showAt(no, from);
    rerun.current = [from, t + 2];
    const nos = other === undefined ? [no] : [no, other];
    setMarked({ nos, from, to: t + 2, last: dotsNow(Math.max(0, t - 0.05)).filter((d) => nos.includes(d.no)) });      // 跟丟以後停在他最後的地方
    void video.current?.play().catch(() => setProblem("這個瀏覽器播不了這支影片"));
  };
  useEffect(() => {
    const r = rerun.current;
    if (!r || time < r[0] - 1) { rerun.current = null; return; }
    if (time >= r[1]) { rerun.current = null; video.current?.pause(); }
  }, [time]);
  /** AI 跟丟的地方：還在場上、比賽沒停，球員不見了。一次看一個。 */
  const lostList = useMemo(() => (live && paths && fit ? lostSpots(paths, tracks, length).filter((x) => {
    const f = footAt(x.path, x.t), at = f && toPitch(fit.camera, f.u, f.v), team = teamAt(x.no, x.t);
    return at !== null && at[0] > 2 && at[0] < size.length - 2 && at[1] > 2 && at[1] < size.width - 2 && team !== "other" && team !== "referee" && !crew?.still.gone(x.no, x.t) && !(skipStops && stopAt(stops, x.t));
  }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, paths, fit, tracks, length, size, keepers, teamOf, crew, our, skipStops, stops]);
  const shownLost = useRef(-1);
  const seeLost = () => {
    const i = shownLost.current, near = i >= 0 && lostList[i] && Math.abs(time - lostList[i].t) < 4;
    const next = near ? (i + 1) % lostList.length : Math.max(0, lostList.findIndex((x) => x.t > time));
    const x = lostList[next];
    shownLost.current = next;
    replay(x.no, x.t);
    say(`第 ${next + 1} 個：${clock(x.t)} 跟丟的是亮起來的那個人`);
  };
  const showing = marked && time >= marked.from - 1 && time <= marked.to + 1 ? marked : null;
  const ghosts = showing ? showing.last.filter((g) => !dots.some((d) => d.no === g.no)).map((g) => ({ ...g, unseen: true })) : [];
  /** 在看 AI 沒把握的那一段（重播、問題、提醒、寫名字）：只有這時候沿著身體描邊（Evan 2026-12-29） */
  const review = Boolean(showing || notice) || ask !== null || naming;
  const lookAt = (x: Unsure) => { showAt(x.no, x.t); setNaming(x.how === "two"); setAlertId(x.id); onAsk(x.how === "ask" ? x.id : null); };
  const seen = useRef(look);
  useEffect(() => {      // 下面的清單按「到影片上看」
    if (!look || seen.current === look || !paths) return;
    seen.current = look;
    const t = (look.t === undefined ? clearMoment(look.no, paths, tracks, aspect) : nearMoment(look.no, look.t, paths, tracks)) ?? look.t;
    if (t === undefined) { say("這個檔案裡沒有他的畫面"); return; }
    setNaming(look.name === true); setAlertId(null); showAt(look.no, t);
  });
  const goNext = (done: Set<number>) => {
    if (!paths) return;
    for (const next of waiting) {
      if (done.has(next.track_no) || next.track_no === selected) continue;
      const t = clearMoment(next.track_no, paths, tracks, aspect);
      if (t === null) continue;                       // 這個檔案裡沒有他的畫面，問了也看不到
      setNaming(true); onAsk(null); showAt(next.track_no, t);
      return;
    }
    setSelected(null); setNaming(false);
    setSkipped(new Set());
    say("這一輪都看過了");
  };
  const skip = () => { if (selected === null) return; const s = new Set(skipped).add(selected); setSkipped(s); goNext(s); };
  /** 存好這一個，再跳下一個。 */
  const settle = async (work: () => Promise<{ status: string; detail?: string }>, then: boolean) => {
    if (selected === null) return;
    setBusy(true);
    try {
      const r = await work();
      if (r.status !== "ok") { say(r.detail ?? "存不起來"); return; }
      const s = new Set(skipped).add(selected);
      setSkipped(s);
      onMoved();
      if (then) goNext(s);
    } finally { setBusy(false); }
  };
  const moveOut = async () => {
    setBusy(true);
    try {
      const r = await moveVideoTracks(wrong.map((t) => t.id), "other");
      if (r.status === "ok") { say(`改好了：${wrong.length} 個編號不是場上球員`); onMoved(); } else say(r.detail ?? "改不了");
    } finally { setBusy(false); }
  };
  const outOf = async (track: VideoTrack) => {
    setBusy(true);
    try { const r = await moveVideoTracks([track.id], "other"); if (r.status === "ok") onMoved(); else say(r.detail ?? "改不了"); } finally { setBusy(false); }
  };
  const csvName = fileName ? `${fileName.replace(/\.[^.]+$/, "")}.stitched.csv` : "影片檔名.stitched.csv";

  const frame = (overlay: ReactNode, cover: ReactNode, style?: CSSProperties) => (
    <div className="frame" style={style}>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video ref={video} src={clip?.url} playsInline muted preload="auto"
             onLoadedMetadata={(e) => {
               const el = e.currentTarget;
               setLength(toResult(el.duration || 0, gap.current));
               measure(el);
               if (el.videoWidth && el.videoHeight) setAspect(el.videoWidth / el.videoHeight); else setProblem("讀不到影片畫面，可能是這個瀏覽器不支援的格式（請用 H.264 的 mp4）");
               if (time > 0) el.currentTime = toPlayed(time, gap.current);   // 校正和看圖切換時 <video> 會重建，回到剛剛的時間和速度
               el.playbackRate = speed;
             }}
             onError={() => (clip?.drive && !freshToken() ? setExpired(true) : setProblem("這個瀏覽器播不了這支影片，請用 H.264 的 mp4"))}
             onWaiting={() => setLoading(true)} onPlaying={() => setLoading(false)} onCanPlay={() => setLoading(false)}
             onPlay={() => setPlaying(true)} onPause={(e) => { setPlaying(false); setTime(toResult(e.currentTarget.currentTime, gap.current)); }}
             onSeeked={(e) => { setTime(toResult(e.currentTarget.currentTime, gap.current)); setTick((n) => n + 1); }} onLoadedData={() => setTick((n) => n + 1)} onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)} />
      {overlay}{cover}
    </div>
  );
  const wait = loading && playing && <span className="map-stop" role="status">影片讀取中…</span>;
  const controls = (
    <PlayBar playing={playing} time={time} length={length} speed={speed} stops={skipStops ? stops : []} onToggle={toggle} onSeek={seek} onJump={jump}
             onSpeed={(x) => { if (video.current) video.current.playbackRate = x; }} />
  );

  const sel = selected === null ? null : dots.find((d) => d.no === selected) ?? null;
  const selPlayer = selected === null ? null : playerOf(selected);
  const selTrack = selected === null ? null : tracks.find((t) => t.track_no === selected) ?? null;
  /** 這一刻已經在場上（別的編號）的球員 */
  const here = new Set(dots.filter((d) => d.no !== selected).flatMap((d) => { const p = playerOf(d.no); return p ? [p.id] : []; }));
  /** 一個編號前後是不同的人（球員和主審）：切開，主審那段移到「不是場上球員」，球員那段放回他那隊、名字留給他。 */
  const cut = async ({ track, at, refFirst }: RefPlan["cuts"][number]) => {
    if (!paths) return;
    setBusy(true);
    try {
      const side = sideOf(track.track_no, paths, tracks, refFirst ? at : 0, refFirst ? Infinity : at);
      const r = await splitVideoTrack(track.id, at);
      if (r.status !== "ok") { say(r.detail ?? "切不開"); return; }
      const fresh = (await getVideoTracks(videoId)).find((t) => t.track_no === r.track_no);
      const ref = refFirst ? track.id : fresh?.id, player = refFirst ? fresh?.id : track.id;
      const steps = [ref && (() => moveVideoTracks([ref], "other")), player && side && (track.team_side !== side || notPlayer(track)) && (() => moveVideoTracks([player], side)),
        refFirst && player && track.player_id && (() => assignVideoTracks([player], track.player_id))];
      for (const step of steps) if (step) { const x = await step(); if (x.status !== "ok") { say(`切開了，但沒分好：${x.detail ?? "請在下面的清單移"}`); return; } }
      say(`切好了：${clock(at)} ${refFirst ? "之前" : "之後"}是主審`);
    } finally { setBusy(false); onMoved(); }
  };
  const teamName = (d: Dot) => (d.team === "referee" ? "主審" : d.keeper ? `守門員${d.team === "ours" ? "（我們）" : d.team === "theirs" ? "（對手）" : d.team === "other" ? "" : `（${d.team} 隊）`}` : d.team === "other" ? (sides?.get(d.no) === "assistant" ? "可能是邊審" : sides?.has(d.no) ? "一直在場邊，不是場上球員" : "不確定或不是球員") : d.team === "ours" ? "我們" : d.team === "theirs" ? "對手" : `${d.team} 隊`);
  /** 標位置或裁判；null = 改回自動。寫過名字的球員，他的每個編號一起標（裁判只標這一個編號）。 */
  const mark = (no: number, code: string | null) => {
    const who = playerOf(no), same = who && !isOfficial(code ?? undefined) ? tracks.filter((t) => t.player_id === who.id).map((t) => t.track_no) : [no], next = { ...marks };
    for (const n of same) if (code) next[n] = code; else delete next[n];
    saveMarks(next, chosen);
  };
  const guess = selected === null ? null : roles?.at(personOf(selected), time) ?? null, mine = selected === null ? undefined : marks[selected];
  const H = aspect ? 1000 / aspect : 1;
  // ---- 影片和球場圖誰大一點 ----
  const resize = (v: number) => {
    setFilm(v);
    try { localStorage.setItem("fap.film", JSON.stringify({ side: v })); } catch { /* 無痕模式：下次回到平常的大小 */ }
  };
  // ---- 草地顏色校正：每支影片量一次中間那一帶，只改畫面（lib/grass.ts） ----
  const [gamma, setGamma] = useState<[number, number, number] | null>(null), [raw, setRaw] = useState(false);
  const later = Math.floor(time / 5);
  useEffect(() => {
    const el = video.current;
    if (gamma || !el?.videoWidth) return;      // 第一格可能是黑的：換時間時再量
    const c = document.createElement("canvas"); c.width = 64; c.height = 24;
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) return;
    g.drawImage(el, el.videoWidth * 0.2, el.videoHeight * 0.35, el.videoWidth * 0.6, el.videoHeight * 0.45, 0, 0, 64, 24);
    setGamma(grassGamma(g.getImageData(0, 0, 64, 24).data));
  }, [gamma, tick, later]);
  /** 停下來看一個人：影片上其他地方變暗，他身上圈起來。 */
  const around = (d: Dot) => { const x = d.u * 1000, y = (d.v - d.h / 2) * H, a = d.h * H * 0.6, b = d.h * H * 0.75; return `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0Z`; };
  /** 沿著身體描邊；看不出人形（太小、跟地板同色）就退回橢圓。 */
  const outline = (d: Dot) => {
    const el = video.current, body = el && bodyOutline(el, d.u, d.v - d.h / 2, d.h);
    if (!el || !body) return <path key={d.no} d={around(d)} fill="none" style={{ stroke: "var(--acc)" }} strokeWidth={3} vectorEffect="non-scaling-stroke" />;
    return <image key={d.no} href={body.canvas.toDataURL()} x={(body.x / el.videoWidth) * 1000} y={(body.y / el.videoHeight) * H}
                  width={(body.width / el.videoWidth) * 1000} height={(body.height / el.videoHeight) * H} preserveAspectRatio="none" />;
  };
  const lines = useMemo(() => (fit ? gridOnFrame(fit, H) : ""), [fit, H]);
  // ---- 球在誰腳下（看不到球的時候，特寫就看他） ----
  const holder = ball && !ball.px && ball.no !== undefined ? dots.find((d) => d.no === ball.no) ?? null : null;
  // 擠在一起的地方不寫位置（搶球圈裡的已經推開了，照寫）
  // 點到疊在一起的人：第一下攤開，第二下才選（Evan 2026-12-29）
  const fan = fanOut(shown.dots, stack);
  const pick = (no: number | null) => {
    const near = stackOf(shown.dots, no ?? selected ?? -1);
    if (near.length > 1 && !stack.includes(no ?? selected ?? -1)) return setStack(near);
    setStack([]); setSelected(no);
  };
  const tight = packed(fan.dots.filter((d) => !scrum.nos.includes(d.no)));
  const stop = stopAt(stops, time);
  // ---- 誰在控球：球一直在他旁邊；看不到球時用猜的 ----
  const held = play && !paused ? holdAt(play, time) : null;
  const hold = held && (!held.up || held.out || dots.some((d) => d.no === held.no && d.keeper)) ? held : null, ownerNo = hold?.no ?? holder?.no, owner = dots.find((d) => d.no === ownerNo && (hold || !shown.ring) && d.team !== "referee" && !d.assistant) ?? null;
  const ownerText = owner && `${playerOf(owner.no)?.name ?? trackName(owner.no, backs)} · ${teamName(owner)} · ${!hold ? "大概是他在控球" : hold.up ? "球在手上" : "控球中"}`;
  const fighters = dots.filter((d) => scrum.nos.includes(d.no)), fightText = shown.ring && `搶球：${[...new Set(fighters.map(teamName))].sort().map((side) => `${side} ${fighters.filter((d) => teamName(d) === side).map((d) => playerOf(d.no)?.name ?? labelOf(d)).join("、")}`).join("　")}`;
  const middle = (k: "u" | "v") => fighters.reduce((n, d) => n + d[k] - (k === "v" ? d.h / 2 : 0), 0) / fighters.length;
  /** 他的前面：這半秒往哪邊走；站著不動就看球在他哪一邊。 */
  const front = ((): XY => {
    const was = owner && feet(owner.no, time - 0.5), go: XY = was ? [owner.at[0] - was[0], owner.at[1] - was[1]] : [0, 0];
    const to: XY = Math.hypot(...go) > 0.4 || !ball || !owner ? go : [ball.at[0] - owner.at[0], ball.at[1] - owner.at[1]], far = Math.hypot(...to);
    return far > 0.05 ? [to[0] / far, to[1] / far] : [0, -1];
  })();
  // ---- 特寫：球永遠都在；另一格是放大鏡或點到的人（Evan 2026-12-29）。只放得下一格時，用到放大鏡或點了人才換掉球 ----
  const whoText = selected === null ? null : <>{trackName(selected, backs)} · {selPlayer ? nameOf(selPlayer.id) : "還沒對應"} · {sel ? `${teamName(sel)}${mine && !isOfficial(mine) && mine !== "GK" && mine !== PLAYER ? ` · ${mine}` : (!mine || mine === PLAYER) && guess && !sel.keeper && sel.team !== "referee" && sel.team !== "other" ? ` · ${guess}（猜的）` : ""}${sel.unseen ? "，這一刻被前面的人擋住" : ""}` : "這一刻看不到"}</>;
  // 放得下兩格又沒點人：第二格看最近控球的人
  const lastNo = two && selected === null ? play?.holds.filter((h) => h.from <= time && dots.some((d) => d.no === h.no)).at(-1)?.no ?? null : selected, last = lastNo === null ? null : dots.find((d) => d.no === lastNo) ?? null;
  const manView = { who: `no${lastNo}`, at: last && { u: last.u, v: last.v - last.h / 2 }, tall: last ? last.h * 2 : undefined, ring: false, box: review,
    caption: selected !== null ? whoText : lastNo === null ? "點球場圖上的人，這裡就看他" : `${playerOf(lastNo)?.name ?? trackName(lastNo, backs)} · ${owner?.no === lastNo ? "控球中" : "剛剛控球"}` };
  const lastSeen = play?.flights.filter((f) => f.to <= time).at(-1)?.spots.at(-1);
  const ballView = { who: "ball", was: lastSeen, at: ball?.px ?? (shown.ring ? { u: middle("u"), v: middle("v") } : holder && { u: holder.u, v: holder.v - holder.h * 0.2 }), tall: two ? 0.06 * aspect : undefined, ring: Boolean(ball?.px) && ball?.how !== "stay",
        caption: paused ? `比賽暫停，到 ${clock(paused.to)}` : fightText ? fightText : ownerText && !(two && ball?.px) ? ownerText : ball?.how === "stay" ? "球應該還在這裡" : ball?.how === "guess" ? "球應該在這附近" : ball?.px ? "球" : "看不到球" };
  const other = lens ? { who: "lens", at: aim, ring: false, caption: "放大鏡：指著想看的地方，點一下關掉" } : manView;
  const pointAt = (e: PointerEvent<HTMLButtonElement>) => {
    if (!lens) return;
    const b = e.currentTarget.getBoundingClientRect();
    setAim({ u: clamp((e.clientX - b.left) / b.width), v: clamp((e.clientY - b.top) / b.height) });
  };
  const what = (
    <div role="radiogroup" aria-label="球場圖要看什麼" className="seg" style={{ justifySelf: "start", alignSelf: "flex-start" }}>
      <Glide />
      <button type="button" role="radio" aria-checked={!heat} onClick={() => setHeat(false)}>即時位置</button>
      <button type="button" role="radio" aria-checked={heat} onClick={() => setHeat(true)}>熱區圖</button>
    </div>
  );

  /** 背號看起來是誰：只有我們這隊、名單上有的號碼，這一刻不在場上別的地方。按了才算數。 */
  const roster = data.players.map((p) => Number(p.jersey_number)).filter((n) => n > 0);
  const shirtNo = known && manage && paths && selTrack && !selTrack.player_id && !isOpponent(selTrack, our) ? readNumber(selTrack.track_no, paths, tracks, roster) : null, maybe = shirtNo && data.players.find((p) => Number(p.jersey_number) === shirtNo.n && !here.has(p.id));
  const quit = () => { setSelected(null); setNaming(false); setSkipped(new Set()); };
  /** 這是誰：問的時候在影片旁邊（naming），自己點人的時候在選單裡。 */
  const whoPanel = manage && selected !== null && (
    <div className="stack" style={naming ? { gap: 8 } : { gap: 10, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
      <div className="ask-head"><b>{trackName(selected, backs)} 是誰？</b>{naming && <IconButton icon="close" say="關掉" size={18} onClick={quit} />}</div>
      <div className={naming ? undefined : "who-row"}>
        {!naming && <CloseUp video={video} dot={sel} tick={tick} />}
        {maybe && selTrack && (
          <div className="stack" style={{ gap: 4, marginBottom: 8 }}>
            <span style={{ fontSize: 14 }}>背號看起來是 <b className="num">{shirtNo.n}</b>（<span className="num">{shirtNo.times}</span> 格看得清楚）</span>
            <button type="button" className="btn btn-main btn-sm" disabled={busy} onClick={() => { void settle(() => assignVideoTracks([selTrack.id], maybe.id), true); }}>是 {nameOf(maybe.id)}</button>
          </div>
        )}
        {selTrack ? <PlayerChoices players={data.players.map((p) => ({ id: p.id, label: nameOf(p.id), here: here.has(p.id) }))} current={selTrack.player_id} busy={busy}
                                   onPick={(id) => { void settle(() => assignVideoTracks([selTrack.id], selTrack.player_id === id ? null : id), !selTrack.player_id); }} />
          : <p className="muted" style={{ margin: 0, fontSize: 14 }}>這個編號出現的時間很短，沒有列在網站上，不用寫名字。</p>}
      </div>
      <div className="chips">
        <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={skip}>{selTrack && !selTrack.player_id ? "不知道，下一個" : "下一個"}</button>
        {selTrack && known && !isOpponent(selTrack, our) && !selTrack.player_id && (
          <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { void settle(() => moveVideoTracks([selTrack.id], our === "A" ? "B" : "A"), true); }}>是對手</button>
        )}
        {selTrack && !notPlayer(selTrack) && !selTrack.player_id && (
          <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { void settle(() => moveVideoTracks([selTrack.id], "other"), true); }}>不是球員</button>
        )}
      </div>
      {here.size > 0 && selTrack && <p className="faint" style={{ margin: 0, fontSize: 13 }}>變淡的人這一刻已經在場上別的地方。</p>}
    </div>
  );
  /** 答完一題就跳到同一種的下一題。 */
  const after = (x: Unsure) => { const next = unsure.find((y) => y.how === x.how && y.id !== x.id); if (next) lookAt(next); else setAlertId(null); };
  const extra = notice && !playing ? tooMany.find((x) => notice.how === "extra" && x.no === notice.no) : undefined, split = notice && !playing ? plan.cuts.find((c) => notice.how === "cut" && c.track.track_no === notice.no) : undefined;
  const asking = manage && !playing && (ask !== null || (naming && selected !== null));

  /** 球場圖旁邊：特寫、提醒、選單（平常收起來，打開時換掉特寫，影片和球場圖不會變小）。 */
  const beside = (inside: ReactNode) => (<>
    <div className={`live-near${two ? " two" : ""}${asking ? " asks" : ""}`}>
      <CloseView video={video} {...(two || (!lens && selected === null) ? ballView : other)} time={time} tick={tick} />
      {two && <CloseView video={video} {...other} time={time} tick={tick} />}
      <div className="ask-slot" hidden={!asking}>
        <div ref={setSlot} hidden={ask === null} />
        {ask === null && naming && whoPanel}
      </div>
      {notice && !asking && (
        <div key={notice.id} className="unsure" role="status">
          <span><b className="num">{clock(notice.t)}</b> {notice.text}</span>
          <span className="chips" style={{ gap: 4 }}>
            <button type="button" className="btn btn-line btn-sm" onClick={() => replay(notice.no, notice.t)}>重播</button>
            {extra ? <>
              <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { mark(extra.no, PLAYER); after(notice); }}>是球員</button>
              <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { void outOf(extra.track); after(notice); }}>不是球員</button>
            </> : split ? <button type="button" className="btn btn-main btn-sm" disabled={busy} onClick={() => { void cut(split); setAlertId(null); }}>切開</button>
              : <button type="button" className="btn btn-main btn-sm" onClick={() => lookAt(notice)}>{playing ? "停下來看" : "回答"}</button>}
            <IconButton icon="close" say="關掉提醒" size={16} onClick={() => setAlertId(null)} />
          </span>
        </div>
      )}
    </div>
      <div id="live-side" className="stack live-side" role="region" aria-label="球場圖選單" hidden={!menu} style={{ gap: 12 }}
           onKeyDown={(e) => { if (e.key === "Escape") setMenu(false); }}>
        <div className="side-head">{what}<IconButton icon="close" say="關掉選單" size={18} onClick={() => setMenu(false)} /></div>
        {inside}
      </div>
  </>);

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="stack" style={{ gap: 6 }}>
        <p style={{ margin: 0, fontWeight: 700 }}>影片＋球場圖</p>
        <ol className="steps-row" aria-label="三個步驟">
          {["選檔案", "點場地", "看球場圖"].map((name, i) => {
            const step = !(clip && paths) ? 0 : marking ? 1 : 2;
            return <li key={name} className={i === step ? "now" : i < step ? "done" : ""} aria-current={i === step ? "step" : undefined}><i className="num" aria-hidden>{i < step ? "✓" : i + 1}</i>{name}</li>;
          })}
        </ol>
        {fromDrive && !(clip && paths) && (opening
          ? <p role="status" style={{ margin: 0 }}>{opening}</p>
          : <div><button type="button" className="btn btn-main" onClick={() => void openDrive()}>打開影片和球場圖</button></div>)}
        {expired && (
          <div className="chips" style={{ alignItems: "center" }}>
            <span role="alert" style={{ color: "var(--orange)" }}>Google 的允許過了 1 小時，影片停住了。</span>
            <button type="button" className="btn btn-sm" onClick={() => void goOn()}>接著看</button>
          </div>
        )}
        <Pick fold={fromDrive}>
        {!(clip && paths) && (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            先從你的 Google Drive 下載兩個檔案（在同一個資料夾）：影片 <b>{fileName || "比賽影片"}</b> 和追蹤結果 <b style={{ overflowWrap: "anywhere" }}>{csvName}</b>，再一起選。
          </p>
        )}
        <div className="chips" style={{ alignItems: "center" }}>
          <label className={`btn btn-sm ${fromDrive || (clip && paths) ? "btn-line" : "btn-main"} file-btn`}>
            {clip && paths ? "換檔案" : clip ? "選追蹤結果（.stitched.csv）" : paths ? "選影片" : "選影片和追蹤結果"}
            <input type="file" multiple accept="video/*,.csv,text/csv" className="sr-only" onChange={(e) => { void choose(e); }} />
          </label>
          <span className="faint" style={{ fontSize: 13 }}>檔案只在你的瀏覽器裡打開，不會上傳。</span>
        </div>
        {(clip || paths || reading) && !(clip && paths) && (
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>影片：{clip ? `✓ ${clip.name}` : "還沒選"}　追蹤結果：{paths ? "✓" : reading ? `讀取 ${reading}…` : "還沒選"}</p>
        )}
        </Pick>
        {problem && <p role="alert" style={{ margin: 0, color: "var(--red)" }}>{problem}</p>}
        {paths && tracks.length > 0 && rate < 0.5 && (
          <p style={{ margin: 0, color: "var(--orange)" }}>這個追蹤結果好像不是這次分析的（編號對不起來），隊伍和名字可能是錯的。請選最新的 .stitched.csv。</p>
        )}
      </div>

      {clip && marking && (
        <>
          <PitchPoints video={video} aspect={aspect || 16 / 9} clicks={clicks} setClicks={setClicks} size={size} setSize={setSize} fit={fit}
                       onDone={() => { setSorting(true); setTimeout(() => { setMarking(false); setSorting(false); }, 50); }} sorting={sorting} frame={(overlay, cover) => <>{frame(overlay, cover)}{controls}</>} />
          {fit && !paths && <p className="muted" style={{ margin: 0 }}>還差追蹤結果（.stitched.csv）才看得到球員。</p>}
        </>
      )}

      {clip && !marking && (
        <div className={full ? "live-wrap full" : "live-wrap"} ref={stage} style={gamma && !raw ? ({ "--grass": "url(#grass-fix)" } as CSSProperties) : undefined}>
          {gamma && (
            <svg width={0} height={0} aria-hidden style={{ position: "absolute" }}>
              <filter id="grass-fix" colorInterpolationFilters="sRGB">
                <feComponentTransfer><feFuncR type="gamma" exponent={gamma[0]} /><feFuncG type="gamma" exponent={gamma[1]} /><feFuncB type="gamma" exponent={gamma[2]} /></feComponentTransfer>
              </filter>
            </svg>
          )}
        <div className={swapped ? "live-view swapped" : low ? "live-view low" : "live-view"} style={{ "--film": `${film}cqw` } as CSSProperties}
             onKeyDown={(e) => {   // 左右鍵 = 前後 5 秒，空白鍵 = 播放／暫停（在輸入欄、時間軸、選單、按鈕上不搶）
               const on = e.target as HTMLElement, arrow = e.key === "ArrowLeft" || e.key === "ArrowRight";
               if (on.closest("input,select") || (!arrow && (e.key !== " " || on.closest("button,summary,a")))) return;
               e.preventDefault();
               if (!arrow) toggle();
               else jump(e.key === "ArrowLeft" ? -5 : 5);
             }}>
          <div className="film">
            <div ref={screen} className="screen" style={{ aspectRatio: pans ? WIDE : aspect }}>
            {frame(
              <svg viewBox={`0 0 1000 ${H}`} className="frame-svg" aria-hidden>
                {grid && <path d={lines} fill="none" stroke="#FFFFFF" strokeOpacity={0.5} strokeWidth={1} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
                {target && <path d={`M0 0H1000V${H}H0Z ${around(target)}`} fill="#000" fillOpacity={0.55} fillRule="evenodd" />}
                {target && (review ? outline(target) : <path d={around(target)} fill="none" style={{ stroke: "var(--acc)" }} strokeWidth={3} vectorEffect="non-scaling-stroke" />)}
                {tags && dots.map((d) => (
                  <g key={d.no} transform={`translate(${d.u * 1000} ${d.v * H})`}>
                    <ellipse rx={d.h * H * 0.32} ry={d.h * H * 0.12} fill="none" stroke={d.no === selected ? "#FFFFFF" : paints[d.team].line}
                             strokeWidth={d.no === selected ? 2.5 : 1.5} strokeDasharray={d.unseen ? "3 3" : undefined} vectorEffect="non-scaling-stroke" />
                    {(d.no === selected || d.keeper || d.assistant || d.team === "referee") && <text className="num" y={-d.h * H - 4} textAnchor="middle" fontSize={16 / Math.sqrt(wide)} fill="#FFFFFF" stroke="#0A0B0D" strokeWidth="3" paintOrder="stroke">{labelOf(d)}</text>}
                  </g>
                ))}
                {showing && dots.filter((d) => showing.nos.includes(d.no)).map(outline)}
                {ghosts.map((g) => (
                  <g key={g.no}>
                    <path d={around(g)} fill="none" style={{ stroke: "var(--acc)" }} strokeWidth={3} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    <text x={g.u * 1000} y={(g.v - g.h) * H - 8} textAnchor="middle" fontSize={16 / Math.sqrt(wide)} style={{ fill: "var(--acc)" }} stroke="#0A0B0D" strokeWidth="3" paintOrder="stroke">跟丟在這裡</text>
                  </g>
                ))}
                {lens && <circle cx={aim.u * 1000} cy={aim.v * H} r={12} fill="none" stroke="#FFFFFF" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
                <FadingTrail lines={onFilm} color={trailColor ?? "var(--acc)"} edge={trailColor && "var(--acc)"} width={3} y={(v) => (v * H) / 1000} />
                {tags && ball?.px && <circle cx={ball.px.u * 1000} cy={ball.px.v * H} r={7} fill="none" style={{ stroke: "var(--acc)" }} strokeWidth={2} strokeDasharray={ball.how !== "seen" ? "4 3" : undefined} vectorEffect="non-scaling-stroke" />}
              </svg>,
              <>
                <button type="button" className="frame-pad" style={{ cursor: lens ? "zoom-in" : "pointer" }} aria-label={lens ? "放大鏡：用方向鍵移動" : playing ? "暫停" : "播放"}
                        onPointerDown={(e) => { pointAt(e); if (pans && !lens) { drag.current = { x: e.clientX, pan: view16, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); } }}
                        onPointerMove={(e) => { pointAt(e); const d = drag.current; if (d && e.buttons && (d.moved ||= Math.abs(e.clientX - d.x) > 6)) slide(d.pan, e.clientX - d.x); }}
                        onClick={() => { const dragged = drag.current?.moved; drag.current = null; if (!dragged) toggle(); }}
                        onKeyDown={(e) => {
                          const d = lens && { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                          if (!d) return;
                          e.preventDefault(); e.stopPropagation();
                          setAim({ u: clamp(aim.u + d[0] * 0.01), v: clamp(aim.v + d[1] * 0.03) });
                        }} />
              </>,
              pans ? { width: `${wide * 100}%`, transform: `translateX(${(-view16 * (wide - 1) * 100) / wide}%)` } : undefined,
            )}
            {wait}
            {pans && <div className="screen-bar">
              <input type="range" min={0} max={1} step={0.01} value={view16} aria-label="左右看" onChange={(e) => setPan(Number(e.target.value))} style={{ "--thumb": `${100 / wide}%` } as CSSProperties} />
            </div>}
            </div>
            <div className="film-bar">
              {controls}
              <div className="film-keys" role="group" aria-label="看影片的工具">
                {gamma && <button type="button" className={raw ? "on" : ""} aria-pressed={raw} title="看沒調過顏色的畫面" onClick={() => setRaw(!raw)}>原色</button>}
                {pan !== null && <button type="button" className="on" onClick={() => setPan(null)}>跟著比賽</button>}
                {manage && lostList.length > 0 && <button type="button" title="播放 AI 跟丟一個人的那幾秒" onClick={seeLost}>看跟丟的（{lostList.length}）</button>}
                <button type="button" className={grid ? "on" : ""} aria-pressed={grid} onClick={() => setGrid(!grid)}>格線</button>
                <button type="button" className={solid ? "on" : ""} aria-pressed={solid} onClick={() => setSolid(!solid)}>3D</button>
                {stops.length > 0 && <button type="button" className={skipStops ? "on" : ""} aria-pressed={skipStops} title="受傷、慶祝、球出界的時間：播放時跳過，也不算進分析" onClick={() => setSkipStops(!skipStops)}>跳過暫停</button>}
                <IconButton icon="zoom" say="放大鏡" aria-pressed={lens} onClick={() => { setLens(!lens); setMenu(false); }} />
                <IconButton icon={full ? "shrink" : "expand"} say={full ? "回到頁面" : "放大到整個視窗"} onClick={() => setFull(!full)} />
                <IconButton icon="menu" say="選單" aria-expanded={menu} aria-controls="live-side" onClick={() => { setMenu(!menu); setLens(false); }} />
              </div>
            </div>
          </div>
          <Divider value={film} range={SPLIT} onChange={resize} />
          {heat && fit && spots && <div className="live-map"><HeatMap side={beside} paints={paints} size={size} spots={spots} our={our} people={people} selected={selected} time={time} length={length} /></div>}
          {!heat && <div className="live-map">
            {fit && <div className="map-face" onClick={(e) => { if (!(e.target as Element).closest(".live-dot")) setStack([]); }}><LivePitch size={size} dots={ghosts.length ? [...fan.dots, ...ghosts] : fan.dots} spotlight={showing?.nos} pulled={fan.pulled} fight={shown.ring} labelOf={(d) => labelOf(d, tight.has(d.no))} isNamed={(no) => playerOf(no) !== null} selected={selected} onSelect={pick}
                               ball={ball} trail={trail} trailColor={trailColor} run={ran} passes={passes} paints={paints} grid={grid} sky={sky} owner={owner && { no: owner.no, sure: hold !== null, front }} />
              <ScoreBug label="影片時間" left={<><i style={{ background: paints.ours.fill }} />{known ? "我們" : "A 隊"}</>} middle="vs" right={<><i style={{ background: paints.theirs.fill }} />{known ? "對手" : "B 隊"}</>} clock={clock(time)} />
              {stop && <span className="map-stop" role="status">{STOP_TEXT[stop.why]}</span>}
              {(counted || held2 > 0) && <span className="map-count" role="status">
                {has?.now && held2 > 0 && <span className="map-has">控球（估計） {both.map((x, i) => <Fragment key={x.s}>{i > 0 && <span className="map-bar" style={{ background: paints.theirs.fill }}><i style={{ width: `${(100 * both[0].secs) / held2}%`, background: paints.ours.fill }} /></span>}{has.now === x.s ? <b>● </b> : null}{teamWord(x.s)} {i ? 100 - Math.round((100 * both[0].secs) / held2) : Math.round((100 * both[0].secs) / held2)}%</Fragment>)}</span>}
                {flash && <b>{flash}</b>}{counted && <span>{counted}</span>}
              </span>}
              <IconButton icon="swap" className="map-swap" say={swapped ? "換回來" : "球場圖放大（和影片對調）"} aria-pressed={swapped} onClick={(e) => { e.stopPropagation(); setSwapped(!swapped); }} />
            </div>}
            {beside(<>
            <p style={{ margin: 0, minHeight: 26 }} role="status">
              {selected === null ? <span className="faint" style={{ fontSize: 13 }}>{manage ? "點一個人，可以改他的位置，或標成主審、邊審。" : "點一個人看是誰。"}白框＝寫好名字的球員。{spotNames ? "" : "沒有白框的寫追蹤編號。"}</span>
                : whoText}
            </p>
            {manage && selected !== null && (
              <div className="chips" style={{ alignItems: "center", fontSize: 14 }}>
                <label className="chips" style={{ gap: 6 }}>
                  <span>位置</span>
                  <select className="field" style={{ width: "auto" }} value={mine && !isOfficial(mine) && mine !== PLAYER ? mine : ""} onChange={(e) => mark(selected, e.target.value || null)}>
                    <option value="">{`自動${guess && !mine ? `（${guess}）` : ""}`}</option>
                    {CODES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                {Object.entries(OFFICIAL).map(([code, name]) => (
                  <button key={code} type="button" className={`btn btn-sm ${mine === code ? "btn-main" : "btn-line"}`} aria-pressed={mine === code} onClick={() => mark(selected, mine === code ? null : code)}>{name} {code}</button>
                ))}
                <span className="faint" style={{ fontSize: 13 }}>只記在這台電腦的瀏覽器。</span>
              </div>
            )}
            <div className="chips" style={{ alignItems: "center", fontSize: 14 }}>
              <span className="muted">圓圈裡寫</span>
              <div role="radiogroup" aria-label="圓圈裡寫什麼" className="seg">
                <Glide />
                <button type="button" role="radio" aria-checked={spotNames} onClick={() => setSpotNames(true)}>位置</button>
                <button type="button" role="radio" aria-checked={!spotNames} onClick={() => setSpotNames(false)}>號碼</button>
              </div>
            </div>
            {spotNames && (roles ? (
              <div className="chips" style={{ alignItems: "center", fontSize: 14 }}>
                {(our === "B" ? ["B", "A"] as const : ["A", "B"] as const).map((side) => (
                  <label key={side} className="chips" style={{ gap: 6 }}>
                    <span className="muted">{known ? (side === our ? "我們" : "對手") : `${side} 隊`}</span>
                    <select className="field" style={{ width: "auto" }} value={chosen[side] ?? ""} onChange={(e) => saveMarks(marks, { ...chosen, [side]: e.target.value || undefined })}>
                      <option value="">{`自動${roles.formation[side] && !chosen[side] ? `（${roles.formation[side]}）` : ""}`}</option>
                      {FORMATIONS.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
                    </select>
                  </label>
                ))}
                <span className="faint" style={{ fontSize: 13 }}>位置是照站的地方猜的，知道陣型的話選一下會更準。</span>
              </div>
            ) : <p className="faint" style={{ margin: 0, fontSize: 13 }}>看不出兩隊往哪邊攻，先寫號碼。點一個人可以自己選位置。</p>)}
            {refs.length === 0 && !Object.values(marks).includes("R") && manage && <p style={{ margin: 0, fontSize: 14 }}>沒有自動找到主審。點那個人，再按「主審 R」。</p>}
            <div className="legend-row">
              <span><i style={{ background: paints.ours.fill, boxShadow: `0 0 0 1px ${paints.ours.edge}` }} />{known ? "我們" : "A 隊"}</span>
              <span><i style={{ background: paints.theirs.fill, boxShadow: `0 0 0 1px ${paints.theirs.edge}` }} />{known ? "對手" : "B 隊"}</span>
              {refs.length > 0 && <span><i style={{ background: paints.referee.fill }} />R = 主審</span>}
              <span><i style={{ background: paints.other.fill }} />AR = 邊審</span>
              <span><i style={{ background: paints.unsure.fill, boxShadow: `0 0 0 1px ${paints.other.fill}` }} />暗灰 = 不確定</span>
              {keepers.length > 0 && <span><i style={{ border: `2px solid ${paints.ours.line}` }} />GK = 守門員</span>}
              <span><i style={{ background: "#FFFFFF" }} />球</span>
              {play && <span><i style={{ border: "1.5px dashed #FFFFFF" }} />虛線的球 = 看不到，大概在這裡</span>}
              {play && play.flights.some((f) => f.top > 1) && <span><i style={{ background: "#FFFFFF", margin: "0 4px", boxShadow: "0 0 0 2px var(--bg), 0 0 0 4px #FFFFFF" }} />球在空中，越高越大（高度是推算的）</span>}
              <span><i style={{ border: `2px dashed ${paints.ours.line}` }} />虛線 = 被前面的人擋住，位置是推的</span>
            </div>
            {play && play.flights.length > 0 ? (
              <div className="chips" style={{ alignItems: "center", fontSize: 14 }}>
                <label className="chips" style={{ gap: 6, alignItems: "center", cursor: "pointer" }}><input type="checkbox" checked={passesOn} onChange={(e) => setPassesOn(e.target.checked)} />最近的傳球線</label>
                {touches.length > 0 && <span className="muted">最近碰球：<span className="num">{touches.map((t) => labelOf({ no: t.no, team: "other", at: t.at, u: 0, v: 0, h: 0, keeper: keeperAt(keepers, t.no, t.to) !== null })).join(" → ")}</span></span>}
              </div>
            ) : <p className="faint" style={{ margin: 0, fontSize: 13 }}>這個檔案裡沒有比賽用的球。用新版重新分析一次，就看得到球和傳球線。</p>}
            {suggested.length > 0 && <MatchEvents said={said} save={saveSaid} events={suggested} side={(s) => (s === "A" || s === "B" ? sideName(s) : s === "ours" ? "我們這隊" : "對手")}
              who={(no) => { const p = playerOf(no); return p ? nameOf(p.id) : `編號 ${no}`; }} onReplay={replay} />}
            {manage && selected === null && waiting.length > 0 && (
              <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <p style={{ margin: 0 }}>還有 <b className="num">{waiting.length}</b> 個編號沒有名字{named > 0 && <>（寫好 <span className="num">{named}</span> 個）</>}。一次看一個，按他是誰就好。</p>
                {!known && <p className="faint" style={{ margin: 0, fontSize: 13 }}>先在下面選「哪一隊是我們」，就不會問到對手。</p>}
                <div><button type="button" className="btn btn-main btn-sm" onClick={() => goNext(skipped)}>開始寫名字</button></div>
              </div>
            )}
            {!naming && whoPanel}
            {unsure.length > 0 && (
              <div className="chips" style={{ alignItems: "center" }}>
                <span>AI 沒把握的地方有 <b className="num">{unsure.length}</b> 個，播到的時候會提醒你。</span>
                <button type="button" className="btn btn-line btn-sm" onClick={() => { const x = nextUnsure(unsure, time); if (x) lookAt(x); }}>跳到下一個</button>
              </div>
            )}
            {manage && tooMany.length > 0 && (
              <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <p style={{ margin: 0 }}>一隊最多 11 個人，這些編號是多出來的，先畫成暗灰色。他是場上球員嗎？</p>
                {tooMany.slice(0, 5).map((x) => (
                  <div key={x.no} className="chips" style={{ alignItems: "center" }}>
                    <span style={{ fontSize: 14 }}>編號 <b className="num">{x.no}</b>（{sideName(x.side)}，<span className="num">{clock(x.t)}</span>）</span>
                    <button type="button" className="btn btn-line btn-sm" onClick={() => { const u = unsure.find((y) => y.id === `extra-${x.no}`); if (u) lookAt(u); else showAt(x.no, x.t); }}>看那一刻</button>
                    <button type="button" className="btn btn-line btn-sm" onClick={() => replay(x.no, x.t)}>重播</button>
                    <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => mark(x.no, PLAYER)}>是球員</button>
                    <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={() => { void outOf(x.track); }}>不是球員</button>
                  </div>
                ))}
              </div>
            )}
            {manage && twice.length > 0 && (
              <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <p style={{ margin: 0 }}>有人同時出現在兩個地方，其中一個應該選錯了：</p>
                {twice.slice(0, 5).map((d) => (
                  <div key={`${d.a}-${d.b}`} className="chips" style={{ alignItems: "center" }}>
                    <span style={{ fontSize: 14 }}>{nameOf(d.player)}：編號 <b className="num">{d.a}</b> 和 <b className="num">{d.b}</b></span>
                    <button type="button" className="btn btn-line btn-sm" onClick={() => { setNaming(true); onAsk(null); showAt(d.b, d.t); }}>看那一刻</button>
                    <button type="button" className="btn btn-line btn-sm" onClick={() => replay(d.b, d.t, d.a)}>重播</button>
                  </div>
                ))}
              </div>
            )}
            <div className="chips" style={{ alignItems: "center" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14 }}>
                <input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} style={{ width: 18, height: 18 }} />影片上也圈出來
              </label>
              <button type="button" className="btn btn-line btn-sm" onClick={() => { video.current?.pause(); setMarking(true); }}>調整場地的點</button>
            </div>
            {manage && plan.cuts.length > 0 && (
              <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <p style={{ margin: 0 }}>這些編號一段是球員、一段是主審，切開才不會算錯：</p>
                {plan.cuts.map((c) => (
                  <div key={c.track.id} className="stack" style={{ gap: 6 }}>
                    <span style={{ fontSize: 14 }}>編號 <b className="num">{c.track.track_no}</b>：<span className="num">{clock(c.at)}</span> {c.refFirst ? "之前是主審，之後是球員" : "之前是球員，之後是主審"}</span>
                    <div className="chips">
                      <button type="button" className="btn btn-main btn-sm" disabled={busy} onClick={() => { void cut(c); }}>切開</button>
                      <button type="button" className="btn btn-line btn-sm" onClick={() => showAt(c.track.track_no, Math.max(0, c.at - 2))}>先看那一刻</button>
                      <button type="button" className="btn btn-line btn-sm" onClick={() => replay(c.track.track_no, c.at)}>重播</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {manage && wrong.length > 0 && (
              <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 12 }}>
                <p style={{ margin: 0 }}>這 <b className="num">{wrong.length}</b> 個編號應該不是場上球員（一直在邊線或場外，或是主審）：<span className="num">{wrong.map((t) => t.track_no).join("、")}</span></p>
                <div><button type="button" className="btn btn-main btn-sm" disabled={busy} onClick={() => { void moveOut(); }}>都改成「不是場上球員」</button></div>
                <p className="faint" style={{ margin: 0, fontSize: 13 }}>點圖上的編號可以先看是誰。改錯了，在下面的編號清單勾起來就能移回去。</p>
              </div>
            )}
            </>)}
          </div>}
        </div>
        </div>
      )}
    </div>
  );
}
