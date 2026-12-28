"use client";
// 下拉選單（v3.3）：寫法跟 <select> 一樣（裡面放 <option>／<optgroup>），清單自己畫。
// 手機內建的清單不能決定位置和寬度，所以自己畫：從 ▼ 展開、跟框一樣寬；換選項時新的字浮上來把舊的推走。
import { Children, isValidElement, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Caret } from "./icons";
import { useReducedMotion } from "./anim";

type Opt = { value: string; text: string; disabled: boolean; group?: string };
type OptionProps = { value?: string | number; children?: ReactNode; disabled?: boolean; label?: string };

const plain = (n: ReactNode): string => Children.toArray(n).map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : "")).join("");

/** 把 <option>、<optgroup> 攤平成一個清單。 */
function read(children: ReactNode, group?: string): Opt[] {
  return Children.toArray(children).flatMap((c) => {
    if (!isValidElement<OptionProps>(c)) return [];
    if (c.type === "optgroup") return read(c.props.children, c.props.label);
    if (c.type !== "option") return read(c.props.children, group);
    const text = plain(c.props.children);
    return [{ value: String(c.props.value ?? text), text, disabled: !!c.props.disabled, group }];
  });
}

export function Select({ value, onChange, children, className = "", style, disabled = false, id, "aria-label": label }: {
  value: string | number; onChange: (e: { target: { value: string } }) => void; children: ReactNode;
  className?: string; style?: CSSProperties; disabled?: boolean; id?: string; "aria-label"?: string;
}) {
  const opts = read(children);
  const cur = Math.max(0, opts.findIndex((o) => o.value === String(value)));
  const text = opts[cur]?.text ?? "";
  const uid = useId();
  const box = useRef<HTMLSpanElement | null>(null);
  const list = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [up, setUp] = useState(false);
  const [room, setRoom] = useState(292);
  const [at, setAt] = useState(cur);
  const calm = useReducedMotion();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // 換掉的字：留著舊的往上推，動畫跑完就拿掉
  const [old, setOld] = useState<string | null>(null);
  const [prev, setPrev] = useState(text);
  if (prev !== text) { setPrev(text); setOld(calm ? null : prev); }

  const show = () => {
    if (disabled || !box.current) return;
    if (timer.current) clearTimeout(timer.current);
    const b = box.current.getBoundingClientRect();
    const under = window.innerHeight - b.bottom - 16, over = b.top - 72, want = Math.min(292, opts.length * 44 + 10);
    const flip = under < want && over > under;
    setUp(flip); setRoom(Math.max(140, Math.min(292, flip ? over : under)));
    setAt(cur); setClosing(false); setOpen(true);
  };
  const hide = () => {
    if (!open || closing) return;
    if (calm) { setOpen(false); return; }
    setClosing(true);
    timer.current = setTimeout(() => { setOpen(false); setClosing(false); }, 160);
  };
  const choose = (i: number) => {
    const o = opts[i];
    if (!o || o.disabled) return;
    hide();
    if (i !== cur) onChange({ target: { value: o.value } });
  };

  // 點外面就關掉；鍵盤移到看不見的選項時捲過去
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) hide(); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  });
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, at]);

  const step = (from: number, d: number) => {
    let i = from + d;
    while (opts[i]?.disabled) i += d;
    if (opts[i]) setAt(i);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open || closing) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); step(at, 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); step(at, -1); }
    else if (e.key === "Home") { e.preventDefault(); step(-1, 1); }
    else if (e.key === "End") { e.preventDefault(); step(opts.length, -1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(at); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); }
    else if (e.key === "Tab") hide();
  };

  return (
    <span ref={box} className={`sel ${open ? "open" : ""} ${up ? "up" : ""} ${className.replace("field", "").trim()}`} style={style}>
      <button type="button" id={id} className="field sel-btn" disabled={disabled} role="combobox" aria-haspopup="listbox" aria-expanded={open && !closing}
        aria-controls={open ? `${uid}l` : undefined} aria-activedescendant={open ? `${uid}${at}` : undefined}
        aria-label={label ? `${label}：${text}` : undefined}
        onClick={() => (open && !closing ? hide() : show())} onKeyDown={onKey} onBlur={hide}>
        <span className="sel-text">
          {/* 看不見的全部選項：框的寬度照最長的字，換選項時不會變寬變窄 */}
          <span className="sel-size" aria-hidden="true">{opts.map((o, i) => <span key={i}>{o.text}</span>)}</span>
          {old !== null && <span key={`o${old}${text}`} className="sel-old" aria-hidden="true" onAnimationEnd={() => setOld(null)}>{old}</span>}
          <span key={text} className={old !== null ? "sel-now move" : "sel-now"}>{text}</span>
        </span>
        <Caret />
      </button>
      {open && (
        <span ref={list} id={`${uid}l`} role="listbox" aria-label={label} className={closing ? "sel-list out" : "sel-list"} style={{ maxHeight: room }}
          onMouseDown={(e) => e.preventDefault()  /* 按下時按鈕不能失焦，不然清單會在放開之前就關掉 */}>
          {opts.map((o, i) => (
            <span key={i} role="presentation" style={{ display: "contents" }}>
              {o.group && o.group !== opts[i - 1]?.group && <span className="sel-group" role="presentation">{o.group}</span>}
              <span role="option" id={`${uid}${i}`} data-i={i} aria-selected={i === cur} aria-disabled={o.disabled || undefined}
                className={i === at ? "sel-opt at" : "sel-opt"} onPointerEnter={() => !o.disabled && setAt(i)}
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); choose(i); }}>{o.text}</span>
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
