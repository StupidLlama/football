import type { Metadata, Viewport } from "next";
import { Kaushan_Script, Noto_Sans_TC } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

// v3.3 新外觀：全站一種字體（思源黑體），只有 Logo 的「Potato」是草寫。
// 部署時由 Next.js 下載，放在我們自己的網址提供（不會在使用者瀏覽時連到 Google，CSP 不用改）。
// 中文字體會切成很多小塊（unicode-range），頁面用到哪些字才下載哪幾塊；只載 400、700 兩種字重。
const notoSans = Noto_Sans_TC({ weight: ["400", "700"], subsets: ["latin"], display: "swap", variable: "--font-noto", fallback: ["PingFang TC", "Microsoft JhengHei", "sans-serif"] });
const kaushan = Kaushan_Script({ weight: "400", subsets: ["latin"], display: "swap", variable: "--font-kaushan" });

export const metadata: Metadata = {
  title: { default: "Football Analysis Potato", template: "%s｜Football Analysis Potato" },
  description: "球隊的球員能力、陣容、比賽和裁判任務，一個地方全看得到。",
  // v2.11.2：iPhone 加到主畫面時的名字；manifest 在 app/manifest.ts，iPhone 圖示是 app/apple-icon.png
  applicationName: "Potato",
  appleWebApp: { capable: true, title: "Potato", statusBarStyle: "black" },
};

export const viewport: Viewport = { viewportFit: "cover", themeColor: "#0A0B0D", colorScheme: "dark", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-Hant" className={`${notoSans.variable} ${kaushan.variable}`} style={{ background: "#0A0B0D" }}>
      <body suppressHydrationWarning>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
