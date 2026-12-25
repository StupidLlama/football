"use client";
// v3.2 球場圖上點到的這個人是誰：放大的畫面＋一排球員，按一下就存，接著問下一個。
import { useEffect, useRef, type RefObject } from "react";
import type { Dot } from "@/lib/livemap";

const W = 132, H = 176;   // 放大畫面的大小（CSS 像素）

/** 影片裡這個人的放大畫面，跟著影片動。畫面只在這個瀏覽器裡，不存也不上傳。 */
export function CloseUp({ video, dot, tick }: { video: RefObject<HTMLVideoElement | null>; dot: Dot | null; tick: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = video.current, c = canvas.current?.getContext("2d");
    if (!el || !c) return;
    c.fillStyle = "#0B1220";
    c.fillRect(0, 0, W * 2, H * 2);
    if (!dot || !el.videoWidth) return;
    const h = dot.h * el.videoHeight * 1.7, w = (h * W) / H;
    c.imageSmoothingQuality = "high";
    c.drawImage(el, dot.u * el.videoWidth - w / 2, (dot.v - dot.h / 2) * el.videoHeight - h / 2, w, h, 0, 0, W * 2, H * 2);
  }, [video, dot, tick]);
  return <canvas ref={canvas} width={W * 2} height={H * 2} className="close-up" role="img" aria-label="這個人的放大畫面" />;
}

export type Choice = { id: string; label: string; here: boolean };

export function PlayerChoices({ players, current, busy, onPick }: {
  players: Choice[]; current: string | null; busy: boolean; onPick: (id: string) => void;
}) {
  // 這一刻已經在場上別的地方的人排後面：不可能是他（除非之前選錯）
  const sorted = [...players].sort((a, b) => Number(a.here) - Number(b.here));
  return (
    <div className="who-list" role="group" aria-label="選這個人是哪位球員">
      {sorted.map((p) => (
        <button key={p.id} type="button" className={`who${p.id === current ? " on" : ""}${p.here ? " here" : ""}`} disabled={busy}
                aria-pressed={p.id === current} title={p.here ? "這一刻已經在場上別的地方" : undefined} onClick={() => onPick(p.id)}>
          {p.label}
        </button>
      ))}
    </div>
  );
}
