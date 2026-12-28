"use client";
// 聊天室最上面的置頂：像一疊卡片，最新的訊息在最前面（最下面），舊的從上面露出一條邊，越舊越暗、越透明，到看不見。
// 置頂的訊息在聊天裡原本的位置也看得到，但不會同時出現兩份：捲到它的時候，卡片縮成泡泡飛回原位；
// 原位離開畫面，它再浮上來疊好（什麼時候算看得到在 lib/pin-home.ts，飛的樣子在 fly()）。
// 一次只有最前面那張會飛，而且飛在所有卡片上面；後面的只在前面那張的背後滑進滑出（slip()），卡片不會互相穿過去。
// 按一下整疊散開成清單，可以看完整內容、回覆、取消置頂。卡片的樣子跟聊天裡的訊息一樣。
import { IconButton } from "./icon-button";
import { flushSync } from "react-dom";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { relativeTime, type Thread } from "@/lib/chat";
import type { Speaker } from "./chat-message";
import { EASE, isCalm } from "./motion-kit";
import { atHome, flightOf, type Box } from "@/lib/pin-home";
import { kindLabel } from "@/lib/chat";
import { Caret, Icon } from "./icons";
import { Avatar, CaptainBadge, RoleBadge } from "./ui";

const LAYERS = 4, PEEK = 12, ROOM = 129;                             // 看得到幾張、舊的每張往上露出幾像素
const GLIDE = { duration: 300, easing: "cubic-bezier(.22, .8, .3, 1)", fill: "backwards" } as const;

const FLY = 280, MOVE = "cubic-bezier(.3, .6, .2, 1)", CARDS = ":scope > .pin-l:not(.pin-ghost)";
const homeOf = (id: string) => document.querySelector<HTMLElement>(`.cm-list [data-post="${CSS.escape(id)}"] .cm`);
/** 訊息在聊天裡看得到的那一塊：自己的是藍色泡泡，別人的是整列。 */
const bubbleOf = (cm: HTMLElement) => (cm.classList.contains("me") ? cm.querySelector<HTMLElement>(".cm-body")! : cm);
const boxOf = (e: Element): Box => { const q = e.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; };
const box = (className: string) => { const e = document.createElement("div"); e.className = className; return e; };

/** 記住那一疊裡某一張的樣子和位置（只讀，不改畫面）。 */
const copyOf = (layer: HTMLElement) => ({ layer: layer.cloneNode(true) as HTMLElement, id: layer.dataset.id!, i: Number(layer.dataset.i),
  own: layer.classList.contains("me"), color: getComputedStyle(layer).backgroundColor, from: boxOf(layer) });
type Copy = ReturnType<typeof copyOf>;
/** 正在飛的那一張。turn() = 半路掉頭，回傳還要多久才飛完。 */
type Flight = { id: string; turn: () => number };

/**
 * 最前面那張卡片在「那一疊」和一則訊息（聊天裡的原位、散開的清單）之間變形飛過去。down = 從那一疊飛去訊息。
 * 位置只在開始時量一次，之後全部交給 element.animate，而且只動 transform 和 opacity：顯示卡自己播，網頁在忙也不會頓。
 * 底色（只有高度縮放，左右是兩個框互相遮出來的，圓角不會被壓扁）和字（只移動，右邊緣跟著底色縮）分開動。
 */
