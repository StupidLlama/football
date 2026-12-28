"use client";
// 組隊：球場陣容圖（v3.3）。球場畫在 SVG，人是一個個獨立的 HTML 圖層，換位置時手機才不用每一格重畫整個球場。
// 座標：球場 105×68 公尺、進攻方向朝右；手機直著看（進攻方向朝上）。場邊的替補畫在同一張圖最後面，換人時會滑過去。
// 拖曳用 pointer 事件（滑鼠和手指同一套）；動畫只動 transform／translate／scale／opacity。
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import Link from "next/link";
import type { Formation, Slot } from "@/lib/lineup";
import { crowded } from "@/lib/more-formations";
import { GRASS, turfMarkup } from "@/lib/turf";
import { Icon } from "./icons";
import { Turf } from "./turf";

const STRIP = "#101215";
const L = 105, W = 68;

/** 這個人放在這個位置：擅長、還可以、不擅長。 */
export type Fit = "good" | "ok" | "bad";
export type Man = {
  key: string;                  // 球員 id；空著的位置是 emptyKey(code)
  slot: string | null;          // null = 場邊
  number: string | null; name: string;
  /** 名字下面的小字：請假、未回覆… */
  note?: string; noteTone?: "red" | "acc";
  odd?: boolean;                // 站在自評不擅長的位置
  locked?: boolean;
};
export const emptyKey = (code: string) => `slot:${code}`;
export const isEmptyKey = (key: string) => key.startsWith("slot:");

/** 圓形選單：評分和說明在上面，選項平分一整圈（四個就是上、右、下、左）。 */
export type Ring = { name: string; score: string | null; detail: string; options: { label: string; href?: string; run?: () => void }[] };
const R_OUT = 92, R_IN = 37;      // 像素：外圈、中間留給球員的洞

/** 一片的外框：外圈、內圈半徑，side = 每一邊往裡面縮多少像素（兩片中間的縫）。 */
function wedge(i: number, n: number, out: number, inn: number, side: number): string {
  const mid = -Math.PI / 2 + (i * 2 * Math.PI) / n, half = Math.PI / n, c = R_OUT;
  const at = (r: number, a: number) => `${(c + r * Math.cos(a)).toFixed(1)} ${(c + r * Math.sin(a)).toFixed(1)}`;
  if (n === 1) return `M${at(out, 0)}A${out} ${out} 0 1 1 ${at(out, Math.PI)}A${out} ${out} 0 1 1 ${at(out, 0)}ZM${at(inn, 0)}A${inn} ${inn} 0 1 0 ${at(inn, Math.PI)}A${inn} ${inn} 0 1 0 ${at(inn, 0)}Z`;
  const o = half - side / out, k = half - side / inn, big = half > Math.PI / 2 ? 1 : 0;
  return `M${at(out, mid - o)}A${out} ${out} 0 ${big} 1 ${at(out, mid + o)}L${at(inn, mid + k)}A${inn} ${inn} 0 ${big} 0 ${at(inn, mid - k)}Z`;
}
const ROUND = 6;   // 圓角：形狀先往裡面縮 6 像素，再用一樣顏色、圓頭的 12 像素粗線補回來

/** 第 i 片（共 n 片）：看得到的形狀、可以點的範圍（沒有縫、變大也包得住，滑鼠移過去不會閃）、字的位置。第一片在最上面，順時針。 */
function slice(i: number, n: number): { path: string; hit: string; x: number; y: number } {
  const mid = -Math.PI / 2 + (i * 2 * Math.PI) / n, mean = (R_OUT + R_IN) / 2;
  return { path: wedge(i, n, R_OUT - ROUND, R_IN + ROUND, 2 + ROUND), hit: wedge(i, n, R_OUT + 7, R_IN, 0),
    x: R_OUT + (n === 1 ? 0 : mean * Math.cos(mid)), y: R_OUT + (n === 1 ? mean : mean * Math.sin(mid)) };
}

const cut = (s: string) => (s.length > 8 ? `${s.slice(0, 7)}…` : s);

/** 直的球場用在手機。 */
function useTall(): boolean {
  const q = "(max-width: 760px)";
  const [tall, setTall] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q), on = () => setTall(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return tall;
}

type XY = [number, number];
/** 位置 → 畫面座標（公尺）。往上移 2.2 公尺：圈圈下面還有名字。 */
const onField = (s: Slot, tall: boolean): XY => tall ? [W - s.y, 86 - (s.x - 8) * 0.895] : [s.x, W - s.y - 2.2];

