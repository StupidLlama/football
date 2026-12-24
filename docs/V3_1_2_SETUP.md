# v3.1.2 上線步驟（追蹤編號的人像小圖）

v3.1.2 = 比賽頁每個追蹤編號旁邊有小圖，球隊管理員看圖就能分出誰是誰（使用者 2026-12-24 決定放在網站上）：

- **Colab**：追蹤、合併完，每個列出來的編號挑 3 格（前、中、後段各一格：人比較大、旁邊沒人擋住、不在畫面邊邊，`domain/snapshots.py`），切出整個人、縮成 **64×106** 的 JPEG（`infra/video/thumbs.py`），跟追蹤結果一起回報（`report_video_job` 的 `p_thumbs`）。一場 55 個編號約 165 張、0.5 MB。
- **資料庫 0019**：`video_track_thumbs`（base64 文字，不用 Supabase Storage）。**只有球隊管理員看得到**；**30 天後**看不到，而且每次有人回報分析時會刪掉（有開 pg_cron 的話每天清一次）。刪掉影片分析就一起刪。不放進「下載我的資料」。
- **比賽頁**：每個編號旁邊 3 張小圖、「AI 沒把握的地方」的題目也有兩個編號的圖；點小圖放大。一般球員看不到圖。
- **隱私權政策**：加上人像小圖那段，`POLICY_VERSION = 2026-12-24`，**大家下次登入要重新同意**。

## 1. 資料庫

- [ ] Supabase → SQL Editor → 貼上 `supabase/migrations/0019_track_thumbs.sql` → Run
- [ ] 再貼 `supabase/tests/rls_test.sql` → Run，最後要出現 `RLS OK`
- [ ] （可選）Database → Extensions 打開 `pg_cron`，**再跑一次 0019 最後那段 `do $$ … $$;`**，就會每天自動清超過 30 天的小圖。沒開也可以：每次 Colab 回報都會順便清。

## 2. 本機測試

```powershell
cd "$env:USERPROFILE\Desktop\軟工\football-team-site"
git fetch origin
git switch v3.1.2
git pull origin v3.1.2
py -m pytest
cd web
npm.cmd test
npm.cmd run typecheck
npm.cmd run dev
```

## 3. Colab 驗收

- [ ] 開 v3.1.2 版的筆記本：https://colab.research.google.com/github/StupidLlama/football/blob/v3.1.2/analysis/potato_v3.ipynb
- [ ] 格子「顯示程式碼」，把 `git clone -q --depth 1` 改成 `git clone -q --depth 1 -b v3.1.2`（換分支後要「重新啟動工作階段」）
- [ ] T4 GPU → 網站建立影片分析 → 複製連線碼 → ▶ → 貼連線碼 → 選 118577.mp4
- [ ] Colab 印出「小圖：165 張」左右，最後「網站回應 ok」

## 4. 網站驗收（`localhost:3000`）

- [ ] 登入時跳出「政策更新，請重新同意」
- [ ] 球隊管理員：每個編號旁邊有 3 張小圖；點一下放大，看得到時間；「關閉」可以關
- [ ] 題目裡兩個編號的圖並排（如果這次有題目）
- [ ] 一般球員帳號：完全看不到小圖
- [ ] 手機 360／390 寬：沒有左右捲動
- [ ] 隱私權政策頁有「人像小圖」那段

## 4.1 修正：不再把兩隊的人接成同一個編號（2026-12-24 追加）

看小圖發現有些編號一下紅隊、一下米色隊。改了 `domain/stitching.py`，設定在 `config/settings.toml` 的 `[stitching]`：

- **分隊鎖**（`team_run`、`team_sure`、`team_gap`）：上衣顏色分兩隊（只看色調、不看亮暗，陰影下的紅衣還是紅隊）。同一個編號連續 8 格變成另一隊 → 切開；兩隊的段永遠不接。
- **跑動**（`vel_window`、`w_turn`、`turn_speed`）：速度、方向用最後 1 秒擬合一條直線；接起來要掉頭的比較不可能。
- **緩衝區**（`overlap_s`，Evan 的點子）：切開處前後幾秒先不拿來判斷。118577 試 0.5／1／2 秒都略差，先設 0。
- **小圖**：只從這個編號「大部分時間是哪一隊」的格子挑（`domain/snapshots.py` 的 `main_team`）。

118577（4 分鐘）實測，`analysis/stitch_eval.py`：

| | 之前 | 現在 |
|---|---|---|
| 每場要修幾次 | 5671 | 4793 |
| HOTA | 41.0% | 45.8% |
| IDF1 | 37.0% | 42.2% |
| 混了兩隊的編號（看至少 20 格的） | 25／82 | 18／98 |
| 3 張小圖混兩隊的編號 | 19／56 | 8／60 |

驗收：Colab 再跑一次 118577（一樣用 `-b v3.1.2`，重新啟動工作階段），網站上看小圖，「一個編號紅、米色混在一起」應該少很多。裁判、門將、場邊的人還是會混進來（下一步：自動標出不是球員的人）。

## 5. 合併（使用者說好之後）

- [ ] 合併到 main、Vercel 部署成功
- [ ] 打標籤 `v3.1.2`（release 內容由 Claude 提供）
