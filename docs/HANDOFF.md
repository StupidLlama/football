# 交接說明：v3.1.2 → v3.1.3 → v3.2

> 給下一個工作階段（新的 Claude 對話，或 VS Code 裡的 Claude Code）看的。每完成一個小版本就整份覆蓋；舊版本留在 git 歷史（`git log -p docs/HANDOFF.md`，v2 → v3 的階段交接在 `748d6d3`）。
> 寫於 2026-12-25，對應 main 上的 v3.1.2（程式到 `ce2de69`；v3.1.1 是 `0c7650b`、v3.1 是 `463a122`）。每週進度在 `docs/PROGRESS.md`，規則在 `CLAUDE.md`，這裡不重複。

## 0. 開場怎麼用

新對話第一句貼：

```
讀 StupidLlama/football 的 docs/HANDOFF.md、CLAUDE.md、docs/SPEC.md、docs/PROGRESS.md。先完成 v3.1.3（把 main 合併進分支、帶我在 Colab 試），再做 v3.2（場地 4 點校正、座標換公尺、跑動距離、熱區圖）。先列計畫（大分類＋細項）和要我決定的事（用答案表），等我確認再動手。
```

**建議模型**
- v3.2 開場：校正的數學（單應矩陣）、跑動距離要用合併後的 `.stitched.csv`、資料怎麼存（每格位置在 Drive 的 CSV，不進資料庫）、政策要不要升版本 → **Opus**。
- 照確認過的計畫寫畫面（點 4 個角的介面、熱區圖）、測試 → **Sonnet**。
- 助手不能自己換模型：開工前提醒使用者在 App 切換。

## 1. 專案目標

- 業餘球隊用的免費開源（AGPL-3.0）網站＋軟工課專題：從比賽影片自動分析。
- **課程 Demo：2027-01-08 之後不久**（使用者 2026-12-22 說的）。Demo 目標：v3.1～v3.1.2 追蹤和修正工具（已上線），v3.2 是加分；約 1/5 做完 v3.2 就不再加功能。
- 階段：v1 Streamlit（退役）→ v2 網站（完成）→ **v3 影片分析（進行中）** → v4 依位置評分。

## 2. 目前線上狀態

| 東西 | 狀態 |
|---|---|
| 正式網站 | https://football-analysis-potato.vercel.app — **v3.1.2（main，2026-12-25）**，`/updates` 最上面是 v3.1.2（`big: false`） |
| 資料庫 | Supabase，migration **0001–0021 都已執行**，`rls_test.sql` RLS OK（使用者 12-25 跑 v3.1.2 版）；**下一個編號是 0022** |
| 隱私權政策 | `POLICY_VERSION = 2026-12-24`（v3.1.2 有人像小圖，大家下次登入要重新同意） |
| GitHub 標籤 | 到 `v3.1`。**`v3.1.1`（`0c7650b`）、`v3.1.2` 可能還沒打**（先 `git ls-remote --tags origin` 看）；有同名分支，所以用指令打：`git tag v3.1.1 0c7650b` → `git push origin refs/tags/v3.1.1`，Release 標題只寫版本號 |
| 分支 | `v3.1.2` = main；**`v3.1.3` 做好還沒合併**（從 v3.1.2 較早的版本開的，要先把 main 合併進去）；`v3.1.2-split` 是沒採用的按鈕設計，可以刪；`v3.0`、`v3.0.1`、`v3.1`、`v3.1.1` 分支可以刪（要寫 `refs/heads/`） |
| 建置 | `web/package.json` 的 build 和 dev 都用 `--webpack`（Turbopack 抓 Google 字體會失敗） |
| 測試資料 | 只用「測試隊」，不要動「資訊系足」 |

## 3. v3 到目前的成果

| 版本 | 內容 | migration | 標籤 |
|---|---|---|---|
| v3.0 | 比賽影片品質檢查：影片在使用者 Drive，Colab 跑 OpenCV，用一次性權杖回報 | 0015 | `v3.0`（`017cbfc`） |
| v3.0.1 | 不用填檔名、`pv_` 短連線碼、一格筆記本＋Drive 影片清單、產生新連線碼、三步驟框 | 0016 | `v3.0.1`（`385bd2b`） |
| v3.1 | YOLO11s＋ByteTrack 追蹤、每個編號一行摘要、球衣顏色分 A/B 隊、管理員對應球員、每格結果存 Drive 的 `.tracks.csv`、`eval_tracking.py`／`tune_tracking.py` | 0017 | `v3.1`（`463a122`） |
| v3.1.1 | 追蹤成績單（HOTA、IDF1、每場要修幾次）、片段合併（位置、速度、長相）、沒把握的地方變提示、比賽頁依球員分組＋勾好幾個一次對應＋回答提示（沒有截圖） | 0018 | `v3.1.1`（`0c7650b`） |
| v3.1.2 | 每個編號 3 張小圖（只有球隊管理員、30 天刪除）、哪一隊是我們（對手收起來）、猜誰不是場上球員、把一個編號切成兩個、分隊鎖＋跑動方向、re-ID 指紋（選用）、成績單總分 | 0019、0020、0021 | `v3.1.2` |

