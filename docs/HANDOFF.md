# 交接說明：v3.3 → v3.4

> 給下一個工作階段（新的 Claude 對話，或 VS Code 裡的 Claude Code）看的。每完成一個小版本就整份覆蓋；舊版本留在 git 歷史（`git log -p docs/HANDOFF.md`；v2 → v3 的階段交接在 `748d6d3`）。
> 寫於 2026-12-28，對應 main 上的 v3.3（`95e8a28`）。每週進度在 `docs/PROGRESS.md`，規則在 `CLAUDE.md`，這裡不重複。

## 0. 開場怎麼用

新對話第一句貼：

```
讀 StupidLlama/football 的 docs/HANDOFF.md、CLAUDE.md、docs/SPEC.md、docs/PROGRESS.md。先告訴我 v3.3 上線後還有哪些要我自己做，再跟我討論 v3.4 做什麼。先列計畫，我同意才動手；合併到 main 之前要先問我。
```

**建議模型**：v3.4 的偵測規則、準確度、資料庫設計 → **Opus**；照確認過的計畫寫畫面、補測試、改文件 → **Sonnet**。助手不能自己換模型，開工前提醒使用者在 App 切換。

## 1. 專案目標

- 業餘球隊用的免費開源（AGPL-3.0）網站＋軟工課專題：從比賽影片自動分析。
- **課程 Demo：2027-01-08 之後不久**。主角：在網站上傳影片 → 雲端分析 → 影片＋即時球場圖（球、傳球線、位置、熱區圖）。
- 階段：v1 Streamlit（退役）→ v2 網站（完成）→ **v3 影片分析（進行中）** → v4 依位置評分。

## 2. 目前線上狀態

| 東西 | 狀態 |
|---|---|
| 正式網站 | https://football-analysis-potato.vercel.app — **v3.3（2026-12-28）**，`/updates` 最上面是 v3.3（`big: true`） |
| 資料庫 | Supabase，migration **0001–0023 都已執行**；**下一個編號是 0024** |
| 隱私權政策 | `POLICY_VERSION = 2026-12-28`，大家下次登入要重新同意 |
| 雲端 | Modal 的 `football-potato`（從 `c249e81` 部署，之後分析程式沒改）；找球的權重在私人空間 `football-potato-models`；每月免費 30 美元 |
| GitHub 標籤 | 使用者要打 `v3.1.1`（`0c7650b`）、`v3.1.2`（`4a4afcd`）、`v3.2`（`5f9b3cf`）、`v3.2.1`（`82befcb`）、`v3.2.2`（`0b455a9`）、`v3.3`（`95e8a28`）；有同名分支，用指令打：`git tag <名字> <commit>` → `git push origin refs/tags/<名字>` |
| 分支命名 | 只用數字（Evan 12-28），說明寫在描述裡 |
| 測試資料 | 只用「測試隊」，不要動「資訊系足」 |

**上線後 Evan 要自己做的（做完打勾）**
- [ ] Google Cloud 的同意畫面改成「正式版」（In production），不然只有測試名單的人能上傳。
- [ ] Vercel → Environment Variables（Production）：`NEXT_PUBLIC_GOOGLE_CLIENT_ID`、`MODAL_START_URL`、`MODAL_KEY`、`MODAL_SECRET`，然後重新部署。放好以前，網站看不到上傳。
- [ ] `docs/V3_3_2_SETUP.md` 第 3～6 節：先開機器人檢查，再設定寄信、貼信的內容，最後驗收。

## 3. v3.3 做了什麼

| 功能 | 在哪裡 |
|---|---|
| 影片分析頁：選比賽、上傳到自己的 Drive、雲端分析、進度 | `web/app/t/[teamId]/analyse`、`components/drive-upload.tsx`、`match-video.tsx`、`lib/drive*.ts`、`lib/analyse.ts` |
| 雲端程式（Modal） | `infra/cloud/`、`web/app/api/analyse/route.ts` |
| 額度：一隊一次一支、一天 2 支、一個月 6 小時；全站一個月 34 小時；網站管理員沒有每隊限制 | 0022、0023 `start_cloud_job`、`cloud_settings` |
| 從 Drive 直接播影片、打開結果 | `lib/drive-video.ts`、`public/drive-video-sw.js` |
| 球、高度（推算）、傳球線、守門員、位置（ST、CM…）、手動標裁判、被擋住的人、球衣顏色 | `lib/ball.ts`、`keeper.ts`、`match-roles.ts`、`covered.ts`、`team-color.ts` |
| 熱區圖、放大鏡、AI 沒把握時提醒 | `lib/heatmap.ts`、`unsure.ts`、`components/heat-map.tsx`、`magnifier.tsx` |
| 自己訓練的找球模型、隔一格找人（省時間） | `infra/video/ball_net.py`、`[tracking] people_every`、`[follow] min_conf` |
| 新外觀、組隊拖拉、左右位置分開、換頁變快 | `web/app/globals.css`、`components/`、`lib/more-formations.ts`、`lib/positions.ts` |
| 先改畫面再存、聊天室分批讀 | `lib/optimistic.ts`、`lib/team.tsx`、`lib/pages.ts` |
| 忘記密碼、重寄確認信、機器人檢查 | `web/app/forgot-password`、`reset-password`、`confirm-email`、`components/robot-check.tsx` |

