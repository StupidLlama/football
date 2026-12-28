"use client";
// 等你確認的認領：按了以後一片蓋過去，7 秒內可以復原；7 秒後（或離開這一頁）才真的送出。
import { useEffect, useRef, useState } from "react";
import { actions, type Membership } from "@/lib/api";
import { message } from "@/lib/status";
import { useTeamView } from "@/lib/team";
import { Icon } from "./icons";
import { ErrorBox, useToast } from "./ui";

const UNDO_MS = 7000;
type Step = "ask" | "on" | "past";   // 還沒按、蓋著等復原、送出了

/** 這個人的這一次申請：改認領別人、被拒絕後再申請，都算新的一件。 */
const signOf = (m: Membership) => [m.user_id, m.claim_player_id, m.claim_new_name, m.claim_at].join("|");

function ClaimRow({ m, who, want, onError, onHold }: { m: Membership; who: string; want: string; onError: (text: string) => void; onHold: (on: boolean) => void }) {
  const v = useTeamView();
  const say = useToast();
  const now = useRef(v.claims);
  now.current = v.claims;
  const [step, setStep] = useState<Step>("ask");
  const [yes, setYes] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waiting = useRef<(() => void) | null>(null);
  const alive = useRef(true);

  const decide = (approve: boolean) => {
    if (step !== "ask") return;
    setYes(approve); setStep("on"); onError(""); onHold(true);
    waiting.current = async () => {
      waiting.current = null;
      if (timer.current) clearTimeout(timer.current);
      const fail = (text: string) => {
        void v.reload();
        if (alive.current) { setStep("ask"); onHold(false); onError(text); } else say(`${who} 的認領沒有處理成功：${text}`);
      };
      // 等的這 7 秒裡他改認領別人了：送出去會同意到另一個名字，所以不送
      if (!now.current.some((x) => signOf(x) === signOf(m))) { fail("他剛剛改了申請，請再看一次"); return; }
      const r = await actions.decideClaim(v.data.team.id, m.user_id, approve);
      if (r.status === "ok") { if (alive.current) setStep("past"); void v.reload(); } else fail(message(r));
    };
    timer.current = setTimeout(() => waiting.current?.(), UNDO_MS);
  };
  const undo = () => { if (timer.current) clearTimeout(timer.current); waiting.current = null; setStep("ask"); onHold(false); };
  useEffect(() => {
    alive.current = true;
    // 切到別的 App、關掉分頁：馬上送出，不等 7 秒；重新整理或關掉時瀏覽器會先問一次，讓它有時間送完
    const hide = () => { if (document.visibilityState === "hidden") waiting.current?.(); };
    const leave = (e: BeforeUnloadEvent) => { if (waiting.current) { waiting.current(); e.preventDefault(); } };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("beforeunload", leave);
    return () => {
      alive.current = false; waiting.current?.();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);

  return (
    <div className={`claim ${step === "ask" ? "" : step}`}>
      <div className="claim-row" inert={step === "on"}>
        <span className="grow"><b>{who}</b><span className="faint" style={{ display: "block", fontSize: 14 }}>{step === "past" ? (yes ? "帳號已經連到名單上了" : "沒有連到名單") : want}</span></span>
        {step === "past" ? <span className="muted">{yes ? "已同意" : "已拒絕"}</span> : (
          <span className="acts">
            <button type="button" className="btn btn-main btn-sm" onClick={() => decide(true)}>同意</button>
            <button type="button" className="btn btn-line btn-sm" onClick={() => decide(false)}>不同意</button>
          </span>
        )}
      </div>
      <div className={yes ? "cover" : "cover nope"} inert={step !== "on"}>
        <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          {yes && <Icon name="check" size={22} width={2.5} />}<span><b>{step === "on" ? (yes ? `同意 ${who}` : `拒絕 ${who}`) : ""}</b><span style={{ display: "block", fontSize: 13 }}>{step === "on" ? "7 秒後送出" : ""}</span></span>
        </span>
        <button type="button" className="btn btn-text" style={{ color: "#fff", minWidth: 64 }} onClick={undo}>復原</button>
        <span className="fuse" aria-hidden="true" />
      </div>
    </div>
  );
}

export function Claims() {
  const v = useTeamView();
  const [error, setError] = useState("");
  // 處理完的那一列留在原位（寫著已同意），離開這一頁才消失
  const seen = useRef(new Map<string, { m: Membership; who: string; want: string }>());
  const held = useRef(new Set<string>());   // 按過同意或拒絕的
  for (const m of v.claims) {
    if (seen.current.has(signOf(m))) continue;
    seen.current.set(signOf(m), {
      m, who: v.data.profiles.find((p) => p.user_id === m.user_id)?.display_name?.trim() || "（還沒取名字）",
      want: m.claim_player_id ? `想認領名單上的「${v.players.find((p) => p.id === m.claim_player_id)?.name ?? "?"}」` : `想在名單新增「${m.claim_new_name}」`,
    });
  }
  const open = new Set(v.claims.map(signOf));
  const rows = [...seen.current].filter(([k]) => open.has(k) || held.current.has(k));   // 還沒按、但申請已經不在了：拿掉
  return (
    <section className="sec">
      <div className="sec-head"><h2>等你確認的認領</h2><span className="faint">{v.claims.length ? `${v.claims.length} 件` : "都處理好了"}</span></div>
      {error && <ErrorBox text={error} />}
      {rows.length > 0 && <div className="list">{rows.map(([k, r]) => <ClaimRow key={k} {...r} onError={setError}
        onHold={(on) => { if (on) held.current.add(k); else held.current.delete(k); }} />)}</div>}
    </section>
  );
}