### v3.1 的檔案
- `domain/tracking.py`（摘要、分隊、畫面位置）、`stats/tracking_eval.py`（偵測率、編號切換）、`infra/video/tracker.py`（YOLO＋ByteTrack、球衣顏色、CSV；`tracker_file` 用 `config/` 裡的追蹤器設定）、`adapters/video.py`（`tracks_payload`）
- `config/settings.toml` `[tracking]`：`imgsz 2560`、`conf 0.1`、`tracker bytetrack_potato.yaml`、`sample_fps 10`、`min_track_seconds 20`、`max_tracks 60`；`config/bytetrack_potato.yaml`、`config/botsort_potato.yaml`
- `analysis/run_job.py`（品質 0–29%、追蹤 30–99%）、`analysis/eval_tracking.py`、`analysis/tune_tracking.py`、筆記本 `!pip -q install ultralytics lap`
- `supabase/migrations/0017_tracks.sql`：`video_tracks`、`report_video_job` 多 `p_tracks`、`assign_video_track`
- 網站：`components/video-tracks.tsx`、`lib/video.ts`（`trackLine`、`screenArea`）、`lib/api.ts`（`getVideoTracks`、`assignVideoTrack`）

### v3.1.1 的檔案
- `stats/benchmark.py`（`Standard`、`benchmark`、`interpolate`、`rank`；門檻 `[benchmark]`：偵測率 ≥ 0.9、速度 ≤ 1.5 倍影片長、每場要修 ≤ 30）
- `domain/stitching.py`（`cut_pieces`、`link_cost`、`stitch` → `StitchResult(detections, mapping, hints, pieces, people)`；設定 `[stitching]`）；`domain/tracking.py` 的 `Detection.look`（上衣／褲子／腿三段 Lab 顏色，去掉草地）
- `infra/video/tracker.py` 的 `look`、CSV 多 `look` 欄（舊檔用 `analysis/add_looks.py` 補）；`adapters/video.py` 的 `hints_payload`（只送兩個編號都有列出來的；擦身而過只剩一半就當「同一人？」）
- `analysis/run_job.py`：追蹤完先合併，存 `.tracks.csv`（原始）和 `.stitched.csv`（合併後），回報 `p_tracks`＋`p_hints`；`analysis/stitch_eval.py`（同一份 CSV 合併前後打分數，不用 GPU）
- `supabase/migrations/0018_track_fixes.sql`：`video_track_hints`、`report_video_job` 多 `p_hints`、`assign_video_tracks`、`answer_video_hint`
- 網站：`components/video-tracks.tsx`（KPI、問題、勾選列、分組）、`lib/video.ts`（`groupTracks`、`hintQuestions`、`crossingPlan`、`fixesLeft`、`confidenceText`）、`lib/api.ts`（`getVideoHints`、`assignVideoTracks`、`answerVideoHint`）；測試 `tests/test_v311.py`、`web/tests/v311.test.ts`

### v3.1.2 的檔案
- 小圖：`domain/snapshots.py`（挑哪幾格）、`infra/video/thumbs.py`（切圖、base64）、0019 `video_track_thumbs`＋`purge_video_thumbs`
- 角色和切編號：`domain/roles.py`（門檻 `[roles]`）、0020 `split_video_track`；網站 `ThumbZoom` 每張小圖下面「✂ 這張起是別人」
- 哪一隊是我們：0021 `match_videos.our_side`、`set_video_side`、`move_video_tracks`；`lib/video.ts` 的 `isOpponent`、`teamSides`。A、B 隊是每次分析各自編的，重新分析要重選
- 分隊鎖、跑動方向：`domain/stitching.py` 的 `team_labels`、`team_run`、`w_turn`
- re-ID：`infra/video/reid.py`（OSNet）、`analysis/add_reid.py`（舊 CSV 補指紋）；指紋只在 Drive
- 成績單總分：`stats/benchmark.py` 的 `benchmark_score`（準確度 60、手動修正 30、速度 10）
- 測試：`tests/test_v312_fix.py`、`web/tests/v312.test.ts`

