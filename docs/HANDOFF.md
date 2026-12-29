# 交接說明：v3.4 → v3.5

> 給下一個工作階段看的。每完成一個小版本就整份覆蓋；舊版本留在 git 歷史（`git log -p docs/HANDOFF.md`；v2 → v3 的階段交接在 `748d6d3`）。
> 寫於 2026-12-29，對應 main 上的 v3.4。每週進度和所有數字在 `docs/PROGRESS.md`，規則在 `CLAUDE.md`，這裡不重複。

## 0. 開場怎麼用

新對話第一句貼：

```
讀 StupidLlama/football 的 docs/HANDOFF.md、CLAUDE.md、docs/PROGRESS.md 最上面一週。v3.4 已上線。先做 HANDOFF 第 5 節的「先收尾」，再給我 v3.5 的計畫，等我確認才動手；合併到 main、重新部署 Modal、開始雲端分析之前都要先問我。
```

**建議模型**：預設 **Sonnet**；規劃 v3.5、追蹤的難題、資料庫、資安 → **Opus**。助手不能自己換模型，開工前提醒使用者在 App 切換。

## 1. 專案目標

- 業餘球隊用的免費開源（AGPL-3.0）網站＋軟工課專題：從比賽影片自動分析。
- **課程 Demo：2027-01-08 之後不久**。主角：在網站上傳影片 → 雲端分析 → 影片＋即時球場圖（球、傳球線、位置、熱區圖）。
- 階段：v1 Streamlit（退役）→ v2 網站（完成）→ **v3 影片分析（進行中）** → v4 依位置評分。

## 2. 目前線上狀態

| 東西 | 狀態 |
|---|---|
| 正式網站 | https://football-analysis-potato.vercel.app — **v3.4（2026-12-29）** |
| 資料庫 | Supabase，migration **0001–0023 都已執行**，v3.4 沒有新的；**下一個編號是 0024** |
| 隱私權政策 | `POLICY_VERSION = 2026-12-28` 沒改；v3.4 補了「會讀球衣號碼，只用來建議名字」，沒有要大家重新同意 |
| 雲端 | Modal 的 `football-potato`，v3.4 上線時重新部署；找球的權重是第 2 輪，在私人空間 `football-potato-models`；每月免費 30 美元 |
| GitHub 標籤 | 還沒確認：`v3.1.1`（`0c7650b`）、`v3.1.2`（`4a4afcd`）、`v3.2`（`5f9b3cf`）、`v3.2.1`（`82befcb`）、`v3.2.2`（`0b455a9`）、`v3.4`（`4e14413`）（`v3.3` 已經打好）；有同名分支，用指令打：`git tag <名字> <commit>` → `git push origin refs/tags/<名字>` |

## 3. v3.4 做了什麼

| 做了什麼 | 檔案（在 `web/` 的除外都寫全路徑） |
|---|---|
| 影片和球場圖對時間 | `lib/film-time.ts` |
| 球衣顏色、分隊、一隊最多 11 人 | `lib/shirt.ts`、`lib/squads.ts`、`lib/keeper.ts`、`domain/stitching.py` |
| 自動找場地線 | `lib/find-pitch.ts` |
| 新版面：影片跟著比賽移、球場圖 3D、兩格特寫、放大鏡、側邊欄收起來 | `components/match-map.tsx`、`film-tools.tsx`、`live-pitch.tsx`、`shell.tsx`、`lib/follow-cam.ts` |
| 球：高球、換方向、停在原地、控球、搶球、比賽暫停 | `lib/ball.ts`、`lib/scrum.ts`、`lib/stoppage.ts` |
| 球不見時從兩頭找回來 | `domain/ball.py`（`chase`、`lane`） |
| 問球隊管理員時跳到影片上 | `components/video-tracks.tsx`、`match-map.tsx` 的 `showAt` |
| 讀球衣號碼：畫面先寫背號、建議名字 | `infra/video/numbers.py`、`numbers.pt`、`lib/shirt-number.ts`、`analysis/read_numbers.py`（補舊的結果） |
| 很暗的影片自動調亮、疊在一起不學長相 | `infra/video/quality.py`、`infra/video/follow.py` |

## 4. 測試結果

- 上線前：npm test 305 通過、型別檢查和正式建置通過；pytest 517 通過、7 跳過；本機資料庫全部 migration＋rls_test RLS OK。
- 看得到球：118577 52.9%、132831 59.4%（目標 70%，沒到）。一隊超過 11 人的時間 11～25%（目標 5%，沒到）。
- 背號：118577 只有近的人讀得到；用假名單考，建議的 6 個都對，只量過這一場。

**還沒驗收**：真的 iPhone、iPad、Safari；整場長的影片和費用；真的晚上比賽；自己拍的影片。v3.4 部署到雲端之後還沒跑過一次真的分析。

**知道但沒修的**：118577 的 2:00 球落地時晃約 3 公尺；整場還有球跳來跳去的地方（大多是認錯球）；背號 1 和 7、18 和 28 會看錯；自動找場地線在 118576 差到約 4 公尺。

## 5. 接下來

### 先收尾

1. **找球模型第 3 輪：訓練完了，不換，雲端繼續用第 2 輪**（12-30 凌晨）。同球場差不多（看得到 86.3% → 86.7%），換球場認錯多 4 倍（每張 0.22 → 0.88）；數字在 `docs/PROGRESS.md`。權重留在筆電 `potato-gpu\round3`。還沒試：把第 3 輪的「多有把握才算」調高，認錯壓到跟第 2 輪一樣時，看它有沒有找到比較多；不用再訓練，但要用一下筆電顯卡（先問 Evan）。
2. **第一次用 v3.4 跑雲端分析**：Evan 自己按，看背號、分隊有沒有出來。
3. **等 Evan 回答的**：調暗曝光的測試（要用顯示卡）；加「建議 4K」的說明；「踢球動作」的小測試。

### v3.5 草稿（還沒同意）

- 事件：傳球（接的人控住才算）、射門、搶回球權；目標：傳球次數誤差 ≤ 15%（SPEC）。先看球夠不夠準再開始。
- Evan 提過、還沒做：換下場的人能不能再上場由使用者選；先在最被逼搶的 3 個人腳邊找球；遠的球員用原始大小看；用骨架看踢球動作；雲端跳過比賽暫停的時間。
- 要 migration 或改政策的：手動標的位置和裁判給其他管理員看、自己上傳照片、進球者、跑動距離。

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
- **筆電讀影片又用 torch**：Windows 上兩邊的執行緒會打架、整個當掉，用一條執行緒（看 `analysis/read_numbers.py`）。

## 8. 待辦（別忘了）

- [ ] 使用者：第 2 節的標籤；決定 `v3.1.3`（Colab 斷線接著跑，沒合併）還要不要。
- [ ] 100 個編號的上限整場比賽可能不夠用。
- [ ] 雲端映像檔少了 `gdown`，re-ID 沒有開（只影響問題，不影響編號）。
- [ ] 每次做完工作更新 `docs/PROGRESS.md`（使用者的固定規則）。
- [ ] 之前留下的：拍一場本隊比賽（先取得隊友同意）、多語系。
