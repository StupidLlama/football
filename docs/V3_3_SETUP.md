# v3.3 雲端分析：上線步驟

目標：球隊管理員在網站上傳影片就好，分析在雲端的 GPU 跑，關掉電腦也沒關係。
現在做到第 2 步（上傳到自己的 Drive）；雲端分析還沒接到網站。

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

### 結果（2026-12-26，118577，4 分鐘、4096×1080）

| 顯示卡 | 跑 1 秒影片要 | 整場 90 分鐘 | 整場約 |
|---|---|---|---|
| **A10（用這張）** | 0.33 秒 | 30 分鐘 | 0.62 美元 |
| T4 | 0.64 秒 | 57 分鐘 | 0.76 美元 |
| L4 | 排隊超過 15 分鐘沒排到 | — | — |

整支片段在 A10 上：載入 5 秒、找人 80 秒、編號 14 秒，約 0.03 美元，列出 40 個編號。每月 30 美元免費額度約 40～45 場。
整場的數字是用 60 秒片段放大估的，還沒用整場影片跑過；不含上傳和排隊的時間。正式版一定要能換卡（排不到就換下一種）。

## 2. 在比賽頁上傳到自己的 Google Drive（先在本機試）

影片從瀏覽器直接到 Google，不經過我們的網站。沒有設定用戶端編號時，網站完全不顯示這個功能。
**第 6 步（隱私權政策）做完之前，不要把用戶端編號放到 Vercel。**

1. 打開 https://console.cloud.google.com ，選之前做 Google 登入的那個專案。
2. 「API 和服務」→「程式庫」→ 搜尋 **Google Drive API** → 啟用。
3. 「Google 驗證平台」→「資料存取權」→ 新增範圍 `https://www.googleapis.com/auth/drive.file`（只看得到這個網站放進去的檔案）→ 儲存。
4. 「用戶端」→ 建立用戶端 → 網頁應用程式，名稱 `Potato Drive`，「已授權的重新導向 URI」加兩個：
   - `http://localhost:3000/drive-callback`
   - `https://football-analysis-potato.vercel.app/drive-callback`
5. 複製「用戶端編號」（結尾是 `.apps.googleusercontent.com`，公開的值）。**用戶端密鑰用不到，不要貼到任何地方。**
6. 在 `web/.env.local` 加一行：`NEXT_PUBLIC_GOOGLE_CLIENT_ID=剛剛複製的編號`，在終端機按 Ctrl+C 停掉網站，再重新 `npm.cmd run dev`（一定要重開：安全標頭只在啟動時讀一次，不重開會連不到 Google）。
7. 用測試隊打開一場已經踢完的比賽 → 選 `118577.mp4` →「上傳到我的 Google Drive」→ 允許。

驗收：Drive 出現「Football Analysis Potato」資料夾和影片；上傳到一半關掉 Wi-Fi 再打開會接著傳；按「暫停」→「接著上傳」；Google 視窗按取消會說沒有允許；同一支再傳一次會馬上完成；上傳完網站還是登入狀態。

注意：免費的 Google 帳號共 15 GB，一整場約 6 GB。空間不夠會先說，不會傳到一半才失敗。

## 之後的步驟

3. 選有額度的服務開始跑，滿了換下一家
4. 每隊的額度（下一個 migration 0022）：額度跟著「方案」（現在只有免費）；新球隊要網站管理員先允許一次；用量算在球隊（各賽季共用）和 Google 帳號上；全站每月有上限
5. 分析完自動打開球場圖
6. 隱私權政策、`POLICY_VERSION`、資安檢查