### v3 新增的資料庫
- 表：`match_videos`（一筆分析工作）、`video_tokens`（權杖 sha256，只給函式）、`video_tracks`（追蹤編號摘要，最多 100 筆／工作，沒有畫面）、`video_track_hints`（v3.1.1 提示：兩個編號、秒數、把握度、回答，最多 200 筆／工作）。都開 RLS、掛 `season_guard`；`video_tracks`、`video_track_hints` 不在 `export_my_data`（`NOT_PERSONAL`）。
- 函式：`create_video_job`、`cancel_video_job`、`renew_video_token`、`assign_video_track`、`assign_video_tracks`、`answer_video_hint`、`split_video_track`、`set_video_side`、`move_video_tracks`（authenticated，只有球隊管理員）；`report_video_job`（**anon**，靠權杖；給 anon 的只有它和 `get_shared_lineup`）。

## 4. 測試結果（2026-12-24）

- pytest 379 passed、npm test 150 pass、typecheck OK（沙盒）；v3.1 最後的 Vercel 預覽和正式部署都 success。
- Colab T4 實跑：SoccerTrack v2 片段 118577（4096×1080、25 fps、4 分鐘）→ 品質合格、60 個追蹤編號（碰到上限）、`.tracks.csv` 存進 Drive；網站列表出現、對應球員重新整理還在。
- 準確度（前 60 秒，標準答案 HF `atomscott/soccertrack-v2` 的 `mot/118577.txt`）：

| 設定 | 偵測率 | 切換／10 分 | 每人幾個編號 | 秒數 |
|---|---|---|---|---|
| 1280、每秒 5 格（原本） | 53.3% | 2296 | — | 31 |
| **2560＋放寬 ByteTrack、每秒 10 格（現在預設）** | **93.3%** | **820** | **3.6** | 54 |
| 2560＋放寬、每秒 25 格 | 93.9% | 1169 | 3.5 | 92 |
| BoT-SORT＋長相、每秒 10 格 | 93.3% | 1471 | 4.1 | 52 |

偵測率過了 SPEC（≥ 90%）；編號切換很多。使用者 12-24 把目標改成「**每場要手動修幾次**」（≤ 30）。

**v3.1.1（整支 4 分鐘，換算成一場 90 分鐘）**

| | 每場要修 | HOTA | IDF1 |
|---|---|---|---|
| 合併前 | 6301 | 40.2% | 33.3% |
| 片段合併（位置＋顏色） | 5941 | 40.6% | 37.1% |
| ＋長相 `look`（現在） | 5581 | 41.3% | 37.4% |

- 錯誤大多是**人群裡兩個人換編號**，不是乾淨的斷掉。就算接法完全正確，現在的片段最好也只到約 520（要在進出人群時切開）。只用位置＋顏色，最好的猜法 95% 對，不夠。
- 真正的 re-ID 模型（OSNet）沙盒抓不到，要在 Colab 試。所以 v3.1.1 改成「**不硬接、交給管理員**」：網站修正工具。
- Colab 實跑 118577：317 段 → 89 個編號、列出 55 個（≥ 20 秒）、2 題。網站驗收：勾選一次對應、回答提示、一般球員只能看、手機 360／390 都過。

**v3.1.2（118577）**：每場要修 5671 → 4793、HOTA 41% → 46%；加 re-ID 4681、47.2%。選了哪一隊是我們之後，要對應 50 → 27 個、問題 5 → 1 題。

**三支片段平均才準**（118577 是比較簡單的一支）：117093、128058 也打過分數，ByteTrack＋合併平均約 HOTA 43%、每場要修約 7,300 次。BoT-SORT 在新片段一勝一敗，所以**維持 ByteTrack**。118577、117093、128058 不能拿來訓練；128057、132831 還沒看過，留著最後考試。

**還沒驗收**：不合格影片（720p、很暗）被拒絕；`evan`（一般球員）看不到建立表單、看得到追蹤結果但不能改；還沒踢的比賽沒有影片區塊；糊／晃／場地線門檻只用一支影片校正。

## 5a. 先做：v3.1.3（在 `v3.1.3` 分支，做好還沒合併，沒有 migration）

- 內容：找人（YOLO）和編號（ByteTrack）分開；找人的結果每 30 秒存一次到 Drive（`.boxes.csv`），Colab 斷線可以接著跑，改設定重算編號不用 GPU。追蹤器不變。
- 要做的：把 main 合併進去（`docs/PROGRESS.md`、`CLAUDE.md`、`updates.ts` 可能衝突；分支文件裡寫 v3.2 用 0021 的地方改成 0022）→ 使用者照 `docs/V3_1_3_SETUP.md` 在 Colab 試一次 → 使用者說好才合併。

## 5. 下一版：v3.2（場地校正、跑動距離、熱區圖）

**SPEC**：版本表 v3.2，完成條件「跑動距離誤差 ≤ 10%」，規模 M。

