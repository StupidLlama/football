"use client";
// v3.3 影片控制列：中間一顆大的播放／暫停，兩邊倒退、快轉 5 秒；時間軸在上面整條。圖示自己畫（SVG），不用外掛。
import { clock } from "@/lib/video";

const SPEEDS = [0.5, 1, 2, 4];

/** 繞一圈的箭頭，裡面寫 5。forward = 快轉（往右繞）。 */
function JumpIcon({ forward }: { forward: boolean }) {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden focusable="false">
      <g transform={forward ? undefined : "matrix(-1 0 0 1 34 0)"} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M25.5 9.2A12 12 0 1 0 29 17.5" /><path d="M26.4 3.6v6.2h-6.2" />
      </g>
      <text x="17" y="18" textAnchor="middle" dominantBaseline="central" className="num" fontSize="14" fontWeight="600" fill="currentColor">5</text>
    </svg>
  );
}

export function PlayBar({ playing, time, length, speed, stops = [], onToggle, onSeek, onJump, onSpeed }: {
  playing: boolean; time: number; length: number; speed: number; /** 比賽暫停的幾段：時間軸上變暗 */ stops?: { from: number; to: number }[]; onToggle: () => void; onSeek: (t: number) => void; onJump: (seconds: number) => void; onSpeed: (s: number) => void;
}) {
  const end = length || 1, at = Math.min(time, end);
  const pc = (t: number) => `${(Math.min(t, end) / end) * 100}%`;
  const dim = stops.map((s) => `linear-gradient(to right, transparent ${pc(s.from)}, rgba(10, 11, 13, .7) ${pc(s.from)} ${pc(s.to)}, transparent ${pc(s.to)}), `).join("");
  return (
    <div className="play-bar">
      <input type="range" min={0} max={end} step={0.1} value={at} aria-label="影片時間" aria-valuetext={clock(time)}
             style={{ background: `${dim}linear-gradient(to right, var(--main) ${pc(at)}, var(--line-2) 0)` }} onChange={(e) => onSeek(Number(e.target.value))} />
      <span className="num play-time">{clock(time)} <span className="faint">/ {clock(length)}</span></span>
      <div className="play-keys">
        <button type="button" className="play-jump" aria-label="倒退 5 秒" title="倒退 5 秒（← 鍵）" onClick={() => onJump(-5)}><JumpIcon forward={false} /></button>
        <button type="button" className="play-main" aria-label={playing ? "暫停" : "播放"} title={playing ? "暫停（空白鍵）" : "播放（空白鍵）"} onClick={onToggle}>
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden focusable="false" fill="currentColor">
            {playing ? <><rect x="6.5" y="4.5" width="5.5" height="19" rx="1.6" /><rect x="16" y="4.5" width="5.5" height="19" rx="1.6" /></>
              : <path d="M9 5.4c0-1.3 1.4-2 2.5-1.4l12 8.6c.9.7.9 2 0 2.7l-12 8.6C10.4 24.6 9 23.9 9 22.6z" />}
          </svg>
        </button>
        <button type="button" className="play-jump" aria-label="快轉 5 秒" title="快轉 5 秒（→ 鍵）" onClick={() => onJump(5)}><JumpIcon forward /></button>
      </div>
      <select className="field play-speed" aria-label="播放速度" value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
        {SPEEDS.map((s) => <option key={s} value={s}>{s} 倍</option>)}
      </select>
    </div>
  );
}
