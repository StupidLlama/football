# v3.1.3 上線步驟（斷線接著跑）

v3.1.3 把追蹤拆成兩步。沒有 migration、不改隱私權政策、網站畫面不變，編號的方法（ByteTrack）也跟 v3.1.2 一樣。

- **第 1 步 找人**（YOLO，慢、要 GPU）：每一格的框存在影片旁邊的 `<影片>.boxes.csv`，每 30 秒影片存一次。Colab 斷線了，重新執行會從斷掉的地方接著跑。
- **第 2 步 編號**（ByteTrack，只要 CPU）：把框連成一個人一個編號。同一支影片再分析一次會直接用上次的框，不用 GPU。

比喻：先把整場每一秒的站位拍下來，再坐下來慢慢連出每個人的跑動路線；照片拍過就不用重拍。

## BoT-SORT 為什麼沒換

本來要把 ByteTrack 換成 BoT-SORT。先講好條件：設定不再調，在兩支**沒看過**的影片上 HOTA 都變高、每場要修都變少，才換。結果一勝一敗，不換。

| 影片（合併之後） | ByteTrack HOTA／每場要修 | BoT-SORT HOTA／每場要修 | |
|---|---|---|---|
| 118577（調設定用的） | 45.4%／4905 | 50.5%／3870 | 贏，但設定就是看著它選的 |
| 117093 | 43.8%／7568 | 40.8%／8087 | **輸** |
| 128058 | 40.0%／9299 | 41.6%／8103 | 贏 |

偵測率三支都少約 2 個百分點，而且都掉到 90% 以下。要再比：`pip install trackers==2.7.1`，然後 `python analysis/tune_tracking.py <影片> <答案>`。
這兩支影片的成績已經看過了，之後不能再當「沒看過」的考題；128057、132831 還沒看。

## 1. 本機測試

```powershell
cd "$env:USERPROFILE\Desktop\軟工\football-team-site"
git fetch origin
git switch v3.1.3
git pull origin v3.1.3
py -m pytest
```

## 2. Colab 驗收

- [ ] 筆記本：https://colab.research.google.com/github/StupidLlama/football/blob/v3.1.3/analysis/potato_v3.ipynb ，「顯示程式碼」把 `--depth 1` 改成 `--depth 1 -b v3.1.3`，選 T4 GPU
- [ ] 跑 118577 到「找球員 60%」左右按停止，再執行一次（網站產生新連線碼）→ 印出「上次跑到第 … 秒，接著跑」
- [ ] 跑完後再分析一次 → 印出「這支影片找過球員了」，不用 GPU
- [ ] 比賽頁的追蹤編號、小圖都正常

## 3. 上線

- [x] v3.1.2 已經合併到 main（2026-12-25），也合併進 `v3.1.3` 分支
- [ ] Evan 說可以合併 → 合併到 main、打標籤 `v3.1.3`、更新 `docs/PROGRESS.md`
