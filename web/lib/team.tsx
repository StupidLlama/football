"use client";
// 一支球隊的資料：進到 /t/[teamId] 底下任何一頁時讀一次，各頁共用。改了資料就呼叫 reload()；
// 一按就要看到結果的（出席、名單）用 optimistic()：先改畫面、背後存，失敗才改回來。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getTeamData, type TeamData } from "./api";
import { useAuth } from "./auth";
import { RULES } from "./config";
import { recall, remember } from "./memo";
import { inOrder, withPending, type Change, type Pending } from "./optimistic";
import { needsConsent } from "./policies";
import { agreedHere, rememberPolicy } from "./policy-memo";
import type { RpcResult } from "./status";
import { buildTeamView, type TeamView } from "./teamview";

type Actions = {
  reload: () => Promise<void>;
  /** key 一樣的會照順序送（同一場比賽連按兩次）。回傳資料庫的結果；不是 ok 時畫面已經改回來了。 */
  optimistic: <R extends RpcResult>(key: string, change: Change, send: () => Promise<R>) => Promise<R | RpcResult>;
  /** 已經確定的小修改，只改畫面上的資料，不用重讀。 */
  patch: (change: Change) => void;
};
type TeamCtx = Actions & { view: TeamView | null; loading: boolean; error: string; missing: boolean };
const Ctx = createContext<TeamCtx | null>(null);

export function TeamProvider({ teamId, children }: { teamId: string; children: ReactNode }) {
  const { userId, profile } = useAuth();
  // 同意過目前的政策就先開始讀，不用等「我的球隊」清單；還沒同意的人什麼都不讀
  const mine = profile?.user_id === userId ? profile : null;
  const allowed = mine ? !needsConsent(mine.policy_version) : agreedHere(userId);
  useEffect(() => { if (mine) rememberPolicy(mine.user_id, mine.policy_version); }, [mine]);
  // 剛剛看過這一隊（例如從設定頁回來）：先顯示剛剛的資料，背後重讀
  const memo = `team ${userId} ${teamId}`;
  const [data, setData] = useState<TeamData | null>(() => (allowed ? recall<TeamData>(memo) : null));
  useEffect(() => { if (data && userId && data.team.id === teamId) remember(memo, data); }, [data, memo, userId, teamId]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const newest = useRef(0);       // 最後開始的那一次讀取；比較早的晚回來就不要用
  const reading = useRef(0);      // 正在讀的有幾次
  const latest = useRef<Promise<void>>(Promise.resolve());
  const changeId = useRef(0);
  const [send] = useState(inOrder);

  const read = useCallback(async () => {
    if (!userId) return;
    const mine = ++newest.current;
    reading.current++;
    try {
      const d = await getTeamData(teamId, userId);
      if (mine !== newest.current) return;
      if (!d) remember(memo, null);
      setData(d); setMissing(!d); setError("");
    } catch (e) {
      if (mine === newest.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      reading.current--;
      if (mine === newest.current) setLoading(false);
    }
  }, [teamId, userId, memo]);

  /** 等到最新的資料真的放上畫面才算完（中途又有人重讀，就等那一次）。 */
  const reload = useCallback(async () => {
    let p = latest.current = read();
    for (;;) { await p; if (p === latest.current) return; p = latest.current; }
  }, [read]);

  useEffect(() => {
    const before = allowed ? recall<TeamData>(memo) : null;
    setData(before); setPending([]); setMissing(false); setError(""); setLoading(!before);
    if (!allowed) return;
    void reload();
    return () => { newest.current++; };      // 換球隊、登出：還在路上的舊資料不要用
  }, [reload, allowed, memo]);

  const patch = useCallback((change: Change) => {
    setData((d) => (d?.team.id === teamId ? change(d) : d));
    if (reading.current > 0) void reload();  // 正在讀的可能是修改之前的樣子，再讀一次
  }, [reload, teamId]);

  const optimistic = useCallback(async <R extends RpcResult>(key: string, change: Change, call: () => Promise<R>): Promise<R | RpcResult> => {
    const id = ++changeId.current;
    setPending((p) => [...p, { id, change }]);
    let r: R | RpcResult;
    try { r = await send(key, call); }
    catch (e) { r = { status: "error", detail: e instanceof Error ? e.message : String(e) }; }
    if (r.status === "ok") patch(change);
    setPending((p) => p.filter((x) => x.id !== id));
    return r;
  }, [send, patch]);

  const view = useMemo(() => (data ? buildTeamView(withPending(data, pending), RULES) : null), [data, pending]);
  return <Ctx.Provider value={{ view, loading, error, missing, reload, optimistic, patch }}>{children}</Ctx.Provider>;
}

export function useTeam(): TeamCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTeam 要放在 TeamProvider 裡面");
  return v;
}

/** 頁面裡用：一定有資料（TeamShell 會先處理讀取中和讀不到的情況）。 */
export function useTeamView(): TeamView & Actions {
  const { view, reload, optimistic, patch } = useTeam();
  if (!view) throw new Error("球隊資料還沒讀到");
  return { ...view, reload, optimistic, patch };
}
