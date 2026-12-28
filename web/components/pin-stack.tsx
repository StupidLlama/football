"use client";
// 聊天室最上面的置頂：像一疊卡片，最新的訊息在最前面（最下面），舊的從上面露出一條邊，越舊越暗、越透明，到看不見。
// 置頂的訊息在聊天裡原本的位置也看得到，但不會同時出現兩份：捲到它的時候，卡片縮成泡泡飛回原位；
// 原位離開畫面，它再浮上來疊好（什麼時候算看得到在 lib/pin-home.ts，飛的樣子在 fly()）。
// 按一下整疊散開成清單，可以看完整內容、回覆、取消置頂。卡片的樣子跟聊天裡的訊息一樣。
import { IconButton } from "./icon-button";
import { flushSync } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { relativeTime, type Thread } from "@/lib/chat";
import type { Speaker } from "./chat-message";
import { EASE, isCalm } from "./motion-kit";
import { atHome, flightAt, type Box } from "@/lib/pin-home";
import { kindLabel } from "@/lib/chat";
import { Caret, Icon } from "./icons";
import { Avatar, CaptainBadge, RoleBadge } from "./ui";

const LAYERS = 4, PEEK = 12, ROOM = 129;                             // 看得到幾張、舊的每張往上露出幾像素
const GLIDE = { duration: 300, easing: "cubic-bezier(.22, .8, .3, 1)", fill: "backwards" } as const;

const FLY = 360;
const homeOf = (id: string) => document.querySelector<HTMLElement>(`.cm-list [data-post="${CSS.escape(id)}"] .cm`);
/** 訊息在聊天裡看得到的那一塊：自己的是藍色泡泡，別人的是整列。 */
const bubbleOf = (cm: HTMLElement) => (cm.classList.contains("me") ? cm.querySelector<HTMLElement>(".cm-body")! : cm);
const boxOf = (e: Element): Box => { const q = e.getBoundingClientRect(); return { x: q.left, y: q.top, w: q.width, h: q.height }; };

/** 照著那一疊裡的某一張做一張會飛的，連明暗都一樣，飛完換回真的那張時看不出來。 */
function copyOf(layer: HTMLElement) {
  const look = getComputedStyle(layer), card = layer.cloneNode(true) as HTMLElement;
  card.classList.add("pin-fly"); card.setAttribute("aria-hidden", "true"); card.removeAttribute("style");
  card.style.background = look.backgroundColor; card.style.filter = look.filter; card.style.zIndex = look.zIndex;
  return { card, from: boxOf(layer), dim: layer.dataset.i === "0" ? 1 : Number(look.opacity) };
}
type Copy = ReturnType<typeof copyOf>;

/** 卡片在「那一疊」和一則訊息（聊天裡的原位、散開的清單）之間變形飛過去。邊捲邊飛也對得準：每一格都重新看訊息在哪裡。
 *  into = 飛的卡片放在哪裡：放在那一疊裡面，才會從前面那幾張的後面鑽出來、鑽回去，不會蓋過它們。
 *  只動 transform、clip-path、opacity。down = 從那一疊飛去訊息；回來的時候卡片留到 done 之後才拿掉，中間不會空一下。 */
