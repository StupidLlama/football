// 跟 app/t/[teamId]/layout.tsx 一樣：第一次打開時產生空的外殼，之後不用等伺服器。
import type { ReactNode } from "react";

export const generateStaticParams = () => [];

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
