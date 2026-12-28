"use client";
// 共用的小元件：Logo、提示訊息、位置標籤、雷達圖、KPI 卡、即將推出。
import { UpdateDot } from "./updates";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { lineOf } from "@/lib/positions";
import { radarPoints } from "@/lib/rating";
import { rateTier } from "@/lib/rate-tier";
import type { Result } from "@/lib/teamview";
import type { Ability } from "@/lib/rating";
import { useInView } from "motion/react";
import { useTween } from "@/components/anim";
import { Bump } from "./motion";

export const REPO_URL = "https://github.com/StupidLlama/football";

// ---------- Logo（v2.11）----------
// 球的圖是使用者提供的透明 PNG，放在 public/logo.png。text = 旁邊加「FOOTBALL ANALYSIS Potato」字樣。
export function Logo({ size = 32, text = false }: { size?: number; text?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element
  const ball = <img src="/logo.png" width={size} height={size} alt="" style={{ flex: "none", display: "block" }} />;
  if (!text) return ball;
  return (
    <span className="logo" style={{ fontSize: size * 0.5 }}>
      {ball}<span className="logo-fa">FOOTBALL ANALYSIS</span><span className="logo-potato">Potato</span>
      <span className="sr-only">Football Analysis Potato</span>
    </span>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <nav aria-label="網站資訊" style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>
        <Link href="/privacy">隱私權政策</Link>
        <Link href="/terms">服務條款</Link>
        <Link href="/contact">聯絡我們</Link>
        <Link href="/updates">更新紀錄 <UpdateDot /></Link>
        <span>原始碼公開在 <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>（AGPL-3.0）</span>
      </nav>
    </footer>
  );
}

// ---------- 提示訊息（畫面下方，2.6 秒後消失）----------
const ToastCtx = createContext<(text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [text, setText] = useState("");
  const [out, setOut] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((t: string) => {
    setText(t); setOut(false);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { setOut(true); timer.current = setTimeout(() => setText(""), 150); }, 2600);
  }, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <ToastCtx.Provider value={say}>
      {children}
      {text && <p key={text} role="status" className={out ? "toast out" : "toast"}>{text}</p>}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ---------- 狀態 ----------
/** 現在時間，每分鐘更新一次（倒數、「開賽後鎖住」這類跟時間有關的畫面要用）。 */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), intervalMs); return () => clearInterval(t); }, [intervalMs]);
  return now;
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="status err" role="alert">
      <p style={{ margin: 0 }}>{text}</p>
      {onRetry && <button type="button" className="btn btn-line btn-sm" style={{ marginTop: 8 }} onClick={onRetry}>再試一次</button>}
    </div>
  );
}

export function Soon({ text = "即將推出" }: { text?: string }) {
  return <span className="soon">{text}</span>;
}

export function ComingSoon({ title, version, children }: { title: string; version: string; children: ReactNode }) {
  return (
    <section>
      <h1 className="hide-sm" style={{ margin: "0 0 20px", fontSize: 24 }}>{title}</h1>
      <div className="panel" style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
        <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true" focusable="false" style={{ flex: "none" }}>
          <rect x="6" y="10" width="44" height="36" rx="4" fill="none" stroke="var(--line-2)" strokeWidth="2" />
          <path d="M14 34 C 22 24, 30 32, 42 18" fill="none" stroke="var(--acc)" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <div>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 18 }}>即將推出 <Soon text={version} /></p>
          <div className="muted" style={{ marginTop: 4 }}>{children}</div>
        </div>
      </div>
    </section>
  );
}

// ---------- 身分 ----------
/** 管理員用重要顏色（萊姆綠），一般球員是灰的。 */
export function RoleBadge({ coach, long = false }: { coach: boolean; long?: boolean }) {
  return <span className={coach ? "role" : "role plain"}>{long ? (coach ? "你是球隊管理員" : "你是球員") : coach ? "管理員" : "球員"}</span>;
}

/** 隊長（實心）、副隊長（深底）。 */
export function CaptainBadge({ badge }: { badge: "C" | "VC" | null }) {
  if (!badge) return null;
  return <span className={badge === "C" ? "role c" : "role"}>{badge === "C" ? "隊長" : "副隊長"}</span>;
}

/** 圓形照片。現在還不能換照片，大家都是灰色人像；旁邊一定有名字，所以對報讀軟體藏起來。 */
export function Avatar({ size = 40 }: { size?: number }) {
  return (
    <span className="av" aria-hidden="true" style={{ width: size, height: size }}>
      <svg viewBox="0 0 40 40"><circle cx="20" cy="15.5" r="7" /><path d="M6 40c0-9 6-14 14-14s14 5 14 14z" /></svg>
    </span>
  );
}