/** 場邊替補的座標：一排放不下就換行。 */
function onBench(i: number, n: number, tall: boolean): XY {
  const per = tall ? 6 : 8, row = Math.floor(i / per), inRow = Math.min(per, n - row * per);
  const at = (i % per) - (inRow - 1) / 2;
  return tall ? [34 + at * (inRow > 5 ? 11.2 : 13), 108.5 + row * 19] : [52.5 + at * 13, 77 + row * 16];
}
const benchRows = (n: number, tall: boolean) => Math.max(1, Math.ceil(n / (tall ? 6 : 8)));

function Ground({ tall, bench }: { tall: boolean; bench: number | null }) {
  const rows = bench === null ? 0 : benchRows(bench, tall);
  const w = tall ? W : L, h = tall ? 98 : W, strip = tall ? 100 : 71, total = rows ? strip + (tall ? 2 + rows * 19 : 1 + rows * 16) : h;
  return (
    <svg viewBox={`0 0 ${w} ${total}`} aria-hidden="true" style={{ display: "block", width: "100%" }}>
      <clipPath id={`turf-${tall ? "t" : "w"}`}><rect width={w} height={h} rx={1} /></clipPath>
      <g clipPath={`url(#turf-${tall ? "t" : "w"})`}>{tall ? <Turf length={96} width={66} pad={1} transform="translate(1 97) rotate(-90)" /> : <Turf length={103} width={66} pad={1} transform="translate(1 1)" />}</g>
      {rows > 0 && <rect y={strip} width={w} height={total - strip} rx={1} fill={STRIP} />}
    </svg>
  );
}

/**
 * 球場＋場邊。
 * onTap：點一個人（touch = 用手指或鍵盤點的，沒有滑鼠可以停在上面，所以小選單直接打開）。
 * onSwap：把一個人拖到另一個人（或空位）上面。
 * fitOf：選了人以後，他去那個位置適不適合（null = 不上色）。
 * menu：停在（或點）某個人身上時的圓形選單；回傳 null 就沒有選單。
 */
