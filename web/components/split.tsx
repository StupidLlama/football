"use client";
// 登入和選球隊的版面：一張大卡片，左邊是內容、右邊是會動的球場（跟首頁同一段動畫，拉近看進攻那半場）。
// 手機和窄的視窗只留左邊；動畫看不到時會自己暫停（BroadcastHero 用 useInView）。
import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { BroadcastHero } from "./broadcast-hero";
import { Logo } from "./ui";

export function Split({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="split">
      <div className="split-card">
        <div className="split-main">{children}</div>
        <div className="split-pic">
          <BroadcastHero />
          <p className="split-say">你的球隊，一個地方全看得到</p>
        </div>
      </div>
      {foot}
    </div>
  );
}

/** 可以點的 Logo：登入了就到選球隊那一頁，還沒登入就到首頁。 */
export function LogoLink({ size, onClick }: { size: number; onClick?: () => void }) {
  const { session } = useAuth();
  return <Link className="logo-link" href={session ? "/teams" : "/"} aria-label={session ? "選球隊" : "回首頁"} onClick={onClick}><Logo size={size} text /></Link>;
}