// ---------- 位置標籤 ----------
/** 依三線上色（進攻紅、中場綠、防守黃）；bad = 虛線加 ✕。 */
export function PosTag({ pos, bad = false }: { pos: string; bad?: boolean }) {
  const c = lineOf(pos).color;
  const style: CSSProperties = bad ? { border: `1px dashed ${c}`, color: c } : { background: `${c}24`, border: `1px solid ${c}66`, color: c };
  return <span className="tag" style={style}>{bad ? `✕ ${pos}` : pos}</span>;
}

/** 擅長（綠）、不擅長（紅虛線）、數據推薦（藍 ★）。 */
export function PrefTag({ pos, kind }: { pos: string; kind: "good" | "bad" | "rec" }) {
  const style: CSSProperties =
    kind === "good" ? { background: "rgba(74,222,128,.16)", border: "1px solid rgba(74,222,128,.55)", color: "#86EFAC" }
    : kind === "bad" ? { background: "rgba(248,113,113,.14)", border: "1px dashed rgba(248,113,113,.65)", color: "#FCA5A5" }
    : { background: "rgba(96,165,250,.16)", border: "1px solid rgba(96,165,250,.55)", color: "var(--blue)" };
  return <span className="tag" style={style}>{kind === "rec" ? `★ ${pos}` : pos}</span>;
}

// ---------- v2.11 戰情室的小元件 ----------
const RES: Record<Result, string> = { W: "勝", D: "和", L: "負" };

/** 勝／和／負的小方塊（勝綠、和灰、負紅）。 */
export function ResultChip({ r }: { r: Result }) {
  return <span className={`res res-${r}`} title={RES[r]}><span aria-hidden="true">{r}</span><span className="sr-only">{RES[r]}</span></span>;
}

/** Sofascore 風格的評分方塊：分數依高低上色。 */
export function Rate({ v, max = 5, digits = 2 }: { v: number; max?: number; digits?: number }) {
  return <span className={`rate tier-${rateTier(v, max)}`}>{Number.isFinite(v) ? v.toFixed(digits) : "—"}</span>;
}

/** 出席（藍）／請假（紅）／還沒回覆（灰）的比例條。人數變的時候色塊滑過去，不重新排版。 */
export function AttendBar({ c }: { c: { in: number; out: number; pending: number } }) {
  const total = Math.max(1, c.in + c.out + c.pending);
  const to = (n: number) => ({ transform: `translateX(${(100 * n) / total - 100}%)` });
  return (
    <div>
      <div className="attend-bar" role="img" aria-label={`出席 ${c.in}、請假 ${c.out}、還沒回覆 ${c.pending}`}>
        <span style={{ background: "var(--red)", ...to(c.in + c.out) }} /><span style={{ background: "var(--main)", ...to(c.in) }} />
      </div>
      <p className="faint" style={{ margin: "6px 0 0", fontSize: 13 }}><span style={{ color: "var(--blue)" }}>出席 <Bump value={c.in} /></span> · <span style={{ color: "var(--red)" }}>請假 <Bump value={c.out} /></span> · 還沒回覆 <Bump value={c.pending} /></p>
    </div>
  );
}

// ---------- KPI ----------
export function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="kpi">
      <div className="faint" style={{ fontSize: 14 }}>{label}</div>
      <div className="v">{value}</div>
      {sub !== undefined && <div className="faint" style={{ fontSize: 13 }}>{sub}</div>}
    </div>
  );
}

/** 長條：第一次出現時從 0 長到數值，數值改變時平滑變長變短。 */
export function Bar({ frac, color = "var(--main)", height = 8, delay = 0 }: { frac: number; color?: string; height?: number; delay?: number }) {
  // v2.11：捲到畫面裡才從 0 長出來
  const ref = useRef<HTMLSpanElement | null>(null);
  const seen = useInView(ref, { once: true });
  const f = seen && Number.isFinite(frac) ? Math.max(0, Math.min(1, frac)) : 0;
  return (
    <span ref={ref} className="bar" style={{ height }}>
      <span style={{ background: color, transform: `translateX(${(100 * f - 100).toFixed(1)}%)`, transitionDelay: `${delay}ms` }} />
    </span>
  );
}

// ---------- 雷達圖 ----------
// name：滑鼠移到（或手指點）某項能力時，提示框裡顯示的名字。
export type RadarSeries = { values: number[]; color: string; fill?: string; dashed?: boolean; width?: number; name?: string };

/**
 * 一條雷達圖的線：進場時從中心長出來，數值改變（換球員、換比較對象）時平滑變形。
 * dot：正在看的那一項的白點，跟線用同一組數字畫，所以永遠貼在線的轉角上。
 * live：滑桿現在拉到哪（可以是小數），線和點直接跟著，不等動畫。
 */
