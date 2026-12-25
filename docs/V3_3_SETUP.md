# v3.3 雲端分析：上線步驟

目標：球隊管理員在網站上傳影片就好，分析在雲端的 GPU 跑，關掉電腦也沒關係。
**現在只有第 1 步（試跑）**：量一場比賽要多久、多少錢，還沒接到網站。

## 1. 試跑（約 15 分鐘，大部分在等）

1. 到 https://modal.com 用 GitHub 或 Google 登入，建立帳號。
2. 打開 https://modal.com/settings/usage ，自己填付款方式，確認看得到免費額度，再設兩個上限：**spend limit**（免費額度用完後，自己最多付多少）設 1 美元，**Workspace budget**（總用量，含免費額度）設 5 美元。spend limit 設太低時，執行會出現 `has exceeded its spend limit`，什麼都不會跑。
3. 在 VS Code 的終端機（PowerShell）、專案資料夾裡執行：

```
git fetch origin
git switch v3.3
py -m pip install modal
$env:PYTHONUTF8=1
py -m modal setup
```

最後一行會打開瀏覽器，按同意。金鑰存在自己電腦的 `.modal.toml`（不在專案資料夾裡），**不要貼給任何人**。

4. 執行試跑（`118577.mp4` 放在專案資料夾）：

```
py -m modal run infra/cloud/modal_app.py --video 118577.mp4
```

5. 把 `copy from here` 到 `to here` 中間貼給 Claude。

它做的事：影片傳到你自己的 Modal 空間 → T4、A10 各跑前 60 秒（L4 常常排不到，一張卡等超過 4 分鐘就跳過） → 用整場最便宜的跑完整支 → 結果存成 `118577.cloud.tracks.csv`、`118577.cloud.stitched.csv` → **刪掉雲端上的影片**。

- 只上傳影片和五個程式資料夾；`data/`、`.env`、`.streamlit/` 不會上去。
- 只用公開的測試片段試；自己球隊的影片要等隱私權政策改好（第 6 步）。
- 沒有接網站和資料庫，沒有 migration。

## 之後的步驟

2. 網站要 Google Drive 權限（`drive.file`）、在比賽頁上傳
3. 選有額度的服務開始跑，滿了換下一家
4. 每隊的額度（下一個 migration 0022）：額度跟著「方案」（現在只有免費）；新球隊要網站管理員先允許一次；用量算在球隊（各賽季共用）和 Google 帳號上；全站每月有上限
5. 分析完自動打開球場圖
6. 隱私權政策、`POLICY_VERSION`、資安檢查
