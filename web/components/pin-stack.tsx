"use client";
// 聊天室最上面的置頂：像一疊卡片，最新置頂的在最前面，舊的往下、往後退、越來越淡。
// 往下看訊息時這疊會停在畫面最上面；按一下整疊散開成清單，可以看完整內容、回覆、取消置頂。
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { relativeTime, type Thread } from "@/lib/chat";
import type { Speaker } from "./chat-message";
import { EASE, isCalm } from "./motion-kit";
import { Caret, Icon } from "./icons";

const LAYERS = 3;

export function PinStack({ pinned, now, mine, speaker, children }: {
  /** 新的在前面 */
  pinned: Thread[]; now: Date; mine: string; speaker: (userId: string) => Speaker;
  /** 散開之後每一則怎麼畫 */
  children: (t: Thread) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState(false);                 // 正在收回去
  const panel = useRef<HTMLDivElement>(null), front = useRef<HTMLButtonElement>(null), shut = useRef<HTMLButtonElement>(null);

  /** 每張卡片從那一疊的位置散開；back = 倒過來收回去。卡片不透明、前面的蓋住後面的，字才不會疊在一起。 */
  const spread = (back: boolean) => {
    const el = panel.current;
    if (!el || isCalm()) return null;
    const top = el.getBoundingClientRect().top, cards = [...el.querySelectorAll<HTMLElement>(".pin-card")].slice(0, 6);
    const runs = cards.map((c, i) => {
      const k = Math.min(i, LAYERS - 1);
      const from = { transform: `translateY(${top - c.getBoundingClientRect().top + k * 11}px) scale(${1 - k * 0.035})` };
      const to = { transform: "none" };
      return c.animate(back ? [to, from] : [from, to], { duration: back ? 200 : 280, delay: back ? 0 : i * 25, easing: EASE, fill: back ? "forwards" : "backwards" });
    });
    return runs.at(-1) ?? null;
  };
  useLayoutEffect(() => { if (open) { spread(false); shut.current?.focus({ preventScroll: true }); } }, [open]);
  const close = () => {
    if (out) return;
    const run = spread(true);
    const end = () => {
      setOut(false); setOpen(false);
      panel.current?.querySelectorAll(".pin-card").forEach((c) => c.getAnimations().forEach((a) => a.cancel()));
      requestAnimationFrame(() => front.current?.focus({ preventScroll: true }));
    };
    if (!run) { end(); return; }
    setOut(true); run.onfinish = end;
  };
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) close(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={open && !out ? "pins open" : "pins"}>
      <button ref={front} type="button" className="pin-stack" aria-expanded={open} aria-label={`置頂訊息，共 ${pinned.length} 則，按一下打開`}
        onClick={(e) => { panel.current?.style.setProperty("--y", `${Math.round(e.currentTarget.getBoundingClientRect().top)}px`); setOpen(true); }} style={{ "--n": Math.min(pinned.length, LAYERS) - 1 } as CSSProperties}>
        {pinned.slice(0, LAYERS).map(({ post: m }, i) => (
          <span key={m.id} className="pin-l" style={{ "--i": i, zIndex: LAYERS - i } as CSSProperties} aria-hidden={i > 0}>
            <span className="pin-in">
              <span className="pin-top"><Icon name="pin" size={15} width={2} /><b>{m.author_id === mine ? "你" : m.author_id ? speaker(m.author_id).name : "（已離開的成員）"}</b>
                <span className="faint">{relativeTime(m.created_at, now)}</span></span>
              <span className="pin-text">{m.body}</span>
            </span>
            <span className="pin-n">{pinned.length > 1 && <span className="num">{pinned.length} 則</span>}<Caret /></span>
          </span>
        ))}
      </button>
      <div className="pin-shade" onClick={close} aria-hidden="true" />
      {/* 收起來時留著，寫到一半的回覆才不會不見 */}
      <div ref={panel} className="pin-list" hidden={!open} role="region" aria-label="置頂訊息">
        <div className="pin-head"><b>置頂 {pinned.length} 則</b>
          <button ref={shut} type="button" className="btn btn-line btn-sm" onClick={close}>收起<Caret up /></button></div>
        <div className="pin-cards">
          {pinned.map((t, i) => <div key={t.post.id} className="pin-card" style={{ zIndex: Math.max(1, 90 - i) }}>{children(t)}</div>)}
        </div>
      </div>
    </div>
  );
}
