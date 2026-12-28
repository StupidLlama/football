// 球隊頁做成靜態頁：第一次有人打開某一隊時產生一份空的外殼（沒有任何球隊資料），之後都從離使用者最近的主機拿，
// 選單也能先把每一頁準備好，點下去馬上換，不用等伺服器。球隊的資料一樣是瀏覽器登入後才讀。
import type { ReactNode } from "react";
import { TeamLayout } from "@/components/team-layout";

export const generateStaticParams = () => [];

export default function Layout({ children }: { children: ReactNode }) {
  return <TeamLayout>{children}</TeamLayout>;
}
