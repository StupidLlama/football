"use client";
// v3.3 滑鼠停在影片上：旁邊出現那個地方放大的畫面。從電腦裡的影片即時畫，不存、不上傳，也不讀回畫面內容。
import { useEffect, useRef, type RefObject } from "react";

const W = 240, H = 180, GAP = 18, ZOOM = 3;

export function Magnifier({ video }: { video: RefObject<HTMLVideoElement | null> }) {
  const lens = useRef<HTMLCanvasElement>(null), mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = video.current, box = lens.current, area = mark.current, frame = box?.parentElement, c = box?.getContext("2d");
    if (!el || !box || !area || !frame || !c) return;
    let raf = 0, at: [number, number] | null = null, dirty = false, seen = -1;
    const draw = () => {
      raf = 0;
      if (!at) return;
      if ((dirty || el.currentTime !== seen) && el.videoWidth && !el.seeking) {
        dirty = false; seen = el.currentTime;
        const k = el.videoWidth / frame.clientWidth, w = (W / ZOOM) * k, h = (H / ZOOM) * k;
        c.fillStyle = "#0A0B0D"; c.fillRect(0, 0, box.width, box.height);
        c.imageSmoothingQuality = "high";
        c.drawImage(el, at[0] * k - w / 2, at[1] * k - h / 2, w, h, 0, 0, box.width, box.height);
      }
      raf = requestAnimationFrame(draw);
    };
    const hide = () => { at = null; box.classList.remove("on"); area.classList.remove("on"); cancelAnimationFrame(raf); raf = 0; };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" || (e.target as Element).closest("[data-no-zoom]")) { hide(); return; }
      const b = frame.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      at = [x, y]; dirty = true;
      const left = x + GAP + W > b.width ? x - GAP - W : x + GAP, top = Math.min(Math.max(4, y - H / 2), Math.max(4, b.height - H - 4));
      box.style.transform = `translate(${Math.max(4, left)}px, ${top}px)`;
      area.style.transform = `translate(${x - W / ZOOM / 2}px, ${y - H / ZOOM / 2}px)`;
      box.classList.add("on"); area.classList.add("on");
      if (!raf) raf = requestAnimationFrame(draw);
    };
    frame.addEventListener("pointermove", move);
    frame.addEventListener("pointerleave", hide);
    return () => { hide(); frame.removeEventListener("pointermove", move); frame.removeEventListener("pointerleave", hide); };
  }, [video]);
  return (
    <>
      <span ref={mark} className="zoom-area" style={{ width: W / ZOOM, height: H / ZOOM }} aria-hidden="true" />
      <canvas ref={lens} width={W * 2} height={H * 2} className="zoom-lens" style={{ width: W, height: H }} aria-hidden="true" />
    </>
  );
}