function fly(c: Copy, cm: HTMLElement, down: boolean, into: HTMLElement, done?: () => void): Flight {
  const { from } = c, to = boxOf(bubbleOf(cm)), low = document.querySelector(".chat-bar")?.getBoundingClientRect().top ?? window.innerHeight;
  to.y = Math.max(from.y - 90, Math.min(low - 20, to.y));                             // 捲得太快、訊息已經跑遠了：只飛到畫面邊
  const f = flightOf(from, to, c.own ? [-2, -2] : [-16, -12]);
  const wrap = box("pin-fly"), bg = box("pin-fly-bg"), cut = box("pin-fly-cut"), fill = box("pin-fly-fill"), clip = box("pin-fly-clip"), text = c.layer;
  wrap.dataset.id = c.id; wrap.setAttribute("aria-hidden", "true");
  wrap.style.cssText = `left:${from.x}px;top:${from.y}px;width:${from.w}px;height:${from.h}px`;
  fill.style.background = c.color; cut.append(fill); bg.append(cut);
  text.removeAttribute("aria-hidden"); text.removeAttribute("style"); text.classList.add("pin-fly-text");
  clip.append(text); wrap.append(bg, clip); into.append(wrap);

  const all: Animation[] = [];
  // 往上飛 = 同一組畫面倒過來排
  const play = (e: Element | null, frames: Keyframe[], easing = MOVE) => {
    if (e) all.push(e.animate(down ? frames : frames.map((k) => ({ ...k, ...(k.offset == null ? {} : { offset: 1 - k.offset }) })).reverse(), { duration: FLY, easing, fill: "both" }));
  };
  play(bg, [{ transform: "none" }, { transform: f.bg }]);
  play(cut, [{ transform: "none" }, { transform: f.cut }]);
  play(fill, [{ transform: "none" }, { transform: f.fill }]);
  play(clip, [{ transform: "none" }, { transform: f.clip }]);
  play(text, [{ transform: "none" }, { transform: f.text }]);
  play(text.querySelector(".pin-n"), [{ opacity: 1, offset: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 0, offset: 1 }], "linear");
  // 快到了（往上飛 = 剛出發）才換成真的訊息：那時兩份幾乎疊在一起，不會看到兩份也不會空一下
  const swap = down ? 0.7 : 0.9;
  play(wrap, [{ opacity: 1, offset: 0 }, { opacity: 1, offset: swap }, { opacity: 0, offset: 1 }], "linear");
  play(cm, [{ opacity: 0, offset: 0 }, { opacity: 0, offset: swap - 0.1 }, { opacity: 1, offset: down ? 0.85 : 1 }, { opacity: 1, offset: 1 }], "linear");
  const main = all[0], real = all[all.length - 1], y0 = window.scrollY;
  // 飛的時候還在捲：目的地跑掉多少，就照飛到的程度補多少（不用重新量）
  const lead = down ? from.y - 90 - to.y : 0;                                          // 補再多也不會衝到那一疊的上面
  const follow = () => { const p = main.effect?.getComputedTiming().progress ?? 1; wrap.style.transform = `translateY(${(Math.max(lead, y0 - window.scrollY) * (down ? p : 1 - p)).toFixed(1)}px)`; };
  window.addEventListener("scroll", follow, { passive: true });
  main.onfinish = () => { window.removeEventListener("scroll", follow); done?.(); wrap.remove(); real.cancel(); };
  let back = false;
  return { id: c.id, turn: () => { const t = Number(main.currentTime ?? 0); all.forEach((a) => a.reverse()); back = !back; return back ? t : FLY - t; } };
}

/** 後面的卡片露出來的邊：滑到前面那張的背後（away），或從背後滑出來。只在自己那一層動，不會穿過別張。 */
const slip = (card: HTMLElement, i: number, away: boolean, delay = 0) => {
  const k = ["translateY(0)", `translateY(${-i * PEEK}px)`];
  return card.animate({ transform: away ? k.reverse() : k }, { ...GLIDE, duration: away ? 200 : 260, delay, fill: "both" });
};
/** 已經不在那一疊的卡片：留一張影子收到背後（本來在最前面的就原地淡掉），收好就拿掉。 */
function ghost(c: Copy, into: HTMLElement) {
  c.layer.classList.add("pin-ghost"); into.append(c.layer);
  const a = c.i ? slip(c.layer, c.i, true) : c.layer.animate({ opacity: [1, 0] }, { duration: 140 });
  a.onfinish = () => c.layer.remove();
}

