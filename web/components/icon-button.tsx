"use client";
// 只有圖示的按鈕（全站共用）：沒有底框，但可以點的範圍一樣是 44×44。
// 滑鼠停著時圖示照自己的意思動一下、下面浮出名字；按下去彈一下、散開一圈（樣式在 globals.css 的 .btn-ico）。
// 只給「看圖就懂」的動作用（返回、編輯、刪除、複製…）；主要動作和看圖猜不到的留著文字。
import Link from "next/link";
import type { ComponentProps, MouseEvent, PointerEvent, ReactNode, Ref } from "react";
import { Icon, type IconName } from "./icons";
import { EASE, isCalm } from "./motion-kit";

type Look = {
  icon: IconName;
  /** 按鈕的名字：滑鼠停著時浮出來，也給螢幕閱讀器唸 */
  say: string;
  size?: number;
  /** 刪除、登出：紅色 */
  red?: boolean;
  /** 圖示旁邊的小東西（回覆的數量、更新的小圓點） */
  children?: ReactNode;
};

/** 按下去：圖示縮一下再彈回來，外面散開一圈。 */
export function tapIcon(el: Element) {
  if (isCalm()) return;
  el.querySelector("svg")?.animate([{ scale: 1 }, { scale: 0.72, offset: 0.3 }, { scale: 1.22, offset: 0.7 }, { scale: 1 }], { duration: 300, easing: EASE });
  el.querySelector(".ib-ring")?.animate([{ scale: 0.35, opacity: 0.7 }, { scale: 1.15, opacity: 0 }], { duration: 300, easing: "ease-out" });
}
/** 滑鼠、手指按下的那一刻就動；鍵盤沒有「按下」，等 click。 */
export const tapped = {
  onPointerDown: (e: PointerEvent) => tapIcon(e.currentTarget),
  onClickCapture: (e: MouseEvent) => { if (e.detail === 0) tapIcon(e.currentTarget); },
};
const look = (red: boolean | undefined, more: string | undefined) => ["btn btn-ico", red && "red", more].filter(Boolean).join(" ");
const inside = ({ icon, size = 21, children }: Look) => <><Icon name={icon} size={size} /><i className="ib-ring" aria-hidden="true" />{children}</>;

export function IconButton({ icon, say, size, red, className, children, ...rest }: Look & Omit<ComponentProps<"button">, "children"> & { ref?: Ref<HTMLButtonElement> }) {
  return <button type="button" aria-label={say} {...rest} {...tapped} data-i={icon} data-say={say} className={look(red, className)}>{inside({ icon, say, size, children })}</button>;
}
export function IconLink({ icon, say, size, red, className, children, ...rest }: Look & Omit<ComponentProps<typeof Link>, "children">) {
  return <Link aria-label={say} {...rest} {...tapped} data-i={icon} data-say={say} className={look(red, className)}>{inside({ icon, say, size, children })}</Link>;
}
