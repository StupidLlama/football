"use client";
// 待辦：一列一件，整列都可以點（首頁、我的頁共用）。要馬上處理的前面有萊姆綠的點。
import Link from "next/link";
import type { Todo } from "@/lib/todos";
import { Icon } from "./icons";
import { FlowList } from "./motion";

export function TodoList({ todos }: { todos: Todo[] }) {
  return (
    <FlowList className="list">
      {!todos.length && <p key="none" className="muted" style={{ margin: 0 }}>都做完了，沒有要處理的事。</p>}
      {todos.map((t) => {
        const body = (
          <>
            <span className="dot" style={t.tone === "info" ? { background: "var(--line-2)" } : undefined} />
            <span className="grow"><b>{t.title}</b><span className="faint" style={{ fontSize: 14 }}>{t.detail}</span></span>
            {t.href && <Icon name="next" size={18} />}
          </>
        );
        return t.href ? <Link key={t.key} prefetch className="rowb" href={t.href}>{body}</Link> : <div key={t.key} className="row">{body}</div>;
      })}
    </FlowList>
  );
}
