# v3.1 上線步驟（球員辨識與追蹤）

v3.1 = SPEC 版本表 v3.1「YOLO 辨識、ByteTrack 追蹤、球隊管理員確認球員編號」：

- Colab 筆記本（還是一格）會先做品質檢查（0–29%），再用 **Ultralytics YOLO（yolo11s）＋ByteTrack** 每秒看 5 格、找出人和球、給每個人追蹤編號（30–99%）。
- 每個追蹤編號整理成一行（`domain/tracking.py`）：什麼時候出現、看得到多久、平常在畫面哪裡、上半身球衣顏色、依顏色分 A / B 隊；看得到不到 20 秒的碎片不列，最多 60 個。完成時跟品質結果一起回報（`report_video_job` 的 `p_tracks`）。
- **每一格的位置不進資料庫**：存在影片旁邊的 `<影片名>.tracks.csv`（使用者自己的 Drive），v3.2 算跑動距離、熱區圖會用。
- 比賽頁「追蹤編號」：球隊管理員對照自己的影片選「編號 = 哪位球員」（`assign_video_track`）；同一人可以對應好幾個編號；隊友看得到結果。
- 準確度：`analysis/eval_tracking.py` 拿 SoccerTrack v2 的 MOT 標準答案打分數（`stats/tracking_eval.py`）：球員偵測率 ≥ 90%、每 10 分鐘編號切換 ≤ 5 次（門檻在 `config/settings.toml` 的 `[tracking]`）。

## 0. 順序

`v3.1` 分支是從 `v3.0.1` 開的：**先照 `docs/V3_0_1_SETUP.md` 把 v3.0.1 驗收、合併**，再做這份。0017 要在 0016 之後執行。

## 1. 資料庫

- [ ] Supabase → SQL Editor → 貼上 `supabase/migrations/0017_tracks.sql` → Run
- [ ] 再貼 `supabase/tests/rls_test.sql` → Run，最後要出現 `RLS OK`

## 2. 本機測試

```powershell
cd "$env:USERPROFILE\Desktop\軟工\football-team-site"
git fetch origin
git switch v3.1
git pull origin v3.1
py -m pytest
cd "$env:USERPROFILE\Desktop\軟工\football-team-site\web"
npm.cmd test
npm.cmd run typecheck
npm.cmd run dev
```

## 3. Colab 驗收（用 SoccerTrack v2 的片段，它有標準答案）

- [ ] 開 v3.1 版的筆記本：https://colab.research.google.com/github/StupidLlama/football/blob/v3.1/analysis/potato_v3.ipynb
- [ ] 格子右上角「顯示程式碼」，把 `git clone -q --depth 1` 改成 `git clone -q --depth 1 -b v3.1`（合併後就不用改）
- [ ] 確認右上角是 **T4 GPU**（執行階段 → 變更執行階段類型）
- [ ] 網站建立影片分析 → 複製連線碼 → 按 ▶ → 貼連線碼 → 選 SoccerTrack 片段
- [ ] 網站：品質檢查 → 追蹤球員 xx% → 完成；比賽頁出現「追蹤編號」清單、A/B 隊顏色合理
- [ ] Drive 裡影片旁邊多了 `.tracks.csv`
- [ ] 打分數（新增一格貼上；gt.txt 用同一個片段的 MOT 標準答案，在 SoccerTrack v2 的 `mot/` 資料夾）：
      ```
      !python /content/football/analysis/eval_tracking.py "<影片路徑>" "<影片路徑去掉 .mp4>.tracks.csv" "<gt.txt 路徑>"
      ```
      記下偵測率和編號切換次數告訴助手（沒過門檻也沒關係，先有基準，再調 `[tracking]`）
- [ ] 標準答案下載（Hugging Face 權杖用 `getpass` 輸入）：`list_repo_files('atomscott/soccertrack-v2', repo_type='dataset')` 找 `mot/<片段>.txt`，`hf_hub_download(..., local_dir='/content/gt')`
- [ ] 調整設定（可選）：`!cd /content/football && python analysis/tune_tracking.py "<影片>" "<答案>" 60`，同一段影片用幾組設定各跑 60 秒比較
      2026-12-24 第一輪（118577 全景）：1280／每秒 5 格 偵測率 53%；2560＋放寬配對（`config/bytetrack_potato.yaml`）93%，所以 `[tracking]` 改成 2560、conf 0.1、每秒 10 格。編號切換還是很多（每 10 分鐘約 820 次），v3.1.1 做「追蹤片段合併」改善。
- [ ] 球隊管理員選幾個「編號 = 哪位球員」→ 重新整理還在；`evan` 看得到結果、不能改

## 4. 要使用者決定的

- 隱私權政策「比賽影片分析」補了追蹤編號和球員對應（只有本隊看得到、沒有畫面）。**要不要升 `POLICY_VERSION`**（大家下次登入重新同意）？助手建議：等 v3.2 有個人數據（跑動距離）時一起升。
- `video_tracks` 先不放進「下載我的資料」（只有編號和時間）；v3.2 有個人數據時再放。

## 5. 上線

- [ ] 第 1–3 節都過了 → 合併 `v3.1` 到 main → Vercel 成功 → GitHub 打標籤 `v3.1`