function RadarShape({ s, max, delay, seen, dot, live }: { s: RadarSeries; max: number; delay: number; seen: boolean; dot: number | null; live?: { i: number; v: number } | null }) {
  const slow = useTween(seen ? s.values : s.values.map(() => 0), { duration: 420, delay });
  const values = live ? slow.map((v, i) => (i === live.i ? live.v : v)) : slow;
  const r = dot === null ? 0 : (40 * Math.max(0, Math.min(values[dot] ?? 0, max))) / max, ang = -Math.PI / 2 + ((dot ?? 0) * 2 * Math.PI) / values.length;
  return (
    <>
      <polygon points={radarPoints(values, max)} fill={s.fill ?? "none"} stroke={s.color}
        strokeWidth={s.width ?? 0.8} strokeDasharray={s.dashed ? "1.6 1.2" : undefined} strokeLinejoin="round" />
      {r > 0 && <circle className="radar-dot" cx={(50 + r * Math.cos(ang)).toFixed(2)} cy={(50 + r * Math.sin(ang)).toFixed(2)} r={1.5} fill="#FFFFFF" stroke={s.color} strokeWidth={0.6} />}
    </>
  );
}

/** 21 項能力的雷達圖。labels = 每個軸的名字（放在圖外圍，用 HTML 文字比較清楚）。滑鼠移到軸上（手機用點的）會顯示分數。
 * active：正在填的那一項（第幾個），圖會轉到讓它停在最左邊；grow：正在拉分數，整張圖從圓心稍微放大，放開就變回來；live：滑桿拉到一半的分數。 */
