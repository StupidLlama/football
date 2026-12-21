# v3.0.1 上線步驟（影片分析變簡單）

v3.0.1 = 讓球隊管理員從 10 步變 3 步：

- 比賽頁：不用填檔名；三步驟（① 複製連線碼 ② 打開 Colab ③ 貼上連線碼、選影片）；重新整理後可以「產生新連線碼」（舊的立刻失效）。
- 連線碼只剩 `pv_` 開頭的權杖；Supabase 網址和 publishable key（本來就公開）寫在 `config/settings.toml` 的 `[colab]`。舊的 JSON 連線碼也還能用。
- Colab 筆記本 `analysis/potato_v3.ipynb` 只剩一格：掛 Drive → 下載程式 → 貼連線碼 → 從 Drive 影片清單選（最新的在最上面，直接 Enter = 第 1 支）→ 開始。
- Colab 回報真的檔名（只有檔名，不含資料夾）。

## 0. 順序很重要：先跑資料庫，再合併

0016 把 `report_video_job` 換成多一個 `p_file_name` 參數的新版。**合併到 main 之前先執行 0016**；舊的筆記本（v3.0）在 0016 之後仍然能用（新參數有預設值）。

## 1. 資料庫

- [ ] Supabase → SQL Editor → 貼上 `supabase/migrations/0016_video_ux.sql` → Run
- [ ] 再貼 `supabase/tests/rls_test.sql` → Run，最後要出現 `RLS OK`

## 2. 本機測試

```powershell
cd "$env:USERPROFILE\Desktop\軟工\football-team-site"
git fetch origin
git switch v3.0.1
git pull origin v3.0.1
py -m pytest
cd "$env:USERPROFILE\Desktop\軟工\football-team-site\web"
npm.cmd test
npm.cmd run typecheck
npm.cmd run dev
```

## 3. 驗收（localhost，只用「測試隊」）

- [ ] 已結束的比賽 → 「建立影片分析」（沒有檔名欄）→ 出現三步驟和連線碼（`pv_` 開頭）
- [ ] 重新整理 → 連線碼不見，出現「產生新連線碼」→ 按了出現新的
- [ ] Colab：合併前要開 v3.0.1 版的筆記本：
      https://colab.research.google.com/github/StupidLlama/football/blob/v3.0.1/analysis/potato_v3.ipynb
      然後把格子裡的 `git clone -q --depth 1` 改成 `git clone -q --depth 1 -b v3.0.1`（要先按格子右上角「顯示程式碼」）
- [ ] 按 ▶ → 貼連線碼 → 清單看得到 Drive 的影片 → Enter → 比賽頁顯示真的檔名和進度 → 完成
- [ ] 用舊的連線碼（產生新的之前那組）跑 → 「已經取消或連線碼失效」

## 4. 上線

- [ ] 第 1–3 節都過了 → 合併 `v3.0.1` 到 main → Vercel 成功 → GitHub 打標籤 `v3.0.1`
