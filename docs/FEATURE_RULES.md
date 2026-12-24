# 各功能的規則

> 從 `CLAUDE.md` 搬來，內容沒改，一樣要遵守。動到哪個功能就先讀那一節；資料庫、資安、網站、影片的規則在 `AGENTS.md`。

## UI 風格（v2.11 起：C「戰情室」）

- 示範稿：使用者的 Design 畫布「Potato 視覺改版示範」的 C 那一排；參考網站 FotMob、Sofascore。
- 顏色：背景 #0B1220、區塊 #111A2B（**不加框線**）、分隔線 #1F2B42、主按鈕藍 #3B82F6、強調藍 #60A5FA、提醒橘 #F59E0B；圖表兩個系列藍 #60A5FA／橘 #F59E0B，全隊平均灰色虛線。位置三線顏色進攻紅 #F87171、中場綠 #4ADE80、防守黃 #FACC15；擅長綠、不擅長紅虛線、數據推薦藍 ★。
- 字體（都用 `next/font`，打包在自己網站上，CSP 不用改）：標題 h1–h3 霞鶩文楷 TC、內文思源黑體、數字 Barlow Semi Condensed（`.num`、KPI）、Logo 的「Potato」Kaushan Script。
- 少卡片：KPI 一律放在 `.kpis` 裡（合成一條、細線分格）；列表用分隔線，不要每列一張卡。圓角 10／16。
- Logo：`components/ui.tsx` 的 `Logo`（`text` = 加「FOOTBALL ANALYSIS Potato」字樣）；球的圖是 `web/public/logo.png`（使用者提供的透明 PNG），favicon 是簡化的 `app/icon.svg`。不畫手繪／插畫風元素。
- **加到手機主畫面（v2.11.2）**：`app/manifest.ts`（產生 `/manifest.webmanifest`）、圖示 `public/icon-192.png`／`icon-512.png`／`icon-maskable-512.png`、iPhone 圖示 `app/apple-icon.png`（都從使用者的 Logo 原檔做，深色底）。教學視窗 `components/install-guide.tsx`（步驟和判斷在 `lib/install-guide.ts`）：側邊欄和設定頁有按鈕；第一次用手機登入自動跳一次（`fap.installGuideSeen`），有「有新功能」或瀏覽器提醒要跳時先讓它們。沒有 service worker（不做離線）。
- **側邊欄自己捲動（v2.11.3）**：`.sidebar` 固定 `100dvh` 高、`overflow-y: auto`、`overscroll-behavior: contain`；手機抽屜打開時 `shell.tsx` 會鎖住 `body` 捲動。側邊欄加東西不用擔心太長。
- 樣式都在 `web/app/globals.css`；不用 Tailwind、shadcn。舊網站（Streamlit）已退役，`infra/charts/style.py` 不用跟著改。
- **動畫**：圖表用 `components/anim.tsx` 的 `useTween`，捲到才播用 Motion 的 `useInView(ref, { once: true })`（`Bar`、`Radar` 的寫法）；其他動畫用 Motion（`motion/react`）。整站包在 `app/providers.tsx` 的 `<MotionConfig reducedMotion="user">` 裡，**Motion 只動 transform（x、y、scale、rotate）**，這樣「減少動態效果」才會關掉（`cx`、`cy` 這類屬性動畫不會被關）。CSS 動畫一樣要加進 `@media (prefers-reduced-motion: reduce)`。

## 表單的資料細節

- Google 試算表「資訊系足 (回覆)」，工作表「表單回覆 1」；有兩個欄位都叫 `Weak Foot`（左右腳、弱腳分數），讀取時第二個會自動改名 `Weak Foot 2`。
- 時間格式是「2026/9/29 下午 2:33:09」，`adapters/form.py` 的 `parse_timestamps` 會處理。
- 同一人重複填表只保留最新一筆。
- 第一個 `Weak Foot` 欄位是「哪一腳是弱腳」，自由填寫（左 / Left / 左腳 / Lesft…），`adapters/form.py` 的 `parse_side` 整理成 left / right；看不出來就是空字串。
- 畫面上暱稱一律另外用灰色小字或獨立的「暱稱」欄顯示，不要寫成「名字（暱稱）」。

## 賽程表的資料細節

- 系際聯賽賽程表：分頁「上學期賽程表」，標題列有 場次 / 輪次 / 日期 / 星期 / 時間 / 主場 / 比分 / 客場 / 主審 / 邊審 / 邊審 / 備註。
- 同一天第二場的日期是空白（合併儲存格）；年份常打錯，用「星期」欄修正；星期有時寫成注音「ㄧ」。
- 我們隊名是「資訊」（`[team] name`）；主審 / 邊審欄寫「資訊」= 我們要派人。

## 組隊（v2.4）

- 排人演算法（加分扣分、位置適合度比對）寫在 `domain/`、`stats/lineup.py`（Python 版）和 `web/lib/lineup.ts`／`assignment.ts`（網站版），兩邊邏輯要一致；改規則後重新產生 `web/tests/fixtures/lineup_cases.json`（`py web/scripts/lineup_fixture.py`），讓 `web/tests/v24.test.ts` 能對照 Python 的答案驗證。加分扣分數字只能放 `config/settings.toml` 的 `[lineup]`，不要寫死。
- 球場座標系統：105×68 公尺，進攻方向朝右（x 大 = 進攻方向），SVG 的 y 軸是往下的，畫的時候要用 `W - y` 反過來。

分享連結和官方陣容的權限規則在 `AGENTS.md`「資安與個資的規則」。

## 賽季（v2.8）

- 一筆 `teams` = 一支球隊的一個賽季（**不拆 `seasons` 表**，原因在 SPEC F8）；同一支隊的各賽季共用 `lineage_id`，`prev_team_id` 記上一季，`archived_at` 有值 = 舊賽季（只能看）。
- 出席率只在網站算（`attendance-rate.ts`），本人看自己的、球隊管理員看全隊；不要在別人的球員報告對一般球員顯示。
- 新賽季**不複製**能力表、比賽、練習、聊天室、陣容；名單和帳號自動帶過去。

舊賽季唯讀和 `prev_player_id` 的規則在 `AGENTS.md`「資料庫與權限的規則」。

## 意見回饋與日曆（v2.9）

- 右下角回饋按鈕（`FeedbackFab`，放在 `app/providers.tsx`）：正在輸入時要藏起來；新增「整頁輸入」的頁面時確認它不會擋到送出鍵。
- 瀏覽器提醒（`BrowserNoticePopup`，放在 `app/providers.tsx`）：只對手機／平板、不是 iOS Safari 時跳，每一種情況只跳一次（localStorage `fap.browserNoticeSeen`）；電腦不跳。
- 加到日曆只在瀏覽器產生 `.ics`（`lib/ics.ts`）：時間寫 UTC、每行 CRLF、超過 75 位元組折行；**不放 VALARM**，提醒通知等接 LINE 機器人再做。

回饋資料表、個資和 Discord 的規則在 `AGENTS.md`「資安與個資的規則」。