## 4. 測試結果

- 合併前：npm test 276 通過、typecheck 和正式建置通過；pytest 507 通過、7 跳過；本機資料庫全部 migration＋rls_test RLS OK。
- 第一支真的雲端分析：118577（4 分鐘）3 分 6 秒，看得到球的時間 64%。
- 編號方法（v3.2 → v3.3 的 HOTA）：117093 52.2% → 54.6%、128058 49.7% → 53.3%；差 2～3 個百分點可能只是運氣。
- 找球（118577，答案是自動標的）：找到 44.5% → 90.2%，每張認錯 2.03 → 0.22（第 1 輪訓練 → 第 2 輪）。

**還沒驗收**
- 真的 iPhone、iPad（從 Drive 播影片、新外觀）；整場長的影片；自己拍的影片（鏡頭要固定不動）。
- 真的 Gmail 寄信、機器人檢查（只用本機的登入伺服器測過）。
- 整場費用：估一場 90 分鐘約 0.88 美元，沒有真的跑過整場。

## 5. 下一版：v3.4（還沒決定，先跟使用者討論）

建議：**事件偵測**，把現在畫在球場圖上的碰球變成數字：傳球（接球的人控住才算成功）、射門、搶回球。

要先問使用者的：
1. v3.4 做這個，還是先做跑動距離（個人數據，要改政策、放進「下載我的資料」）？
2. 事件數字要不要存進資料庫給球員看？（現在球和位置只在球隊管理員的瀏覽器；要存就要 0024＋改政策。）
3. 用哪幾段影片當準確度的考題（傳球次數誤差 ≤ 15%）？117093、128058、118577 都看過了，不能當考題。

**小的改進（沒做）**：雲端映像檔少了 `gdown`，re-ID 沒有開（只影響問題，不影響編號；補了要重新部署，先問）；其他球隊管理員看不到手動標的裁判和位置（要 migration）；自己上傳照片、進球者。

## 6. 使用者的習慣

- 文件和程式註解用**繁體中文**；使用者常用英文寫，照那則訊息的語言回。大一資工，白話、足球比喻。
- 大改動先列清單等確認；決定用選項卡；**合併到 main 一定要使用者說好**。
- **開始雲端分析前一定先問**，不要為了測試用 Modal 額度（用「測試連線」）；SQL 和金鑰都由使用者自己處理。
- 介面要白話、一步一步，重要的按鈕要明顯；動畫至少要跟示範稿一樣好、換頁要馬上有反應。
- 標籤使用者自己打；每次上線都要給完整的 Release 內容和打標籤的指令。

## 7. 環境的坑

- **本機**：換分支或 pull 之後頁面怪怪的，停掉 dev、刪 `web/.next` 再 `npm.cmd run dev`（在 `web/` 裡跑）。改了 `.env.local` 也要重開。Google 登入只有 3000 埠能用。
- **typecheck 和 build 不要同時跑**；`next dev` 會產生 `web/AGENTS.md`、`web/CLAUDE.md`，不要 commit。
- **彈出視窗**：安全標頭會切斷 Google 視窗和原本頁面的連結，所以用 `/drive-callback`＋`BroadcastChannel`。
- **service worker** 的範圍一定要是 `/`，不然從首頁點進來的分頁播不了 Drive 影片。
- **先跑 SQL 再上線**：網站會讀新欄位，順序反過來整個球隊頁面打不開。
- **雲端沙盒**：連不到正式網站和 huggingface.co；不能建立 GitHub Release；PostgreSQL 16 可以跑 migration＋rls_test。
- **Vercel**：要看 `deployments?environment=Production`。`NEXT_PUBLIC_*` 改了要重新部署才有效。

## 8. 待辦（別忘了）

- [ ] 使用者：第 2 節的三件事和標籤；決定 `v3.1.3`（Colab 斷線接著跑，沒合併）還要不要。
- [ ] 100 個編號的上限整場比賽可能不夠用。
- [ ] 每次做完工作更新 `docs/PROGRESS.md`（使用者的固定規則）。
- [ ] 之前留下的：拍一場本隊比賽（先取得隊友同意）、多語系。
