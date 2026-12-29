"use client";
// v3.2 場地校正：在影片畫面上點場地的角、中線、禁區角。點滿 6 個就把球場線畫回畫面上，疊得準不準一眼看得出來。
import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react";
import { findPitchGently, MAYBE, SURE } from "@/lib/find-pitch";
import { FULL_SIZE, LANDMARKS, MIN_CLICKS, pitchLines, toFrame, type Click, type Fit, type Size, type XY } from "@/lib/pitch";
import { PitchBase } from "./live-pitch";

const ZOOM = 170;     // 放大鏡幾個 CSS 像素
const PEEK = 0.022;   // 放大鏡看畫面寬度的幾成

const LOOK = 2048;     // 自動找線時把畫面縮到幾個像素寬

const nameOf = (id: string) => LANDMARKS.find((l) => l.id === id)?.name ?? id;

/** 校正結果疊在影片上的線（SVG，座標 = 畫面比例 × 1000）。 */
export function LinesOnFrame({ fit, aspect }: { fit: Fit; aspect: number }) {
  const H = 1000 / aspect, paths: string[] = [];
  for (const line of pitchLines(fit.camera.size)) {
    let d = "", pen = false, last: XY | null = null;
    for (const [x, y] of line) {
      const f: XY | null = toFrame(fit.camera, x, y);
      const ok: boolean = f !== null && f[0] > -0.5 && f[0] < 1.5 && f[1] > -1 && f[1] < 2 && !(last && Math.abs(f[0] - last[0]) > 0.4);
      if (f && ok) d += `${pen ? "L" : "M"}${(f[0] * 1000).toFixed(1)} ${(f[1] * H).toFixed(1)}`;
      pen = ok; last = ok ? f : null;
    }
    paths.push(d);
  }
  return <path d={paths.join("")} fill="none" stroke="#F59E0B" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeOpacity="0.9" />;
}

