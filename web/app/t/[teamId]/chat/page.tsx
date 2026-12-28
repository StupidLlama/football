"use client";
// 隊伍聊天室（v2.6 F6）：置頂在最上面，貼文由舊到新、最新的在最下面，輸入框固定在畫面底部。
// 即時更新：Supabase Realtime 訂閱 + 每 30 秒輪詢備援（Realtime 斷線時補漏）。
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { PinStack } from "@/components/pin-stack";
import { useParams } from "next/navigation";
import { CHAT_POSTS, getLineups, getMessages, markChatRead, subscribeMessages, type LineupRow, type Message } from "@/lib/api";
import { splitPinned, threadsOf } from "@/lib/chat";
import { recall, remember } from "@/lib/memo";
import { chatRead } from "@/lib/optimistic";
import { useTeamView } from "@/lib/team";
import { ChatComposer } from "@/components/chat-composer";
import { ChatMessage } from "@/components/chat-message";
import { FlowList } from "@/components/motion";
import { isCalm } from "@/components/motion-kit";
import { ChatSkeleton } from "@/components/skeleton";
import { ErrorBox, useNow } from "@/components/ui";

export default function ChatPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const v = useTeamView();
  const now = useNow(30_000);
  // 剛剛看過：先顯示剛剛的，背後重讀，不用每次都從灰框開始
  const memo = `chat ${v.me.user_id} ${teamId}`;
  const [messages, setMessages] = useState<Message[] | null>(() => recall<{ messages: Message[] }>(memo)?.messages ?? null);
  const [error, setError] = useState("");
  const [lineups, setLineups] = useState<LineupRow[]>([]);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const [hasMore, setHasMore] = useState(false);
  const [older, setOlder] = useState(false);       // 正在讀更早的
  const posts = useRef(CHAT_POSTS);                // 現在要看幾則貼文
  const newest = useRef(0);                        // 同時有好幾次在讀時，只用最後開始的那一次

  const load = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const r = await getMessages(teamId, posts.current);
      if (mine === newest.current) { remember(memo, r); setMessages(r.messages); setHasMore(r.hasMore); setError(""); }
    } catch (e) {
      if (mine === newest.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [teamId, memo]);

  const loadOlder = async () => {
    posts.current += CHAT_POSTS;
    keep.current = document.documentElement.scrollHeight - window.scrollY;
    setOlder(true); await load(); setOlder(false);
  };

  // 捲動：打開時停在最新的；本來就在最下面（或剛發文）時跟著新訊息往下；往上看舊的時候不要被拉走
  const end = useRef(true);
  const keep = useRef<number | null>(null);        // 讀更早的之前離最下面多遠：讀完停在原本看的那一則
  const opened = useRef(false);
  const toEnd = (behavior: ScrollBehavior) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
  useEffect(() => {
    const on = () => { end.current = document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 120; };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useLayoutEffect(() => {
    if (!messages) return;
    if (!opened.current) {
      opened.current = true;
      toEnd("instant");
      // 換頁時 Next 會自己捲回最上面，等它做完再捲一次
      const a = requestAnimationFrame(() => { toEnd("instant"); requestAnimationFrame(() => toEnd("instant")); });
      return () => { cancelAnimationFrame(a); opened.current = false; };
    }
    if (keep.current !== null) { window.scrollTo({ top: document.documentElement.scrollHeight - keep.current, behavior: "instant" }); keep.current = null; }
    else if (end.current) toEnd(isCalm() ? "instant" : "smooth");
  }, [messages]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!v.isCoach) return;
    getLineups(teamId).then((rows) => setLineups(rows.filter((r) => r.kind === "official"))).catch(() => {});
  }, [teamId, v.isCoach]);

  // Realtime 訂閱這一隊的訊息；斷線保險：每 30 秒也重抓一次
  useEffect(() => {
    const unsub = subscribeMessages(teamId, load);
    const t = setInterval(load, 30_000);
    return () => { unsub(); clearInterval(t); };
  }, [teamId, load]);

  // 有新訊息就標記已讀（更新側邊欄未讀紅點、首頁待辦）
  const markedUntil = useRef("");
  useEffect(() => {
    if (!messages || !messages.length) return;
    const latest = messages[messages.length - 1].created_at;
    if (latest === markedUntil.current) return;
    markedUntil.current = latest;
    markChatRead(teamId).then((r) => { if (r.status === "ok") v.patch(chatRead(latest)); }).catch(() => {});
  }, [messages, teamId]); // eslint-disable-line react-hooks/exhaustive-deps

  // 剛加入的人發言，名單裡還沒有他的名字：重讀一次球隊（同一個人只試一次）
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const known = new Set(v.data.members.map((m) => m.user_id));
    const strangers = (messages ?? []).flatMap((m) => (m.author_id && !known.has(m.author_id) && !asked.current.has(m.author_id) ? [m.author_id] : []));
    if (!strangers.length) return;
    strangers.forEach((id) => asked.current.add(id));
    void v.reload();
  }, [messages]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 發出去的那一則先放上畫面，不用等重讀；重讀後換成資料庫的。 */
  const posted = (m: Message) => { if (!m.parent_id) end.current = true; setMessages((all) => (all && !all.some((x) => x.id === m.id) ? [...all, m] : all)); void load(); };

  const toggle = (id: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  if (messages === null) return error ? <ErrorBox text={error} onRetry={load} /> : <ChatSkeleton />;

  // 置頂的在聊天裡也留在原本的位置（捲到那裡，最上面的卡片會縮回去）
  const threads = threadsOf(messages), { pinned } = splitPinned(threads);
  const inOrder = [...threads].sort((a, b) => a.post.created_at.localeCompare(b.post.created_at));
  const myId = v.me.user_id;
  const speaker = (id: string) => ({
    name: v.nameOf(id), coach: v.data.members.some((m) => m.user_id === id && m.role === "coach"),
    badge: v.players.find((p) => p.accountId === id)?.badge ?? null,
  });

  return (
    <section className="page-stack chat-page">
      <h1 className="hide-sm" style={{ margin: 0, fontSize: 24 }}>聊天室</h1>
      {/* 斷線一下不要把整頁（和打到一半的字）換掉 */}
      {error && <ErrorBox text={error} onRetry={load} />}

      {pinned.length > 0 && (
        <PinStack pinned={pinned} now={now} mine={myId} speaker={speaker}>
          {(t) => (
            <ChatMessage thread={t} teamId={teamId} myUserId={myId} isCoach={v.isCoach}
              speaker={speaker} lineups={lineups} now={now} onChanged={load}
              open={open.has(`pin ${t.post.id}`)} onToggleOpen={() => toggle(`pin ${t.post.id}`)}
              reply={<ChatComposer teamId={teamId} isCoach={v.isCoach} lineups={[]} parentId={t.post.id} onPosted={posted} />} />
          )}
        </PinStack>
      )}

      {threads.length === 0 && (
        <p className="faint">還沒有人發言，第一句話留給你。</p>
      )}

      {hasMore && (
        <button type="button" className="btn btn-line" disabled={older} onClick={loadOlder} style={{ alignSelf: "center" }}>
          {older ? "讀取中…" : "看更早的訊息"}
        </button>
      )}
      <FlowList className="cm-list">
        {inOrder.map((t) => (
          <ChatMessage key={t.post.id} thread={t} teamId={teamId} myUserId={myId} isCoach={v.isCoach}
            speaker={speaker} lineups={lineups} now={now} onChanged={load}
            open={open.has(t.post.id)} onToggleOpen={() => toggle(t.post.id)}
            reply={<ChatComposer teamId={teamId} isCoach={v.isCoach} lineups={[]} parentId={t.post.id} onPosted={posted} />} />
        ))}
      </FlowList>
      <div className="chat-bar"><ChatComposer teamId={teamId} isCoach={v.isCoach} lineups={lineups} onPosted={posted} /></div>
    </section>
  );
}