export function PinStack({ pinned: all, now, mine, speaker, children }: {
  /** 新的在前面 */
  pinned: Thread[]; now: Date; mine: string; speaker: (userId: string) => Speaker;
  /** 散開之後每一則怎麼畫 */
  children: (t: Thread) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState(false);                 // 正在收回去
  const [home, setHome] = useState<string[]>([]);        // 原位正在畫面上的：不放在那一疊裡
  const [room, setRoom] = useState(true);                // 要不要在最上面留那一疊的位置
  const root = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null), front = useRef<HTMLButtonElement>(null), shut = useRef<HTMLButtonElement>(null);
  const pinned = all.filter((t) => !home.includes(t.post.id)), ids = all.map((t) => t.post.id);

  /** 打開：那一疊的每張卡片自己變成清單裡的那一則，清單從最前面那張往下長出來；back = 倒過來收回去。 */
  const spread = (back: boolean, done?: () => void) => {
    const el = panel.current, stack = front.current;
    if (!el || !stack || isCalm()) { done?.(); return; }
    const layers = [...stack.querySelectorAll<HTMLElement>(CARDS)].slice(0, LAYERS), first = layers[0]?.dataset.id;
    const cm = first && el.querySelector<HTMLElement>(`[data-post="${CSS.escape(first)}"] .cm`);
    const sheet = el.querySelector<HTMLElement>(".pin-bg")!, tall = stack.offsetHeight / Math.max(1, sheet.offsetHeight);
    const strips = layers.slice(1).map(copyOf), top = cm ? copyOf(layers[0]) : null;
    const time = { duration: FLY, easing: MOVE, fill: back ? "forwards" : "backwards", id: "pin" } as const, turn = <T,>(k: T[]) => (back ? [...k].reverse() : k);
    const roll = sheet.animate({ transform: turn([`scaleY(${tall})`, "none"]) }, time);
    el.querySelector(".pin-head")!.animate({ opacity: turn([0, 1]) }, time);
    // 其他幾則不飛：打開時由上往下淡入，收回去時先淡掉
    let n = 0;
    el.querySelectorAll<HTMLElement>(".pin-card").forEach((e) => {
      if (cm && e.contains(cm)) return;
      e.animate(back ? { opacity: [1, 0] } : { opacity: [0, 1], transform: ["translateY(-10px)", "none"] }, back ? { ...time, duration: 110 } : { ...time, delay: 70 + Math.min(n++, 6) * 35 });
    });
    for (const c of strips) {
      if (!back) ghost(c, stack);
      else { c.layer.classList.add("pin-ghost"); stack.append(c.layer); slip(c.layer, c.i, false, 60); }
    }
    const end = () => { stack.querySelectorAll(".pin-ghost").forEach((e) => e.remove()); done?.(); };
    if (top && cm) fly(top, cm, !back, root.current!, back ? end : undefined); else roll.onfinish = back ? end : null;
  };

  // 每一則的原位在頁面上的哪裡：版面變的時候才量一次，捲動時只做加減，不碰版面
  const at = useRef(home), going = useRef<Copy[]>([]), listTop = useRef(0), ready = useRef(false);
  const map = useRef<{ rows: { id: string; box: Box }[]; top: number; bottom: number } | null>(null);
  const measure = useRef(() => {}), look = useRef(() => {});
  measure.current = () => {
    const pins = root.current, list = document.querySelector<HTMLElement>(".cm-list"), bar = document.querySelector<HTMLElement>(".chat-bar");
    if (!pins || !list || !bar) return;
    const y = window.scrollY, bottom = bar.getBoundingClientRect().top;
    const rows = ids.flatMap((id) => { const cm = homeOf(id), b = cm && boxOf(cm); return b ? [{ id, box: { ...b, y: b.y + y } }] : []; });
    map.current = { rows, top: parseFloat(getComputedStyle(pins).top), bottom };
    listTop.current = list.getBoundingClientRect().top;
    // 捲到最上面時每一則置頂都看得到：那一疊不會出現在那裡，就不用留位置
    const lift = pins.classList.contains("flat") ? 0 : ROOM;
    setRoom(rows.length < ids.length || rows.some((r) => r.box.y - lift > bottom - 40));
  };
  look.current = () => {
    const m = map.current, stack = front.current;
    if (!m || !stack || open) return;
    const y = window.scrollY, was = at.current;
    const seenFrom = (top: number) => m.rows.filter((r) => atHome({ ...r.box, y: r.box.y - y }, { top, bottom: m.bottom }, was.includes(r.id))).map((r) => r.id);
    // 每一則都看得到就沒有那一疊，不用扣掉它蓋住的地方
    const whole = seenFrom(m.top), next = whole.length === ids.length ? whole : seenFrom(m.top + ROOM);
    if (next.join() === was.join()) return;
    if (ready.current && !isCalm()) going.current.push(...[...stack.querySelectorAll<HTMLElement>(CARDS)].filter((c) => next.includes(c.dataset.id!)).map(copyOf));
    at.current = next; setHome(next);
  };
  useLayoutEffect(() => { measure.current(); look.current(); }, [ids.join(), open, room]); // eslint-disable-line react-hooks/exhaustive-deps
  // 留不留位置改變時，下面的訊息停在原本的地方
  useLayoutEffect(() => {
    const list = document.querySelector(".cm-list");
    if (ready.current && list) window.scrollBy({ top: list.getBoundingClientRect().top - listTop.current, behavior: "instant" });
  }, [room]);
  useEffect(() => {
    let raf = 0;
    const on = () => { raf ||= requestAnimationFrame(() => { raf = 0; look.current(); }); };
    // 剛打開時會先捲到最新的：捲好才開始飛
    const t = setTimeout(() => { ready.current = true; }, 500);
    window.addEventListener("scroll", on, { passive: true });
    const size = new ResizeObserver(() => { measure.current(); on(); });               // 新訊息、打開回覆、改視窗大小
    for (const e of [document.querySelector(".cm-list"), document.querySelector(".chat-bar"), document.documentElement]) if (e) size.observe(e);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); window.removeEventListener("scroll", on); size.disconnect(); };
  }, []);

  // 那一疊換了：飛回原位的、從原位浮上來的、剛打開聊天室時一張一張疊上去的
  const flight = useRef<Flight | null>(null);
  const seen = useRef<{ stack: string[]; all: string[] } | null>(null), stacked = pinned.map((t) => t.post.id);
  useLayoutEffect(() => {
    const old = seen.current, box = front.current, leaving = going.current.splice(0);
    seen.current = { stack: stacked, all: ids };
    if (!box || open || isCalm()) return;
    const cards = [...box.querySelectorAll<HTMLElement>(CARDS)], live = flight.current;
    const take = (c: Copy, cm: HTMLElement, down: boolean) => { flight.current = fly(c, cm, down, box, () => { flight.current = null; }); };
    const fresh = cards.filter((c) => !old?.stack.includes(c.dataset.id!)), lead = fresh.find((c) => c.dataset.i === "0");
    // 位置都先量好，才開始改畫面
    const copy = lead && copyOf(lead);
    for (const c of leaving) {
      const cm = homeOf(c.id);
      if (live?.id === c.id) live.turn();                                              // 還沒飛到又要回去：同一張半路掉頭
      else if (c.i === 0 && cm && !flight.current) take(c, cm, true);
      else ghost(c, box);
    }
    let wait = 0;
    if (lead && copy) {
      const cm = homeOf(copy.id), known = ready.current && old?.all.includes(copy.id);
      if (live?.id === copy.id) wait = live.turn();
      else if (known && cm && !flight.current) { take(copy, cm, false); wait = FLY; }
      if (wait) lead.animate({ opacity: [0, 0] }, { duration: wait });
      else if (known) lead.animate({ opacity: [0, 1] }, { duration: 140 });            // 別張正在飛：原地淡入就好
      else lead.animate({ transform: ["translateY(56px)", "none"], opacity: [0, 1] }, GLIDE);
    }
    // 後面的等最前面那張快到了，才一張一張從它背後露出來
    fresh.forEach((c) => {
      const i = Number(c.dataset.i);
      if (!i || i >= LAYERS) return;
      const late = (lead ? Math.max(180, wait * 0.8) : 0) + (ready.current ? 0 : i * 60);
      slip(c, i, false, late).onfinish = (e) => (e.target as Animation).cancel();
      if (late) c.animate({ opacity: [0, 0] }, { duration: late });
    });
  }, [stacked.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (open) { shut.current?.focus({ preventScroll: true }); spread(false); } }, [open]);
  const close = () => {
    if (out) return;
    setOut(true);
    spread(true, () => {
      // 真的那一疊先畫好，飛的卡片才拿掉：看不出換過
      flushSync(() => { setOut(false); setOpen(false); });
      panel.current?.getAnimations({ subtree: true }).forEach((x) => x.id === "pin" && x.cancel());
      front.current?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // 卡片飛的時候只有那一疊要重畫，清單裡的訊息不用跟著重畫
  const full = useMemo(() => all.map((t, i) => <div key={t.post.id} className="pin-card">{i > 0 && <i className="pin-line" />}{children(t)}</div>), [all, children]);

  return (
    <div ref={root} className={["pins", open && !out && "open", !open && pinned.length === 0 && "none", !room && "flat"].filter(Boolean).join(" ")}>
      <button ref={front} type="button" className="pin-stack" aria-expanded={open} aria-label={`置頂訊息，共 ${pinned.length} 則，按一下打開`}
        onClick={(e) => { panel.current?.style.setProperty("--y", `${Math.round(e.currentTarget.getBoundingClientRect().top)}px`); setOpen(true); }}>
        {pinned.slice(0, LAYERS + 1).map(({ post: m }, i) => {
          const own = m.author_id === mine, who = m.author_id ? speaker(m.author_id) : { name: "（已離開的成員）", coach: false, badge: null }, kind = kindLabel(m.kind);
          return (
          <span key={m.id} className={own ? "pin-l me" : "pin-l"} data-id={m.id} data-i={i} style={{ "--i": i, zIndex: 999 - ids.indexOf(m.id) } as CSSProperties} aria-hidden={i > 0}>
            {!own && <Avatar size={40} />}
            <span className="pin-in">
              <span className="pin-top"><b>{own ? "你" : who.name}</b>
                {who.coach && <RoleBadge coach />}<CaptainBadge badge={who.badge} />
                <span className="faint">{relativeTime(m.created_at, now)}</span>
                {kind && <span className="tag">{kind}</span>}
                <span className="pin-tag"><Icon name="pin" size={14} width={2} />置頂</span></span>
              <span className="pin-text">{m.body}</span>
            </span>
            <span className="pin-n">{pinned.length > 1 && <span className="num">{pinned.length} 則</span>}<Caret /></span>
          </span>);
        })}
      </button>
      <div className="pin-shade" onClick={close} aria-hidden="true" />
      {/* 收起來時留著，寫到一半的回覆才不會不見 */}
      <div ref={panel} className="pin-list" hidden={!open} role="region" aria-label="置頂訊息">
        <div className="pin-bg" aria-hidden="true" />
        <div className="pin-head"><b>置頂 {all.length} 則</b>
          <IconButton ref={shut} icon="up" say="收起" onClick={close} /></div>
        <div className="pin-cards">
          {full}
        </div>
      </div>
    </div>
  );
}