export function Pitch({ formation, men, bench = true, picked = null, editable = false, onTap, onSwap, fitOf, onLift, menu, label }: {
  formation: Formation; men: Man[]; bench?: boolean; picked?: string | null; editable?: boolean;
  onTap?: (key: string, touch: boolean) => void; onSwap?: (from: string, to: string) => void;
  fitOf?: (key: string) => Fit | null; onLift?: (key: string | null) => void;
  menu?: (key: string, close: () => void) => Ring | null; label?: string;
}) {
  const tall = useTall();
  const lay = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);   // 滑鼠停著、或剛用手指點的人
  const [lifting, setLifting] = useState(false);
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aimed = useRef<string | null>(null);                 // 正在等著打開／關掉的那個人（同一個人不用重新計時）
  const last = useRef<string | null>(null);                  // 關掉時還要顯示原本那個人，才縮得回去
  const skipClick = useRef(false);
  const byMouse = useRef(false);
  const byKey = useRef<string | null>(null);                 // 用鍵盤打開的：選單出現後把焦點移進去

  const off = men.filter((m) => m.slot === null);
  const at = new Map<string, XY>();
  for (const m of men) {
    const s = m.slot ? formation.slots.find((x) => x.code === m.slot) : null;
    at.set(m.key, s ? onField(s, tall) : onBench(off.indexOf(m), off.length, tall));
  }
  const tight = crowded(formation, tall);

  // ---------- 小選單 ----------
  const later = (key: string | null, ms: number) => {
    if (aimed.current === key) return;
    aimed.current = key;
    if (wait.current) clearTimeout(wait.current);
    wait.current = setTimeout(() => setHover(key), ms);
  };
  const closeMenu = () => { if (wait.current) clearTimeout(wait.current); aimed.current = null; setHover(null); };
  useEffect(() => () => { if (wait.current) clearTimeout(wait.current); }, []);
  const manAt = (t: EventTarget | null) => (t as Element | null)?.closest?.<HTMLElement>(".lp") ?? null;
  const over = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    if ((e.target as Element).closest(".lp-menu")) { if (wait.current) clearTimeout(wait.current); aimed.current = "menu"; return; }
    const el = manAt(e.target);
    if (el && !isEmptyKey(el.dataset.key!)) later(el.dataset.key!, 120); else later(null, 260);
  };
  // 選了 A 再停在 B 上面：不跳 B 的選單，免得擋住要點的人
  const open = !lifting && menu && hover && at.has(hover) && (!picked || picked === hover) ? hover : null;
  if (open) last.current = open;
  const shown = last.current && at.has(last.current) ? last.current : null;
  const inside = shown && menu ? menu(shown, closeMenu) : null;
  const shownMan = shown ? men.find((m) => m.key === shown) : null;
  const [mx, my] = shown ? at.get(shown)! : [0, 0];

  // 螢幕上面放不下評分那一塊（球場捲到很上面）：改放在圈圈下面
  const under = (() => {
    const r = shown ? lay.current?.getBoundingClientRect() : null;
    return !!r && r.top + (my * r.width) / (tall ? W : L) - R_OUT < (tall ? 130 : 72);
  })();

  const toMan = (key: string) => lay.current?.querySelector<HTMLElement>(`.lp[data-key="${CSS.escape(key)}"]`)?.focus();
  useEffect(() => {
    if (!open || byKey.current !== open) return;
    byKey.current = null;
    lay.current?.querySelector<HTMLElement>(".lp-menu.on a, .lp-menu.on button")?.focus();
  }, [open]);

  // ---------- 拖曳 ----------
  type Drag = { el: HTMLElement; id: number; x: number; y: number; on: boolean; all: HTMLElement[]; c: { x: number; y: number; w: number }[]; a: { x: number; y: number; w: number }; to: HTMLElement | null };
  const drag = useRef<Drag | null>(null);
  const hold = useRef<{ el: HTMLElement; x: number; y: number }[]>([]);   // 放開時看到的位置，換好以後從這裡滑過去
  const [, redraw] = useState(0);
  const inner = (el: HTMLElement) => el.firstElementChild as HTMLElement;
  const shift = (el: HTMLElement, x: number, y: number) => { inner(el).style.transform = x || y ? `translate(${x}px, ${y}px)` : ""; };
  const middle = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; };
  const aim = (g: Drag, to: HTMLElement | null) => {
    if (g.to === to) return;
    if (g.to) { shift(g.to, 0, 0); g.to.removeAttribute("data-aim"); }
    g.to = to;
    if (!to) return;
    const b = g.c[g.all.indexOf(to)];
    to.setAttribute("data-aim", "");
    if (!isEmptyKey(to.dataset.key!)) shift(to, g.a.x - b.x, g.a.y - b.y);   // 對方先滑到你原本的位置，放開前就看得到結果
  };
  const down = (e: PointerEvent) => {
    byMouse.current = e.pointerType === "mouse"; skipClick.current = false;
    const el = manAt(e.target);
    if (!editable || !el || drag.current || e.button || el.hasAttribute("data-hold") || el.dataset.fixed) return;
    drag.current = { el, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, all: [], c: [], a: { x: 0, y: 0, w: 0 }, to: null };
  };
  const move = (e: PointerEvent) => {
    const g = drag.current;
    if (!g || e.pointerId !== g.id) return;
    if (e.pointerType === "mouse" && !e.buttons) { up(e); return; }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.on) {
      if (Math.hypot(dx, dy) < 7) return;
      g.on = true;
      g.a = middle(g.el);
      const benched = !g.el.dataset.slot;
      g.all = [...lay.current!.querySelectorAll<HTMLElement>(".lp")].filter((o) => o !== g.el && !o.dataset.locked && (o.dataset.slot || !benched));
      g.c = g.all.map(middle);
      try { g.el.setPointerCapture(g.id); } catch { /* 沒關係 */ }
      g.el.setAttribute("data-lift", "");
      closeMenu(); setLifting(true); onLift?.(g.el.dataset.key!);
    }
    shift(g.el, dx, dy);
    let best: HTMLElement | null = null, near = g.a.w * 0.62;
    g.all.forEach((o, i) => { const d = Math.hypot(g.c[i].x - g.a.x - dx, g.c[i].y - g.a.y - dy); if (d < near) { near = d; best = o; } });
    aim(g, best);
  };
  const up = (e: PointerEvent) => {
    const g = drag.current;
    if (!g || e.pointerId !== g.id) return;
    drag.current = null;
    if (!g.on) return;
    skipClick.current = true;
    setTimeout(() => { skipClick.current = false; }, 60);
    const to = e.type === "pointerup" ? g.to : null;
    if (!to) aim(g, null);
    g.el.removeAttribute("data-lift");
    if (to && onSwap) {
      to.removeAttribute("data-aim");
      hold.current = [g.el, to].map((el) => { const m = middle(inner(el)); el.setAttribute("data-hold", ""); return { el, x: m.x, y: m.y }; });
      onSwap(g.el.dataset.key!, to.dataset.key!);
      redraw((n) => n + 1);
    } else shift(g.el, 0, 0);
    setLifting(false); onLift?.(null);
  };
  // 名單換好以後外層已經在新位置：先把差距補回來（看起來沒動），再滑到 0，所以不會跳一下
  useLayoutEffect(() => {
    const list = hold.current;
    if (!list.length) return;
    hold.current = [];
    for (const h of list) {
      if (!h.el.isConnected) continue;
      const i = inner(h.el), o = middle(h.el);
      i.style.transition = "none";
      shift(h.el, h.x - o.x, h.y - o.y);
      i.getBoundingClientRect();
      i.style.transition = "";
      shift(h.el, 0, 0);
      setTimeout(() => h.el.removeAttribute("data-hold"), 260);
    }
  });

  const tap = (e: MouseEvent, key: string) => {
    if (skipClick.current) { skipClick.current = false; return; }
    const touch = !byMouse.current || e.detail === 0;
    if (touch && !isEmptyKey(key) && (!picked || !editable)) { if (hover === key) closeMenu(); else { aimed.current = key; setHover(key); } }
    else if (touch) closeMenu();
    byKey.current = e.detail === 0 ? key : null;
    onTap?.(key, touch);
  };

  const w = tall ? W : L;
  return (
    <div className={`turf${tall ? " tall" : ""}${editable ? " edit" : ""}`} role="group" aria-label={label ?? `${formation.name} 陣容圖`}>
      <Ground tall={tall} bench={bench ? off.length : null} />
      {bench && <p className="turf-side" style={{ top: `calc(${tall ? 101 : 71.8} * var(--u))` }}>場邊替補{off.length ? `（${off.length}）` : "：沒有人"}</p>}
      <div ref={lay} className="lay" style={{ "--w": w } as CSSProperties} onPointerOver={over}
        onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); closeMenu(); toMan(open); } }} onPointerLeave={(e) => { if (e.pointerType === "mouse") later(null, 260); }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} 
        onLostPointerCapture={(e) => { if (e.target === drag.current?.el) up(e); /* 手指一開始抓著的是圈圈，換成抓整個人時也會收到一次，不能當成放開 */ }}>
        {men.map((m) => {
          const [x, y] = at.get(m.key)!, empty = isEmptyKey(m.key), fit = m.key === picked ? null : fitOf?.(m.key) ?? null;
          const cls = ["lp", empty ? "gap" : m.slot ? "on" : "off", tight && m.slot && "cr", m.key === picked && "sel", m.key === open && "src",
            fit ?? (m.odd && !picked && "odd"), m.note && m.noteTone && `n-${m.noteTone}`].filter(Boolean).join(" ");
          const say = [empty ? `${m.slot} 位置缺人` : `${m.number ? `${m.number} 號 ` : ""}${m.name}，${m.slot ?? "替補"}`, m.note, m.locked && "已鎖定",
            m.odd && "不擅長這個位置", fit && `換過去${fit === "good" ? "是擅長的位置" : fit === "bad" ? "是不擅長的位置" : "還可以"}`].filter(Boolean).join("，");
          const style = { transform: `translateX(calc(${x.toFixed(2)} * var(--u)))`, translate: `0 calc(${y.toFixed(2)} * var(--u))` };
          const body = (
            <span className="in">
              <span className={!m.number && !empty ? "disc none" : empty ? "disc code" : "disc"}>{empty ? m.slot : m.number ?? "–"}</span>
              {m.key === picked && <span className="halo" />}
              {m.locked && <span className="lk"><Icon name="lock" size={11} width={2.6} /></span>}
              {(m.name || empty) && <span className="nm">{empty ? "缺人" : cut(m.name)}</span>}
              {m.note && <span className="nt">{m.note}</span>}
            </span>
          );
          const data = { "data-key": m.key, "data-slot": m.slot ?? undefined, "data-locked": m.locked || undefined, "data-fixed": m.locked || empty || undefined };
          return onTap || menu
            ? <button key={m.key} type="button" className={cls} style={style} {...data} aria-label={say} aria-pressed={editable && !empty ? m.key === picked : undefined} aria-expanded={menu && !empty ? m.key === open : undefined}
                onClick={(e) => tap(e, m.key)}>{body}</button>
            : <div key={m.key} className={cls} style={style} {...data} role="img" aria-label={say}>{body}</div>;
        })}
        {shown && inside && (
          <div key={shown} className={`lp-menu${under ? " under" : ""}${open ? " on" : ""}`} role="group" aria-label={shownMan?.name} inert={!open}
            style={{ "--x": `calc(${mx.toFixed(2)} * var(--u))`, "--y": `calc(${my.toFixed(2)} * var(--u))` } as CSSProperties}>
            <p className="ti"><span><b>{inside.name}</b>{inside.score && <b className="num">{inside.score}</b>}</span>{inside.detail && <small>{inside.detail}</small>}</p>
            {/* 靠邊的人圈圈會往裡面挪，中間再畫一次號碼，看得出來是誰的選單 */}
            <span className="hub num" aria-hidden="true">{shownMan?.number ?? "–"}</span>
            {inside.options.map((o, i, all) => {
              const s = slice(i, all.length), wide = Math.abs(s.x - R_OUT) < 20;
              const look = { "--i": i } as CSSProperties;
              const text = <>
                <svg className="hit" viewBox="0 0 184 184" aria-hidden="true"><path d={s.hit} /></svg>
                <span className="pc">
                  <svg viewBox="0 0 184 184" aria-hidden="true"><path d={s.path} strokeWidth={ROUND * 2} /></svg>
                  <span style={{ left: s.x, top: s.y, width: wide ? 80 : o.label.length === 3 ? 46 : 32 }}>{o.label}</span>
                </span>
              </>;
              return o.href ? <Link key={o.label} className="sl" href={o.href} style={look}>{text}</Link>
                : <button key={o.label} type="button" className="sl" onClick={o.run} style={look}>{text}</button>;
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- 下載陣容圖片 ----------
// 不截畫面上那個（大小會跟著版面變，容易模糊），另外畫一張固定大小、適合貼 LINE／IG 的直式圖。
const EXPORT_W = 1080, EXPORT_H = 1350; // 4:5，手機和 IG 貼文都好看

export type Printed = { number: string | null; name: string };

function escXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 產生可以直接存成 PNG 的 SVG 字串（固定尺寸，不受畫面縮放影響）。 */
export function pitchSvgMarkup(formation: Formation, at: Record<string, Printed | null>, title: string): string {
  const u = 11.6, pw = W * u, ph = 98 * u, px = (EXPORT_W - pw) / 2, py = 134;
  const text = (x: number, y: number, size: number, fill: string, s: string, bold = false) =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="${size}"${bold ? ' font-weight="700"' : ""} fill="${fill}">${escXml(s)}</text>`;
  let men = "";
  for (const slot of formation.slots) {
    const m = at[slot.code] ?? null, [mx, my] = onField(slot, true), x = mx * u, y = my * u, r = 4 * u;
    const color = m ? "#3B82F6" : "#646B77";
    men += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${m ? color : GRASS}" stroke="${m ? "#0A0B0D" : color}" stroke-width="4"${m ? "" : ' stroke-dasharray="10 8"'} />`
      + text(x, y + (m?.number ? 13 : 9), m?.number ? 37 : 25, m ? "#0A0B0D" : "#A9B0BA", m?.number ?? slot.code, true)
      + (m?.name ? text(x, y + r + 38, 27, "#ECEEF1", cut(m.name)) : m ? "" : text(x, y + r + 38, 25, "#A9B0BA", "缺人"));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${EXPORT_W}" height="${EXPORT_H}" viewBox="0 0 ${EXPORT_W} ${EXPORT_H}" font-family="'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif">`
    + `<rect width="${EXPORT_W}" height="${EXPORT_H}" fill="#0A0B0D" />`
    + text(EXPORT_W / 2, 66, 42, "#ECEEF1", title, true) + text(EXPORT_W / 2, 108, 26, "#A9B0BA", title === formation.name ? `${formation.size} 人制` : `${formation.size} 人制 ${formation.name}`)
    + `<g transform="translate(${px.toFixed(1)}, ${py})"><g transform="scale(${u}) translate(1 97) rotate(-90)">${turfMarkup(96, 66, 1)}</g>`
    + men + `</g>` + text(EXPORT_W / 2, EXPORT_H - 26, 22, "#A9B0BA", "Football Analysis Potato") + `</svg>`;
}

/** 把 SVG 字串轉成 PNG 並觸發下載（瀏覽器端，不會上傳到任何伺服器）。 */
export function downloadPitchPng(svg: string, filename: string): void {
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = EXPORT_W; canvas.height = EXPORT_H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      URL.revokeObjectURL(a.href);
    }, "image/png");
  };
  img.src = url;
}