export function PitchPoints({ video, aspect, clicks, setClicks, size, setSize, fit, onDone, sorting, frame }: {
  video: RefObject<HTMLVideoElement | null>; aspect: number; clicks: Click[]; setClicks: (c: Click[]) => void;
  size: Size; setSize: (s: Size) => void; fit: Fit | null; onDone: () => void; sorting: boolean;
  /** 影片畫面（上層負責放 video），overlay 疊在上面 */
  frame: (overlay: ReactNode, cover: ReactNode) => ReactNode;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [at, setAt] = useState<{ u: number; v: number; left: number; top: number } | null>(null);
  const drag = useRef<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = new Set(clicks.map((c) => c.id));
  const open = LANDMARKS.filter((l) => !done.has(l.id) && !skipped.has(l.id));
  const now = chosen ?? open.find((l) => l.main)?.id ?? null;
  const H = 1000 / aspect;
  // ---- 自動找場地線（v3.4）：第一次打開、還沒點過任何點就自己找；畫面只在這台裝置上算 ----
  const [auto, setAuto] = useState<"idle" | "busy" | "sure" | "maybe" | "none">("idle");
  const alive = useRef(true), given = useRef<Click[] | null>(null), latest = useRef({ clicks, setClicks });
  latest.current = { clicks, setClicks };
  const untouched = given.current !== null && given.current === clicks;      // 自動找的點還沒動過：點和線一定對得上，「差幾公尺」沒有意義
  const search = async () => {
    const el = video.current;
    if (!el?.videoWidth) return;
    setAuto("busy");
    const width = Math.min(LOOK, el.videoWidth), height = Math.round((width * el.videoHeight) / el.videoWidth), c = document.createElement("canvas");
    c.width = width; c.height = height;
    try {
      const pen = c.getContext("2d", { willReadFrequently: true })!;
      pen.imageSmoothingQuality = "high";
      pen.drawImage(el, 0, 0, width, height);
      const had = latest.current.clicks, found = await findPitchGently({ data: pen.getImageData(0, 0, width, height).data, width, height }, size, () => !alive.current);
      if (!alive.current) return;
      if (!found || found.share < MAYBE) { setAuto("none"); return; }
      if (latest.current.clicks === had) { const main = found.clicks.filter((k) => LANDMARKS.some((l) => l.id === k.id && l.main)); given.current = main; latest.current.setClicks(main); setSkipped(new Set()); setChosen(null); }      // 找的時候自己點了，就聽使用者的
      setAuto(found.share >= SURE ? "sure" : "maybe");
    } catch { if (alive.current) setAuto("none"); }
  };
  useEffect(() => {
    alive.current = true;
    const el = video.current, go = () => { if (latest.current.clicks.length === 0) void search(); };
    if (el && el.readyState >= 2) go(); else el?.addEventListener("loadeddata", go, { once: true });
    return () => { alive.current = false; el?.removeEventListener("loadeddata", go); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video]);

  const where = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), v = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
    return { u, v, b };
  };
  const peek = (u: number, v: number) => {
    const el = video.current, c = canvas.current?.getContext("2d");
    if (!el || !c || !el.videoWidth) return;
    const s = Math.max(48, el.videoWidth * PEEK);
    c.fillStyle = "#000"; c.fillRect(0, 0, ZOOM, ZOOM);
    c.drawImage(el, u * el.videoWidth - s / 2, v * el.videoHeight - s / 2, s, s, 0, 0, ZOOM, ZOOM);
    c.strokeStyle = "#F59E0B"; c.lineWidth = 1; c.beginPath();
    c.moveTo(ZOOM / 2, 0); c.lineTo(ZOOM / 2, ZOOM); c.moveTo(0, ZOOM / 2); c.lineTo(ZOOM, ZOOM / 2); c.stroke();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const { u, v, b } = where(e), x = u * b.width, y = v * b.height;
    // 放大鏡放在手指／滑鼠上方，碰到邊就換邊；不擋住正在點的地方
    setAt({ u, v, left: Math.min(Math.max(0, x - ZOOM / 2), Math.max(0, b.width - ZOOM)), top: y - ZOOM - 28 });
    peek(u, v);
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { u, v, b } = where(e);
    const near = clicks.find((c) => Math.hypot((c.u - u) * b.width, (c.v - v) * b.height) < 9);
    drag.current = near?.id ?? now;
    move(e);
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const id = drag.current;
    drag.current = null;
    if (e.pointerType !== "mouse") setAt(null);
    if (!id) return;
    const { u, v } = where(e);
    setClicks([...clicks.filter((c) => c.id !== id), { id, u, v }]);
    if (id === chosen) setChosen(null);
  };
  const drop = (id: string) => { setClicks(clicks.filter((c) => c.id !== id)); setChosen(id); };
  const num = (v: string, lo: number, hi: number, old: number) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : old; };

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div>
        {auto !== "idle" && (
          <p style={{ margin: "0 0 6px", fontWeight: 600 }} role="status">
            {auto === "busy" ? "正在自動找場地線，大約 10～20 秒…" : auto === "sure" ? "場地線找到了。看一下橘線有沒有疊在白線上，歪掉的點直接拖。"
              : auto === "maybe" ? "找到了，但不太確定。請檢查橘線，把歪掉的點拖到白線上。" : "自動找不到場地線，請照下面的步驟自己點。"}
          </p>
        )}
        <p style={{ margin: 0, fontWeight: 600 }}>
          {now ? <>點影片上的：<span style={{ color: "var(--blue)" }}>{nameOf(now)}</span></> : "點完了。想更準可以在小球場圖上再選幾個點"}
        </p>
        <p className="faint" style={{ margin: "2px 0 0", fontSize: 13 }}>
          點在白線的正中間，會有放大鏡。至少 {MIN_CLICKS} 個，10 個左右最準；點歪了就直接拖。鏡頭要固定不動，所以一支影片只要點一次。
        </p>
      </div>

      {frame(
        <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" className="frame-svg" aria-hidden>
          {fit && <LinesOnFrame fit={fit} aspect={aspect} />}
          {clicks.map((c) => (
            <g key={c.id} transform={`translate(${c.u * 1000} ${c.v * H})`}>
              <path d="M-7 0H7M0-7V7" stroke={c.id === fit?.suspect ? "#FB7185" : "#4ADE80"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </g>
          ))}
        </svg>,
        <div className="frame-pad" onPointerDown={down} onPointerMove={move} onPointerUp={up}
             onPointerCancel={() => { drag.current = null; setAt(null); }} onPointerLeave={() => { if (!drag.current) setAt(null); }}>
          <canvas ref={canvas} width={ZOOM} height={ZOOM} className="loupe" aria-hidden
                  style={at ? { left: at.left, top: at.top } : { visibility: "hidden" }} />
        </div>,
      )}

      <div className="chips">
        <button type="button" className="btn btn-line btn-sm" disabled={auto === "busy"} onClick={() => void search()}>{auto === "busy" ? "尋找中…" : "自動找場地線"}</button>
        {now && <button type="button" className="btn btn-line btn-sm" onClick={() => { setSkipped(new Set([...skipped, now])); setChosen(null); }}>看不到，跳過</button>}
        {clicks.length > 0 && <button type="button" className="btn btn-line btn-sm" onClick={() => drop(clicks[clicks.length - 1].id)}>重點上一個</button>}
        {clicks.length > 0 && <button type="button" className="btn btn-text btn-sm" onClick={() => { setClicks([]); setSkipped(new Set()); setChosen(null); }}>全部重來</button>}
      </div>

      <div className="points-side">
        <PitchBase size={size} label="球場上可以點的位置，選一個再到影片上點">
          {LANDMARKS.map((l) => {
            const [x, y] = l.at(size), ok = done.has(l.id), cur = l.id === now;
            return (
              <g key={l.id} role="button" tabIndex={0} aria-label={`${l.name}${ok ? "（點過了）" : ""}`} aria-pressed={cur} className="live-dot"
                 onClick={() => setChosen(l.id)}
                 onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setChosen(l.id); } }}
                 transform={`translate(${x} ${size.width - y})`}>
                <circle r={3.4} fill="transparent" />
                <circle r={cur ? 2.2 : l.main || ok ? 1.5 : 1} fill={cur ? "#3B82F6" : ok ? "#4ADE80" : "#0A0B0D"}
                        stroke={cur ? "#FFFFFF" : ok ? "#4ADE80" : "#B6C2D6"} strokeWidth="0.45" />
              </g>
            );
          })}
        </PitchBase>
        <div className="stack" style={{ gap: 10 }}>
          <p style={{ margin: 0 }} role="status">
            {clicks.length < MIN_CLICKS ? <>點了 <span className="num">{clicks.length}</span> 個，再 <span className="num">{MIN_CLICKS - clicks.length}</span> 個就能算</>
              : !fit ? "這些點擠在一起或排成一直線，算不出來。多點幾個不同邊的"
              : untouched ? "橘線應該疊在白線上。都對得上就可以按完成" : <>橘線應該疊在白線上。平均差 <span className="num">{fit.mean.toFixed(1)}</span> 公尺{fit.mean <= 1 ? "，很準" : fit.mean <= 2.5 ? "，可以用" : "，差太多了，檢查一下有沒有點錯"}</>}
          </p>
          {fit?.suspect && (
            <p style={{ margin: 0 }}>
              「{nameOf(fit.suspect)}」可能點錯了 <button type="button" className="btn btn-line btn-sm" onClick={() => drop(fit.suspect!)}>重點這個</button>
            </p>
          )}
          <p className="faint" style={{ margin: 0, fontSize: 13, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            球場大小：長 <input className="field num" style={{ width: 72 }} inputMode="decimal" aria-label="球場長度（公尺）" key={`l${size.length}`} defaultValue={size.length}
              onBlur={(e) => setSize({ ...size, length: num(e.target.value, 80, 120, size.length) })} />
            寬 <input className="field num" style={{ width: 72 }} inputMode="decimal" aria-label="球場寬度（公尺）" key={`w${size.width}`} defaultValue={size.width}
              onBlur={(e) => setSize({ ...size, width: num(e.target.value, 45, 90, size.width) })} /> 公尺（標準 {FULL_SIZE.length}×{FULL_SIZE.width}）
          </p>
          <p style={{ margin: 0 }}><button type="button" className="btn btn-main" disabled={!fit || sorting} onClick={onDone}>{sorting ? "整理整場比賽中…" : "完成，看球場圖"}</button></p>
        </div>
      </div>
    </div>
  );
}