function fly({ card, from, dim }: Copy, cm: HTMLElement, down: boolean, into: HTMLElement, done?: () => void) {
  const low = document.querySelector(".chat-bar")?.getBoundingClientRect().top ?? window.innerHeight, high = Math.max(from.h, bubbleOf(cm).offsetHeight);
  const own = card.classList.contains("me"), inner = [...card.children] as HTMLElement[], count = card.querySelector<HTMLElement>(".pin-n");
  card.style.width = `${from.w}px`; card.style.height = `${high}px`;
  into.appendChild(card);
  // 飛的時候訊息先空著，快到了才淡入，不會看到兩份
  cm.animate(down ? [{ opacity: 0 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: 0.2 }, { opacity: 0 }], { duration: FLY, fill: down ? "none" : "forwards", id: "pin" });
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / FLY), k = down ? p : 1 - p, to = boxOf(bubbleOf(cm));
    to.y = Math.max(from.y - 90, Math.min(low - 20, to.y));                           // 捲得太快、訊息已經跑遠了：只飛到畫面邊
    const q = flightAt(from, to, k), m = 8 * Math.max(0, 1 - 4 * k);                  // m：還在那一疊時陰影要露出來
    card.style.transform = `translate(${q.x.toFixed(1)}px, ${q.y.toFixed(1)}px)`;
    card.style.clipPath = `inset(${-m}px ${(from.w - q.w - m).toFixed(1)}px ${(high - q.h - m).toFixed(1)}px ${-m}px round ${q.r.toFixed(1)}px)`;
    card.style.opacity = String(Math.min(1, (1 - k) / 0.2) * (dim + (1 - dim) * Math.min(1, k * 4)));
    // 裡面的字跟著對到訊息裡的位置（兩邊的留白不一樣）
    const near = Math.min(1, k / 0.72);
    inner.forEach((e) => { e.style.transform = own ? `translate(${-2 * near}px, ${-2 * near}px)` : `translate(${-16 * near}px, ${-12 * near}px)`; });
    if (count) count.style.opacity = dim === 1 ? String(Math.max(0, 1 - 5 * k)) : "0";
    if (p < 1 && cm.isConnected) { requestAnimationFrame(step); return; }
    if (down) { card.remove(); if (cm.isConnected) bubbleOf(cm).animate([{ scale: 1.02 }, { scale: 1 }], { duration: 160, easing: EASE }); }
    done?.();
    if (!down) { card.remove(); cm.getAnimations().forEach((x) => x.id === "pin" && x.cancel()); }
  };
  step(t0);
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
    const small = `inset(0 0 calc(100% - ${stack.offsetHeight}px) 0 round 16px)`, full = "inset(0 0 0 0 round 16px)";
    el.animate(back ? { clipPath: [full, small], opacity: [1, 1, 0], offset: [0, 0.6, 1] } : { clipPath: [small, full], opacity: [0, 1, 1], offset: [0, 0.25, 1] },
      { duration: FLY, easing: EASE, fill: back ? "forwards" : "backwards", id: "pin" });
    const layers = [...stack.querySelectorAll<HTMLElement>(".pin-l:not(.pin-fly)")].slice(0, LAYERS);
    let left = layers.length;
    if (!left) { done?.(); return; }
    const one = () => { if (--left === 0) done?.(); };
    for (const l of layers) {
      const cm = el.querySelector<HTMLElement>(`[data-post="${CSS.escape(l.dataset.id!)}"] .cm`);
      if (cm) fly(copyOf(l), cm, !back, el.parentElement!, one); else one();
    }
  };

  // 看每一則的原位在不在畫面上（捲動、改視窗大小、訊息變多變少的時候）
  const at = useRef(home), going = useRef<{ copy: Copy; id: string }[]>([]), listTop = useRef(0), ready = useRef(false);
  const look = useRef(() => {});
  look.current = () => {
    const box = root.current, stack = front.current, list = document.querySelector<HTMLElement>(".cm-list"), bar = document.querySelector<HTMLElement>(".chat-bar");
    if (!box || !stack || !list || !bar || open) return;
    const top = parseFloat(getComputedStyle(box).top), view = { top, bottom: bar.getBoundingClientRect().top };
    const seenFrom = (y: number) => ids.filter((id) => { const cm = homeOf(id); return cm && atHome(boxOf(cm), { ...view, top: y }, at.current.includes(id)); });
    // 每一則都看得到就沒有那一疊，不用扣掉它蓋住的地方
    const whole = seenFrom(top), next = whole.length === ids.length ? whole : seenFrom(top + ROOM);
    listTop.current = list.getBoundingClientRect().top;
    // 捲到最上面時每一則置頂都看得到：那一疊不會出現在那裡，就不用留位置
    const start = listTop.current + window.scrollY - (box.classList.contains("flat") ? 0 : ROOM);
    setRoom(ids.some((id) => { const cm = homeOf(id); return !cm || start + cm.getBoundingClientRect().top - listTop.current > view.bottom - 40; }));
    if (next.join() === at.current.join()) return;
    if (ready.current && !isCalm()) {
      for (const c of stack.querySelectorAll<HTMLElement>(".pin-l:not(.pin-fly)")) {
        const id = c.dataset.id!;
        if (next.includes(id)) going.current.push({ copy: copyOf(c), id });
      }
    }
    at.current = next; setHome(next);
  };
  useLayoutEffect(() => { look.current(); }, [ids.join(), open, children]); // eslint-disable-line react-hooks/exhaustive-deps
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
    window.addEventListener("scroll", on, { passive: true }); window.addEventListener("resize", on);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);

  // 那一疊換了：飛回原位的、從原位浮上來的、剛打開聊天室時一張一張疊上去的
  const seen = useRef<{ stack: string[]; all: string[] } | null>(null), stacked = pinned.map((t) => t.post.id);
  useLayoutEffect(() => {
    const old = seen.current, box = front.current, leaving = going.current.splice(0);
    seen.current = { stack: stacked, all: ids };
    leaving.forEach((g) => { const cm = homeOf(g.id); if (cm && box) fly(g.copy, cm, true, box); });
    if (!box || open || isCalm()) return;
    const cards = [...box.querySelectorAll<HTMLElement>(".pin-l:not(.pin-fly)")];
    cards.forEach((c, i) => {
      const id = c.dataset.id!, there = `translateY(${-i * PEEK}px)`, dim = Number(getComputedStyle(c).opacity);
      if (old?.stack.includes(id)) return;
      if (ready.current && old?.all.includes(id) && i < LAYERS) {
        const cm = homeOf(id);
        if (!cm) return;
        fly(copyOf(c), cm, false, box);
        c.animate({ opacity: [0, 0, dim], offset: [0, 0.9, 1] }, { duration: FLY });
      } else c.animate({ transform: ["translateY(56px)", there], opacity: [0, dim] }, { ...GLIDE, delay: ready.current ? 0 : (Math.min(cards.length, LAYERS) - 1 - i) * 70 });
    });
  }, [stacked.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => { if (open) { shut.current?.focus({ preventScroll: true }); spread(false); } }, [open]);
  const close = () => {
    if (out) return;
    setOut(true);
    spread(true, () => {
      // 真的那一疊先畫好，飛的卡片才拿掉：看不出換過
      flushSync(() => { setOut(false); setOpen(false); });
      panel.current?.getAnimations().forEach((x) => x.id === "pin" && x.cancel());
      front.current?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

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
        <div className="pin-head"><b>置頂 {all.length} 則</b>
          <IconButton ref={shut} icon="up" say="收起" onClick={close} /></div>
        <div className="pin-cards">
          {all.map((t, i) => <div key={t.post.id} className="pin-card" style={{ zIndex: Math.max(1, 90 - i) }}>{children(t)}</div>)}
        </div>
      </div>
    </div>
  );
}
