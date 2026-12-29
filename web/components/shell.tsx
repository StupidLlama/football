"use client";
// 球隊頁的外框：電腦版左邊選單；手機版上面一條（選單、頁名）、下面四個常用頁面、抽屜選單。
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { groupSeasons } from "@/lib/seasons";
import { useTeam } from "@/lib/team";
import type { TeamView } from "@/lib/teamview";
import { IconButton } from "./icon-button";
import { Caret, Icon, type IconName } from "./icons";
import { PullRefresh } from "./motion";
import { slidingBox } from "./motion-kit";
import { TeamSkeleton } from "./skeleton";
import { LogoLink } from "./split";
import { ErrorBox, Footer, RoleBadge, Soon } from "./ui";
import { UpdateDot, UpdatePopup } from "./updates";
import { FeedbackNavLink } from "./feedback";
import { InstallGuideAuto, InstallGuideLink } from "./install-guide";

// 順序是 Evan 2026-12-28 定的；管理專區（key）用重要顏色
type NavItem = { key?: boolean; href: string; label: string; icon: IconName; soon?: string; badge?: number; match?: (p: string) => boolean };

export function navItems(teamId: string, v: TeamView, isAdmin: boolean): NavItem[] {
  const base = `/t/${teamId}`;
  const needForm = !!v.myPlayer && !v.myPlayer.scores;
  const items: NavItem[] = [
    { href: `${base}/home`, label: "首頁", icon: "home" },
    { href: base, label: "我的", icon: "me", match: (p) => p === base },
    { href: `${base}/form`, label: "能力表", icon: "form", badge: needForm ? 1 : 0 },
    { href: `${base}/players`, label: "球員", icon: "players", match: (p) => p.startsWith(`${base}/players`) },
    { href: `${base}/practice`, label: "練習", icon: "practice" },
    { href: `${base}/matches`, label: "比賽", icon: "matches" },
    { href: `${base}/lineup`, label: "組隊", icon: "lineup" },
    { href: `${base}/chat`, label: "聊天室", icon: "chat", badge: v.chat.unread },
    { href: `${base}/analyse`, label: "影片分析", icon: "video" },
  ];
  // v2.6.1：所有人都看得到「管理專區」；一般球員進去只有「輸入管理員碼」，變成球隊管理員後才有管理工具
  items.push({ href: `${base}/coach`, label: "管理專區", icon: "coach", key: true, badge: v.isCoach || isAdmin ? v.claims.length : 0 });
  return items;
}

const isOn = (n: NavItem, path: string) => (n.match ? n.match(path) : path === n.href || path.startsWith(`${n.href}/`));

