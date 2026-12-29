"use client";
// v3.4 看影片用的工具（Evan 2026-12-29）：特寫（球、點到的人、放大鏡指的地方）、影片和球場圖中間可以拖的分隔線。
// 畫面都從瀏覽器裡的影片即時畫，不存、不上傳。
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

const DARK = "#0A0B0D";
const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------- 特寫：平常跟著球；點了人就看他；開著放大鏡就看滑鼠指的地方 ----------

const TALL = 0.035;       // 平常看多高（畫面寬度的幾分之幾）：全景 4096 寬 ≈ 143 個像素，球約 10 個像素
const ZOOMS = [0.5, 1, 1.5, 2.5];

/** who = 現在看的是誰（換了就忘掉上一個最後在哪）；at = 看畫面上哪裡，看不到是 null（was = 那就看最後在哪）；tall = 看多高（畫面高度的幾分之幾）。 */
export function CloseView({ video, who, at, was, tall, ring, caption, time, tick }: {
  video: RefObject<HTMLVideoElement | null>; who: string; at: { u: number; v: number } | null; was?: { u: number; v: number }; tall?: number; ring: boolean; caption: ReactNode; time: number; tick: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), last = useRef<{ who: string; u: number; v: number; tall?: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const look = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    look.observe(el);
    return () => look.disconnect();
  }, []);
  const u = at?.u, v = at?.v, wasU = was?.u, wasV = was?.v, lost = at === null;
  useEffect(() => {
    const el = video.current, c = canvas.current?.getContext("2d");
    if (!el || !c || !size.w || !size.h || !el.videoWidth) return;
    if (u !== undefined && v !== undefined) last.current = { who, u, v, tall };
    const spot = last.current?.who === who ? last.current : wasU !== undefined && wasV !== undefined ? { u: wasU, v: wasV, tall } : null;
    c.globalAlpha = 1;
    c.clearRect(0, 0, size.w * 2, size.h * 2);
    if (!spot) return;                    // 還沒有東西看：留下空的框
    c.fillStyle = DARK; c.fillRect(0, 0, size.w * 2, size.h * 2);
    const h = (spot.tall ? spot.tall * el.videoHeight : el.videoWidth * TALL) / ZOOMS[zoom], w = (h * size.w) / size.h, k = (size.h * 2) / h;
    c.imageSmoothingQuality = "high";
    c.globalAlpha = lost ? 0.35 : 1;      // 看不到：留在最後看到的地方，變暗
    c.drawImage(el, spot.u * el.videoWidth - w / 2, spot.v * el.videoHeight - h / 2, w, h, 0, 0, size.w * 2, size.h * 2);
    if (ring) { c.strokeStyle = getComputedStyle(c.canvas).getPropertyValue("--acc"); c.lineWidth = 3; c.beginPath(); c.arc(size.w, size.h, Math.max(20, el.videoWidth * 0.0035 * k), 0, Math.PI * 2); c.stroke(); }
  }, [video, who, u, v, wasU, wasV, tall, lost, ring, size, zoom, time, tick]);
  return (
    <figure className="close-view">
      <canvas ref={canvas} width={size.w * 2} height={size.h * 2} aria-hidden />
      <figcaption role="status">{caption}</figcaption>
      <div className="view-keys">
        <button type="button" aria-label="縮小" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>−</button>
        <button type="button" aria-label="放大" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}>+</button>
      </div>
    </figure>
  );
}

// ---------- 分隔線：一般影片（16:9）左右排時，影片和球場圖誰大一點 ----------

/** value = 影片佔幾成寬（%）。 */
export function Divider({ value, range, onChange }: { value: number; range: readonly [number, number]; onChange: (v: number) => void }) {
  const from = useRef<{ at: number; value: number; wide: number } | null>(null);
  const set = (v: number) => onChange(between(v, range[0], range[1]));
  return (
    <div className="divider" role="separator" tabIndex={0} aria-label="影片和球場圖的大小" aria-orientation="vertical"
         aria-valuemin={range[0]} aria-valuemax={range[1]} aria-valuenow={Math.round(value)}
         onPointerDown={(e) => { from.current = { at: e.clientX, value, wide: e.currentTarget.parentElement!.clientWidth }; e.currentTarget.setPointerCapture(e.pointerId); }}
         onPointerMove={(e) => { const f = from.current; if (f) set(f.value + ((e.clientX - f.at) / f.wide) * 100); }}
         onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
         onKeyDown={(e) => {
           const d = e.key === "ArrowLeft" ? -3 : e.key === "ArrowRight" ? 3 : 0;
           if (!d) return;
           e.preventDefault(); e.stopPropagation(); set(value + d);
         }}><i aria-hidden /></div>
  );
}
