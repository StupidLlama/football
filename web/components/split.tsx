"use client";
// 登入和選球隊的版面：剛好一整個畫面、不捲動，左邊是內容、右邊是會動的球場（藍隊一直傳球，沒有比分和時間）。
// 手機和窄的視窗只留左邊；動畫看不到時會自己暫停。
import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { PassingPitch } from "./passing-pitch";
import { Logo } from "./ui";

export function Split({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="split">
      <div className="split-card">
        <div className="split-main">{children}{foot}</div>
        {/* 球場左邊的邊是一條 S 形的曲線，用比例畫，所以跟著視窗大小走 */}
        <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
          <clipPath id="split-wave" clipPathUnits="objectBoundingBox"><path d="M.13 0C.02 .16 -.02 .32 .03 .5C.08 .68 .1 .84 .02 1L1 1L1 0Z" /></clipPath>
        </svg>
        <div className="split-pic">
          <PassingPitch />
          <p className="split-say">你的球隊，一個地方全看得到</p>
        </div>
      </div>
    </div>
  );
}

/** 可以點的 Logo：登入了就到選球隊那一頁，還沒登入就到首頁。 */
export function LogoLink({ size, onClick }: { size: number; onClick?: () => void }) {
  const { session } = useAuth();
  return <Link className="logo-link" href={session ? "/teams" : "/"} aria-label={session ? "選球隊" : "回首頁"} onClick={onClick}><Logo size={size} text /></Link>;
}