export function Radar({ abilities, series, max = 5, label, active, grow = false, live }: {
  abilities: Ability[]; series: RadarSeries[]; max?: number; label: string; active?: number; grow?: boolean; live?: { i: number; v: number } | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  // v2.11：捲到畫面裡才從中心擴散
  const svgRef = useRef<SVGSVGElement | null>(null);
  const seen = useInView(svgRef, { once: true });
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setBoxWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = abilities.length;
  // 轉到最左邊（從最上面往左 90 度）；走比較近的那一邊，不要繞一大圈
  const goal = useRef(0);
  if (active !== undefined) {
    const to = -90 - (active * 360) / n;
    goal.current = to + 360 * Math.round((goal.current - to) / 360);
  }
  const [turn] = useTween([goal.current], { duration: 420, from: [goal.current] });
  const lit = hover ?? active ?? null;
  const ring = (level: number) => radarPoints(Array(n).fill(level), max);
  const axis = (i: number, r: number) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [50 + r * Math.cos(ang), 50 + r * Math.sin(ang)] as const;
  };
  let spokes = "";
  for (let i = 0; i < n; i++) {
    const [x, y] = axis(i, 40);
    spokes += `M50 50L${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  const named = series.filter((s) => s.name);
  const svg = (
    <svg ref={svgRef} viewBox="0 0 100 100" role="img" aria-label={label}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}>
      <g transform={turn ? `rotate(${turn.toFixed(2)} 50 50)` : undefined}>
      {[5, 4, 3, 2].filter((l) => l <= max).map((l) => (
        <polygon key={l} points={ring(l)} fill="none" stroke="var(--line-2)" strokeWidth={0.3} />
      ))}
      <path d={spokes} stroke="var(--line-2)" strokeWidth={0.3} />
      {lit !== null && (() => { const [x, y] = axis(lit, 40); return <line x1={50} y1={50} x2={x} y2={y} stroke="var(--edge)" strokeWidth={0.35} />; })()}
      {series.map((s, i) => <RadarShape key={i} s={s} max={max} delay={i * 60} seen={seen}
        dot={s.name && !(hover === null && s.dashed) ? lit : null} live={s.dashed ? null : live} />)}
      {named.length > 0 && abilities.map((a, i) => {
        // 點擊一律顯示這一項（不切換）：滑鼠移進來已經先顯示，切換會讓第一次點擊反而把提示框關掉
        // 透明的扇形感應區：滑鼠移過去、手指點下去都會顯示這一項的分數
        const [x1, y1] = axis(i - 0.5, 46), [x2, y2] = axis(i + 0.5, 46);
        return (
          <path key={a.key} d={`M50 50L${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}Z`} fill="transparent"
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover((h) => (h === i ? null : h))}
            onClick={() => setHover(i)} style={{ cursor: "pointer" }} />
        );
      })}
      </g>
    </svg>
  );
  const tip = hover !== null ? abilities[hover] : null;
  // 手機上圖比較小：能力名稱縮小一點、往外推一點，才不會互相重疊（360–400 像素寬實測過）
  const compact = boxWidth > 0 && boxWidth < 300;
  return (
    <div className={grow ? "radar-wrap grow" : "radar-wrap"}>
      <div ref={boxRef} className={hover !== null ? "radar-box look" : "radar-box"} onMouseLeave={() => setHover(null)}>
        {svg}
        {abilities.map((a, i) => {
          const far = compact ? 47 : 45, ang = -Math.PI / 2 + (i * 2 * Math.PI) / n + (turn * Math.PI) / 180;
          const x = 50 + far * Math.cos(ang), y = 50 + far * Math.sin(ang);
          // 文字錨點隨角度平滑移動：右邊的字往右長、左邊的往左長；上方的字放在點上面、下方的放在點下面
          const c = Math.max(-1, Math.min(1, Math.cos(ang) / 0.3));
          const tx = -50 + 50 * c, ty = -50 + 50 * Math.sin(ang);
          return (
            <span key={a.key} aria-hidden="true" className={["rl", lit === i && "on", named.length > 0 && "hot"].filter(Boolean).join(" ")}
              // 能力的名字跟圖上的點一樣：滑鼠移過來、手指點都會亮起來、顯示分數
              {...(named.length > 0 ? { onMouseEnter: () => setHover(i), onMouseLeave: () => setHover((h) => (h === i ? null : h)), onClick: () => setHover(i) } : {})}
              style={{
              left: `${x.toFixed(1)}%`, top: `${y.toFixed(1)}%`, transform: `translate(${tx.toFixed(1)}%, ${ty.toFixed(1)}%)`,
              fontSize: compact ? 10 : 11,
            }}><b style={{ transformOrigin: `${(-tx).toFixed(0)}% ${(-ty).toFixed(0)}%` }}>{a.label}</b></span>
          );
        })}
        {tip && (
          <div className="radar-tip" role="status">
            <div style={{ fontWeight: 700 }}>{tip.label}<span className="faint" style={{ fontWeight: 400, fontSize: 12, marginLeft: 6 }}>{tip.category}</span></div>
            {named.map((s, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <span><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: s.color, marginRight: 6 }} />{s.name}</span>
                <span className="num">{Number.isFinite(s.values[hover!]) ? (Number.isInteger(s.values[hover!]) ? s.values[hover!] : s.values[hover!].toFixed(1)) : "—"}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function LegendLine({ color, dashed = false, children }: { color: string; dashed?: boolean; children: ReactNode }) {
  return (
    <span>
      <span style={dashed
        ? { display: "inline-block", width: 16, height: 0, borderTop: `2px dashed ${color}`, verticalAlign: "middle", marginRight: 6 }
        : { display: "inline-block", width: 16, height: 3, background: color, verticalAlign: "middle", marginRight: 6 }} />
      {children}
    </span>
  );
}

// ---------- 雙腳（慣用腳 / 弱腳）----------
export function Feet({ weakSide, label }: { weakSide: "" | "left" | "right"; label: string }) {
  return (
    <div className="feet" role="img" aria-label={label}>
      {(["left", "right"] as const).map((side) => {
        const kind = !weakSide ? "" : weakSide === side ? "weak" : "strong";
        return (
          <div key={side} className={`foot ${kind}`}>
            {/* 足球鞋的鞋底（畫的是左腳，右腳左右翻過來）：前掌五顆釘、腳跟四顆 */}
            <svg viewBox="0 0 46 94" aria-hidden="true">
              <path className="sole" d="M26 2C37 2 43 13 43 27c0 12-6 18-7 28-1 8 2 14 1 22-1 10-7 15-14 15S9 87 9 78c0-9 2-15-1-25C5 44 2 37 3 27 4 13 14 2 26 2Z" />
              <g className="studs">
                {[[27, 11], [13, 22], [34, 26], [13, 37], [31, 41], [16, 69], [30, 69], [16, 82], [29, 82]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.2" />)}
              </g>
            </svg>
            <span><b>{side === "left" ? "左腳" : "右腳"}</b>{kind && <small>{kind === "strong" ? "慣用" : "弱腳"}</small>}</span>
          </div>
        );
      })}
    </div>
  );
}

export function footText(weakSide: "" | "left" | "right", weakFootScore?: number): string {
  if (!weakSide) return "慣用腳：沒有填";
  const strong = weakSide === "left" ? "右腳" : "左腳";
  const weak = weakSide === "left" ? "左腳" : "右腳";
  return `慣用腳：${strong}；弱腳：${weak}` + (weakFootScore ? `（弱腳能力 ${weakFootScore} 分）` : "");
}

/** 「2026/10/05」 */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

export const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "—");
export const signed = (x: number, d = 2) => `${x > 0 ? "+" : ""}${fmt(x, d)}`;
