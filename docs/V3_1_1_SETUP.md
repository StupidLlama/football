# v3.1.1 上線步驟（追蹤片段合併＋網站修正工具）

v3.1.1 = 把 v3.1 切得很碎的追蹤編號接起來，接不確定的地方交給球隊管理員在網站上修：

- **Colab**：追蹤完先用 `domain/stitching.py` 接片段（位置、速度、長相 `look`：上衣／褲子／腿三段顏色，去掉草地）。兩個人擦身而過、分不出誰是誰的時候**不硬接**，改成「提示」一起回報（`report_video_job` 的 `p_hints`，最多 200 個）。原始 `.tracks.csv` 和接好的 `.stitched.csv` 都存在影片旁邊。
- **比賽頁**（球隊管理員）：
  - 追蹤編號依球員分組，沒對應的放最下面。
  - 勾好幾個編號 →「都是 某某」一次對應（`assign_video_tracks`）。
  - 「AI 沒把握的地方」：「編號 b 是不是編號 a？」（是／不是）、「擦身而過之後是誰？」（照猜的／反過來）（`answer_video_hint`）。
  - 上面顯示「還沒對應幾個編號」「還有幾題要確認」。
  - **沒有畫面截圖**（使用者決定）：用「時間＋畫面位置」自己對照影片，隱私權政策不用改。
- 準確度標準：`stats/benchmark.py`（HOTA、IDF1、每場要修幾次、速度），門檻在 `[benchmark]`。

## 1. 資料庫

- [ ] Supabase → SQL Editor → 貼上 `supabase/migrations/0018_track_fixes.sql` → Run
- [ ] 再貼 `supabase/tests/rls_test.sql` → Run，最後要出現 `RLS OK`

## 2. 本機測試

```powershell
cd "$env:USERPROFILE\Desktop\軟工\football-team-site"
git fetch origin
git switch v3.1.1
git pull origin v3.1.1
py -m pytest
cd web
npm.cmd test
npm.cmd run typecheck
npm.cmd run dev
```

## 3. Colab 驗收

- [ ] 開 v3.1.1 版的筆記本：https://colab.research.google.com/github/StupidLlama/football/blob/v3.1.1/analysis/potato_v3.ipynb
- [ ] 格子「顯示程式碼」，把 `git clone -q --depth 1` 改成 `git clone -q --depth 1 -b v3.1.1`（換分支後要「重新啟動工作階段」）
- [ ] T4 GPU → 網站建立影片分析 → 複製連線碼 → ▶ → 貼連線碼 → 選 118577.mp4
- [ ] Colab 印出「片段合併：… 段 → … 個編號；列出 … 個，… 題留給球隊管理員」；Drive 影片旁邊多 `.stitched.csv`

## 4. 網站驗收（`localhost:3000`，用球隊管理員帳號）

- [ ] 比賽頁「追蹤編號」：上面三格數字（對應好的球員、還沒對應、要確認的問題）
- [ ] 勾 2～3 個編號 → 選球員 → 確定：它們一起跑到那位球員底下；重新整理還在
- [ ] 勾已對應的編號 → 選「（清掉對應）」→ 確定：回到「還沒對應」
- [ ] 「AI 沒把握的地方」：按「是，都是 某某」/「不是」，那題消失、數字變少
- [ ] 擦身而過的題目：前面兩個編號還沒對應時，顯示「先在下面對應」；對應好之後可以按「照猜的」或「反過來」
- [ ] 一般球員帳號：看得到分組結果，看不到勾選框和問題
- [ ] 手機 360／390 寬：沒有左右捲動

## 5. 合併（使用者說好之後）

- [ ] 合併到 main、Vercel 部署成功
- [ ] 打標籤 `v3.1.1`（release 內容由 Claude 提供）