/** 選單的兩組連結＋底色。底色是一塊，點了哪一項就先滑過去，頁面再換。 */
function Menu({ teamId, items, path, onGo }: { teamId: string; items: NavItem[]; path: string; onGo?: () => void }) {
  const { signOut } = useAuth();
  const router = useRouter();
  const box = useRef<HTMLDivElement | null>(null);
  const box3 = useRef<ReturnType<typeof slidingBox> | null>(null);
  const place = (el: HTMLElement | null, slide: boolean) => {
    const b = box.current;
    if (!b) return;
    box3.current ??= slidingBox([...b.querySelectorAll<HTMLElement>(".side-mark")], true, 240);
    if (!el || !el.offsetHeight) { box3.current.hide(); return; }
    const top = el.getBoundingClientRect().top - b.getBoundingClientRect().top;
    box3.current.put({ from: top, to: top + el.offsetHeight, cross: 0, size: b.offsetWidth }, slide);
  };
  const first = useRef(true);
  useLayoutEffect(() => {
    place(box.current?.querySelector<HTMLElement>("[aria-current=page]") ?? null, !first.current);
    first.current = false;
  }, [path, items.length]);
  const onClick = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const a = (e.target as HTMLElement).closest<HTMLElement>("a.side-item");
    // 有沒存的修改時 useLeaveGuard 會先攔下來，這裡就收不到點擊，底色留在原地
    if (a) { place(a, true); onGo?.(); }
  };
  return (
    <div ref={box} className="side-nav" onClick={onClick}>
      <span className="side-mark a" aria-hidden="true" /><span className="side-mark m" aria-hidden="true" /><span className="side-mark b" aria-hidden="true" />
      <nav aria-label="球隊功能" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {items.map((n) => (
          <Link key={n.href} href={n.href} prefetch className={n.key ? "side-item key" : "side-item"} aria-current={isOn(n, path) ? "page" : undefined}>
            <Icon name={n.icon} />
            <span style={{ flex: 1 }}>{n.label}</span>
            {n.soon && <Soon text={n.soon} />}
            {!!n.badge && <span className="badge" aria-label={`${n.badge} 件待處理`}>{n.badge > 99 ? "99+" : n.badge}</span>}
          </Link>
        ))}
      </nav>
      <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 2 }}>
        <Link className="side-item" href={`/settings?team=${teamId}`} aria-current={path === "/settings" ? "page" : undefined}>
          <Icon name="settings" /><span style={{ flex: 1 }}>設定</span>
        </Link>
        <Link className="side-item" href="/updates" aria-current={path === "/updates" ? "page" : undefined}>
          <Icon name="updates" /><span style={{ flex: 1 }}>更新紀錄</span><UpdateDot />
        </Link>
        <InstallGuideLink onGo={onGo} />
        <FeedbackNavLink active={path === "/feedback"} />
        <button type="button" className="side-item red" onClick={async () => { await signOut(); router.replace("/"); }}>
          <Icon name="logout" /><span style={{ flex: 1 }}>登出</span>
        </button>
      </div>
    </div>
  );
}

/** 球隊和賽季：按下去列出其他賽季、其他球隊（現在這一季不重複列）。 */
function TeamMenu({ v, onGo }: { v: TeamView; onGo?: () => void }) {
  const auth = useAuth();
  const [state, setState] = useState<"" | "open" | "out">("");
  const box = useRef<HTMLDivElement | null>(null);
  const close = () => setState((s) => (s === "open" ? "out" : s));
  useEffect(() => {
    if (state === "out") { const t = setTimeout(() => setState(""), 150); return () => clearTimeout(t); }
    if (state !== "open") return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close(); box.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc, true); };
  }, [state]);

  const team = v.data.team;
  const all = auth.teams ?? [];
  const seasons = all.filter((t) => t.team.lineage_id === team.lineage_id && t.team.id !== team.id);
  const more = groupSeasons(all).length > 1;
  const tile = <span className="team-tile" aria-hidden="true">{[...team.name][0]}</span>;      // 選單收成一排圖示時，球隊只剩這一格
  const head = (
    <span className="team-name" style={{ minWidth: 0 }}>
      <b style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", lineHeight: 1.3 }}>{team.name}</b>
      <span className="faint" style={{ fontSize: 13, lineHeight: 1.3 }}>{team.season || "沒有填賽季"}{v.archived && " · 舊賽季"}</span>
    </span>
  );
  if (!seasons.length && !more) return <div className="team-menu team-btn" style={{ display: "flex", alignItems: "center", boxSizing: "border-box", width: "auto" }}>{tile}{head}</div>;
  return (
    <div ref={box} className="team-menu">
      <button type="button" className="btn btn-line team-btn" aria-expanded={state === "open"} aria-label={`${team.name} ${team.season ?? ""}，換賽季或球隊`}
        onClick={() => (state === "open" ? close() : setState("open"))}>{tile}{head}<Caret up={state === "open"} /></button>
      {state && (
        <div className={state === "out" ? "team-pop out" : "team-pop"}>
          {seasons.map(({ team: t }) => (
            <Link key={t.id} className="side-item" href={`/t/${t.id}`} onClick={() => { close(); onGo?.(); }}>
              <span style={{ flex: 1 }}>{t.season || t.name}</span>{t.archived_at && <span className="faint" style={{ fontSize: 13 }}>舊賽季</span>}
            </Link>
          ))}
          <Link className="side-item" href="/teams" onClick={() => { close(); onGo?.(); }}>
            <span style={{ flex: 1 }}>{more ? "換別支球隊" : "所有球隊和賽季"}</span><Icon name="next" size={18} />
          </Link>
        </div>
      )}
    </div>
  );
}

