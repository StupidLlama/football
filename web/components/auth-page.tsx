"use client";
// 登入、忘記密碼、新密碼、確認 Email 共用的版面。
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { CONTACT_EMAIL } from "@/lib/policies";
import { Icon } from "./icons";
import { LogoLink, Split } from "./split";

export function AuthPage({ title, intro, back = "/login", backText = "回登入", announce = false, children }:
  { title: string; intro?: ReactNode; back?: string; backText?: string; announce?: boolean; children: ReactNode }) {
  // 整頁換成結果時，把焦點移到標題，螢幕報讀軟體才會唸出來
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (announce) head.current?.focus(); }, [announce, title]);
  return (
    <Split>
      <header className="split-top"><LogoLink size={28} />
        <Link className="btn btn-line btn-sm" href={back}><Icon name="back" size={16} />{backText}</Link>
      </header>
      <div className="split-form">
      <h1 ref={head} tabIndex={announce ? -1 : undefined}>{title}</h1>
      {intro && <p className="muted split-intro">{intro}</p>}
      {children}
      {CONTACT_EMAIL && (
        <p className="faint" style={{ marginTop: 24, fontSize: 14 }}>
          遇到問題？寄信到 <a className="law" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      )}
      </div>
    </Split>
  );
}
