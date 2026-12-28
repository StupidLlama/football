"use client";
// v3.4 看影片用的三個工具（Evan 2026-12-29）：可以拖的放大鏡、一直跟著球的特寫、影片和球場圖中間可以拖的分隔線。
// 畫面都從瀏覽器裡的影片即時畫，不存、不上傳。
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { BallAt } from "@/lib/ball";
import type { Dot } from "@/lib/livemap";
import { IconButton } from "./icon-button";

const DARK = "#0A0B0D";
const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------- 放大鏡：放在影片上想看的地方，會留在那裡 ----------

const LENS = { w: 240, h: 176 }, ZOOMS = [2, 3, 4, 6];

export function Lens({ video, onClose }: { video: RefObject<HTMLVideoElement | null>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), glass = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState({ u: 0.5, v: 0.5 });
  const [zoom, setZoom] = useState(3);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => {
    const el = video.current, c = glass.current?.getContext("2d"), frame = box.current?.parentElement;
    if (!el || !c || !frame) return;
    let raf = 0, seen = -1, wide = 0;
    const draw = () => {
      if (el.videoWidth && !el.seeking && (el.currentTime !== seen || frame.clientWidth !== wide)) {
        seen = el.currentTime; wide = frame.clientWidth;
        const w = ((box.current!.clientWidth / zoom) * el.videoWidth) / wide, h = (w * LENS.h) / LENS.w;
        c.fillStyle = DARK; c.fillRect(0, 0, LENS.w * 2, LENS.h * 2);
        c.imageSmoothingQuality = "high";
        c.drawImage(el, at.u * el.videoWidth - w / 2, at.v * el.videoHeight - h / 2, w, h, 0, 0, LENS.w * 2, LENS.h * 2);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [video, at, zoom]);
  const move = (u: number, v: number) => setAt({ u: between(u, 0, 1), v: between(v, 0, 1) });
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("button")) return;
    const f = e.currentTarget.parentElement!.getBoundingClientRect();
    grab.current = { dx: e.clientX - f.left - at.u * f.width, dy: e.clientY - f.top - at.v * f.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!grab.current) return;
    const f = e.currentTarget.parentElement!.getBoundingClientRect();
    move((e.clientX - f.left - grab.current.dx) / f.width, (e.clientY - f.top - grab.current.dy) / f.height);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || e.target !== e.currentTarget) return;
    e.preventDefault(); e.stopPropagation();
    move(at.u + d[0] * 0.02, at.v + d[1] * 0.04);
  };
  const step = (n: number) => setZoom((z) => ZOOMS[between(ZOOMS.indexOf(z) + n, 0, ZOOMS.length - 1)]);
  return (
    <div ref={box} className="lens" tabIndex={0} role="group" aria-label={`放大鏡，${zoom} 倍，可以拖，也可以用方向鍵移動`} style={{ left: `${at.u * 100}%`, top: `${at.v * 100}%`, aspectRatio: `${LENS.w} / ${LENS.h}` }}
         onPointerDown={down} onPointerMove={drag} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }} onKeyDown={key}>
      <canvas ref={glass} width={LENS.w * 2} height={LENS.h * 2} aria-hidden />
      <div className="lens-keys">
        <button type="button" aria-label="縮小" disabled={zoom === ZOOMS[0]} onClick={() => step(-1)}>−</button>
        <span className="num">{zoom} 倍</span>
        <button type="button" aria-label="放大" disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)}>+</button>
        <IconButton icon="close" say="關掉放大鏡" size={16} onClick={onClose} />
      </div>
    </div>
  );
}

// ---------- 球的特寫：一直跟著球 ----------

const SPAN = 1 / 20;      // 看畫面寬度的幾分之幾（全景 4096 寬 ≈ 205 個像素，球約 10 個像素）

/** holder = 看不到球、但大概在誰腳下時的那個人。 */
export function BallView({ video, ball, holder, name, tick }: { video: RefObject<HTMLVideoElement | null>; ball: BallAt | null; holder: Dot | null; name: string; tick: number }) {
  const canvas = useRef<HTMLCanvasElement>(null), last = useRef<{ u: number; v: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const look = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    look.observe(el);
    return () => look.disconnect();
  }, []);
  const px = ball?.px ?? (holder ? { u: holder.u, v: holder.v - holder.h * 0.2 } : null);
  const u = px?.u, v = px?.v, lost = px === null, stay = ball?.how === "stay", seen = Boolean(ball?.px) && !stay;
  useEffect(() => {
    const el = video.current, c = canvas.current?.getContext("2d");
    if (!el || !c || !size.w || !size.h || !el.videoWidth) return;
    if (u !== undefined && v !== undefined) last.current = { u, v };
    const at = last.current;
    c.globalAlpha = 1;
    c.fillStyle = DARK; c.fillRect(0, 0, size.w * 2, size.h * 2);
    if (!at) return;
    const w = el.videoWidth * SPAN, h = (w * size.h) / size.w, k = (size.w * 2) / w;
    c.imageSmoothingQuality = "high";
    c.globalAlpha = lost ? 0.35 : 1;      // 看不到球：留在最後看到的地方，變暗
    c.drawImage(el, at.u * el.videoWidth - w / 2, at.v * el.videoHeight - h / 2, w, h, 0, 0, size.w * 2, size.h * 2);
    if (seen) { c.strokeStyle = "#FFFFFF"; c.lineWidth = 3; c.beginPath(); c.arc(size.w, size.h, Math.max(20, el.videoWidth * 0.0035 * k), 0, Math.PI * 2); c.stroke(); }
  }, [video, u, v, lost, seen, size, tick]);
  return (
    <figure className="ball-view">
      <canvas ref={canvas} width={size.w * 2} height={size.h * 2} aria-hidden />
      <figcaption>{seen ? "球" : stay ? "球應該還在這裡" : holder ? `大概在 ${name} 腳下` : "看不到球"}</figcaption>
    </figure>
  );
}

// ---------- 分隔線：影片和球場圖誰大一點 ----------

/** value = 影片佔幾成寬（%）。across = 左右排（拖左右），不然是上下排（拖上下，影片矮一點球場圖就大一點）。 */
export function Divider({ value, range, across, aspect, onChange }: { value: number; range: readonly [number, number]; across: boolean; aspect: number; onChange: (v: number) => void }) {
  const from = useRef<{ at: number; value: number; wide: number } | null>(null);
  const set = (v: number) => onChange(between(v, range[0], range[1]));
  return (
    <div className="divider" role="separator" tabIndex={0} aria-label="影片和球場圖的大小" aria-orientation={across ? "vertical" : "horizontal"}
         aria-valuemin={range[0]} aria-valuemax={range[1]} aria-valuenow={Math.round(value)}
         onPointerDown={(e) => { from.current = { at: across ? e.clientX : e.clientY, value, wide: e.currentTarget.parentElement!.clientWidth }; e.currentTarget.setPointerCapture(e.pointerId); }}
         onPointerMove={(e) => { const f = from.current; if (f) set(f.value + ((((across ? e.clientX : e.clientY) - f.at) * (across ? 1 : aspect)) / f.wide) * 100); }}
         onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
         onKeyDown={(e) => {
           const d = e.key === (across ? "ArrowLeft" : "ArrowUp") ? -3 : e.key === (across ? "ArrowRight" : "ArrowDown") ? 3 : 0;
           if (!d) return;
           e.preventDefault(); e.stopPropagation(); set(value + d);
         }}><i aria-hidden /></div>
  );
}