/** 手機最下面：四個常用的頁面，跟選單裡是同一份連結和數字。 */
function BottomBar({ items, path }: { items: NavItem[]; path: string }) {
  const pick = (icon: IconName) => items.find((n) => n.icon === icon)!;
  return (
    <nav className="bottombar" aria-label="常用頁面">
      {([["home", "首頁"], ["matches", "比賽"], ["chat", "聊天"], ["me", "我的"]] as const).map(([icon, label]) => {
        const n = pick(icon);
        return (
          <Link key={icon} href={n.href} prefetch aria-current={isOn(n, path) ? "page" : undefined}>
            <span className="bi"><Icon name={icon} size={22} />{!!n.badge && <span className="badge" aria-label={`${n.badge} 則新的`}>{n.badge > 99 ? "99+" : n.badge}</span>}</span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** 電腦和平板左邊的選單：平常只露出一排圖示，碰到才整塊滑出來、蓋在頁面上（頁面不會被推走）。Evan 2026-12-29。
 *  滑鼠移上去就打開、點圖示直接換頁；手指第一下只打開，再點才換頁；鍵盤 Tab 進來也會打開。 */
function SideRail({ children }: { children: (shut: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement | null>(null), finger = useRef(false), gone = useRef(0);
  const shut = () => { gone.current = Date.now(); setOpen(false); };
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) shut(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") shut(); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <aside ref={box} className={open ? "sidebar open" : "sidebar"} aria-label="主選單"
           onPointerMove={(e) => { if (!open && e.pointerType === "mouse" && Date.now() - gone.current > 700) setOpen(true); }}      // 剛點完一項先收起來，滑鼠還在上面、再動才又打開
           onPointerLeave={(e) => { if (e.pointerType === "mouse") shut(); }}
           onFocus={(e) => { if (e.target.matches(":focus-visible")) setOpen(true); }}
           onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) shut(); }}
           onPointerDownCapture={(e) => { finger.current = e.pointerType !== "mouse"; }}
           onClickCapture={(e) => { if (!open && finger.current) { e.preventDefault(); e.stopPropagation(); setOpen(true); } finger.current = false; }}>
      {children(shut)}
    </aside>
  );
}

/** 舊賽季：只能看。連到同一個系列最新的賽季（在「選球隊」頁）。 */
function ArchivedBanner({ teamId }: { teamId: string }) {
  const auth = useAuth();
  const { view } = useTeam();
  const lineage = view?.data.team.lineage_id;
  const latest = (auth.teams ?? []).filter((t) => t.team.lineage_id === lineage && !t.team.archived_at && t.team.id !== teamId)[0];
  return (
    <div className="status" role="status" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ flex: "1 1 260px" }}><b>這是舊賽季，只能看、不能修改。</b>
        <span className="muted"> 資料都還在，可以查當時的名單、比賽和能力表。</span></span>
      <Link className="btn btn-main btn-sm" href={latest ? `/t/${latest.team.id}` : "/teams"}>{latest ? `到最新賽季（${latest.team.season ?? latest.team.name}）` : "回到選球隊"}</Link>
    </div>
  );
}

const TITLES: [RegExp, string][] = [
  [/\/players\/[^/]+$/, "球員報告"], [/\/players$/, "球員"], [/\/home$/, "首頁"], [/\/form$/, "能力表"],
  [/\/claim$/, "找到自己"], [/\/coach$/, "管理專區"], [/\/lineup$/, "組隊"], [/\/matches\/[^/]+$/, "比賽詳情"],
  [/\/matches$/, "比賽"], [/\/analyse$/, "影片分析"], [/\/chat$/, "聊天室"], [/\/practice$/, "練習"],
];

/** 手機可以往下拉重新整理的頁面（不含正在填表單、排陣容、打字的頁面）。 */
const PULL = /^\/t\/[^/]+(\/(home|matches|players|practice))?$/;

export function TeamShell({ teamId, children }: { teamId: string; children: ReactNode }) {
  const { view, loading, error, missing, reload } = useTeam();
  const auth = useAuth();
  const path = usePathname() ?? "";
  const router = useRouter();
  const [drawer, setDrawer] = useState<"" | "open" | "out">("");
  const menuBtn = useRef<HTMLButtonElement | null>(null);
  const shut = () => setDrawer((d) => (d === "open" ? "out" : d));

  useEffect(() => { setDrawer((d) => (d === "open" ? "out" : d)); }, [path]);
  // 收起來的動畫播完才拿掉
  useEffect(() => {
    if (drawer !== "out") return;
    const t = setTimeout(() => setDrawer(""), 230);
    return () => clearTimeout(t);
  }, [drawer]);
  useEffect(() => {
    if (drawer !== "open") return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { shut(); menuBtn.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    // 抽屜打開時鎖住後面的頁面，只捲抽屜
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [drawer]);
  // 被移出球隊、或網址打錯：回到選球隊
  useEffect(() => {
    if (missing) { auth.reload(); router.replace("/teams"); }
  }, [missing]); // eslint-disable-line react-hooks/exhaustive-deps

  // 每一頁先準備好：手機的選單平常收著，裡面的連結不會自己準備，所以在這裡一起做。電腦有側邊欄，連結自己會做。
  const ready = !!view;
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      const full = { kind: "full" } as Parameters<typeof router.prefetch>[1];
      for (const p of ["", "/home", "/players", "/form", "/lineup", "/matches", "/analyse", "/chat", "/practice", "/coach"]) router.prefetch(`/t/${teamId}${p}`, full);
      for (const p of [`/settings?team=${teamId}`, "/updates", "/feedback", "/teams"]) router.prefetch(p, full);
    }, 600);
    return () => clearTimeout(t);
  }, [ready, teamId, router]);

  if (error) return <div className="narrow"><ErrorBox text={error} onRetry={reload} /></div>;
  if (loading || !view) return <TeamSkeleton />;

  const items = navItems(teamId, view, !!auth.profile?.is_admin);
  const title = TITLES.find(([re]) => re.test(path))?.[1] ?? (path.endsWith(teamId) ? "我的" : view.data.team.name);

  const waiting = items.some((n) => !!n.badge);

  return (
    <>
      <div className="mobilebar">
        <IconButton ref={menuBtn} icon="menu" size={24} say="選單" onClick={() => setDrawer("open")} aria-label={waiting ? "打開選單（有還沒處理的事）" : "打開選單"} aria-expanded={drawer === "open"}>
          {waiting && <span className="update-dot" />}
        </IconButton>
        <span className="t">{title}</span>
        <RoleBadge coach={view.isCoach} />
      </div>
      <div className="app">
        <SideRail>{(shut) => (<>
          <div className="side-logo"><LogoLink size={30} /></div>
          <TeamMenu v={view} onGo={shut} />
          <Menu teamId={teamId} items={items} path={path} onGo={shut} />
        </>)}</SideRail>
        <main className={/\/chat$/.test(path) ? "main chat" : /\/analyse$/.test(path) ? "main wide" : "main"}>
          <div key={path} className="page-in" data-split="">
            {PULL.test(path) && <PullRefresh onRefresh={reload} />}
            {view.archived && <ArchivedBanner teamId={teamId} />}
            {children}
          </div>
          {!/\/chat$/.test(path) && <Footer />}
        </main>
      </div>
      <BottomBar items={items} path={path} />
      <UpdatePopup />
      <InstallGuideAuto />
      {drawer && (
        <div className={drawer === "out" ? "drawer out" : "drawer"}>
          <div className="drawer-panel" role="dialog" aria-modal="true" aria-label="主選單">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 0 12px 8px" }}>
              <LogoLink size={26} onClick={shut} />
              <IconButton icon="close" say="關閉選單" onClick={shut} autoFocus />
            </div>
            <TeamMenu v={view} onGo={shut} />
            <Menu teamId={teamId} items={items} path={path} onGo={() => setTimeout(shut, 180)} />
          </div>
          <button type="button" className="drawer-shade" onClick={shut} aria-label="關閉選單" tabIndex={-1} />
        </div>
      )}
    </>
  );
}