### 計畫草稿（開場時跟使用者確認）
1. **Core**：`domain/pitch.py` 用 4 個點算單應矩陣（純 Python 解 8×8 方程），畫面座標 → 公尺（105×68，跟 v2.4 組隊同一個座標系：x 朝進攻方向，畫圖時 y 要 `W - y`）。
2. **統計**：`stats/distance.py`：每個追蹤編號、每位對應好的球員的跑動距離（用 `.stitched.csv`；一位球員 = 對應到他的所有編號加起來；濾掉跳點：超過 10 m/s 不算）；熱區（例如 12×8 格）。編號換人會讓距離算到別人身上，驗證時要分開看「編號正確的時段」。
3. **校正怎麼點**：建議在 Colab 選影片後顯示第一格，讓管理員輸入／點 4 個角（禁區角、中線端點）；或網站上傳一張截圖點（要改政策，**不建議**）。
4. **資料庫** `0022_xxx.sql`（v3.1.2 用掉了 0019～0021）：存校正 4 點、每位球員的距離和熱區（小格數字，不是每格位置）；每格位置仍然只在 Drive 的 CSV。
5. **網站**：比賽頁每位球員跑動距離、熱區圖（戰情室配色；球場畫法跟組隊頁一致）。
6. **驗證**：SoccerTrack 有 `raw/<片段>/<片段>_homography.npy` 和 `gsr/` 的球場座標，可以當距離的標準答案。

### 要先問使用者的（答案表）
1. 校正 4 點在 Colab 輸入還是網站點？（建議 Colab）
2. 有了「每位球員的跑動距離」= 個人數據：**升 `POLICY_VERSION`** 並把 `video_tracks`／距離放進「下載我的資料」？（v3.1 時說好等 v3.2）
3. 網站直接選／上傳 Drive 影片（Google Picker，使用者 12-24 提的）排在哪一版？

## 6. 使用者的習慣

- 用**繁體中文**為主，但使用者常用英文寫、這個專案的討論串也用英文回；照使用者那則訊息的語言。大一資工，白話、足球比喻。
- 大改動先列清單等確認；決定用答案表或選項卡；合併前先問；**v3.1.1 這種新版本另開分支**。
- 介面要白話、一步一步：例如「是不是同一人」要先給是／不是，再選球員（v3.1.1 使用者親自要求改的）。
- 給指令一定是可以直接貼的程式碼區塊；Colab 步驟要一格一格講（哪一格、改哪一行、按哪裡）。
- 標籤使用者自己打，Release 標題**只寫版本號**。
- 使用者會要 context：給一段可以貼到新對話的摘要。

## 7. 環境的坑

- **Colab**：換分支後一定要「執行階段 → 重新啟動工作階段」，不然跑的是記憶體裡的舊模組（「Drive already mounted」= 沒重啟）。網站的「打開 Colab」永遠開 main 的筆記本；測分支要開 `blob/<分支>` 並在 clone 加 `-b <分支>`。重啟後 `/content/gt` 這類暫存檔會不見。
- **Colab 速度**：T4、2560、每秒 10 格 ≈ 影片長度的 0.9 倍（90 分鐘一場約 80 分鐘，分頁不能關）。
- **雲端沙盒**：連不到 huggingface.co、npm registry；沒有 torch（YOLO 只能在 Colab 跑）；不能建立／編輯 GitHub Release；PostgreSQL 16 可以跑 migration＋rls_test。
- **本機**：換分支或 pull 之後如果頁面 404、字體錯誤，停掉 dev、刪 `web/.next` 再 `npm.cmd run dev`（要在 `web/` 裡跑）；第一次打開要約 1 分鐘；新程式要讀新欄位時，**先跑 migration 再 pull**；在 Windows 用 `npm.cmd`、`py`。
- **GitHub**：分支和標籤同名（`v3.0`、`v3.1`），網頁上建 Release 會打在最新 main；要用指令打標籤，刪分支寫 `refs/heads/<名字>`。

## 8. 待辦（不屬於 v3.2，但別忘了）

- [ ] 使用者：打標籤 `v3.1.1`、`v3.1.2`；刪舊分支（可選）。
- [ ] 追蹤準確度的下一步（使用者還沒決定）：用 SoccerTrack v2 訓練自己的偵測模型（不能用打分數的三支）、背號辨識、把「每場修 30 次」改成實際花的時間、100 個編號的上限（整場比賽不夠用）。
- [ ] 手機上看一次「AI 沒把握的地方」的題目（驗收時題目已經答完，只用程式碼確認會換行）。
- [ ] v3.0 的驗收（見第 4 節「還沒驗收」）。
- [ ] 每次做完工作更新 `docs/PROGRESS.md`（使用者的固定規則）。
- [ ] 之前留下的：`V2_10_SETUP.md` 第 6 節（Streamlit secrets、服務帳號金鑰）、拍一場本隊比賽（先取得隊友同意）、多語系、左右邊位置分開存。
