"use client";
// 球隊頁的外層（app/t/[teamId]/layout.tsx 用）：要登入、讀這一隊的資料一次、側邊欄。
// TeamProvider 在外面：登入一確認就先讀球隊資料（有沒有同意政策它自己會檢查），不用排隊等。
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { RequireLogin } from "@/components/guard";
import { TeamShell } from "@/components/shell";
import { TeamSkeleton } from "@/components/skeleton";
import { TeamProvider } from "@/lib/team";

export function TeamLayout({ children }: { children: ReactNode }) {
  const { teamId } = useParams<{ teamId: string }>();
  return (
    <TeamProvider teamId={teamId}>
      <RequireLogin loading={<TeamSkeleton />}>
        <TeamShell teamId={teamId}>{children}</TeamShell>
      </RequireLogin>
    </TeamProvider>
  );
}
