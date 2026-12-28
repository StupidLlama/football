# v3.3 雲端分析：上線步驟

目標：球隊管理員在網站上傳影片就好，分析在雲端的 GPU 跑，關掉電腦也沒關係。
現在做到第 3 步（上傳完自動請雲端分析），還沒用真的 Google＋Modal 整條跑過。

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

> 更正（12-26）：上面的錢只算顯示卡。加上處理器和記憶體，A10 整場估約 0.88 美元。之後找人改成一半的格數，應該會再少，但還沒在雲端量過。

整支片段在 A10 上：載入 5 秒、找人 80 秒、編號 14 秒，約 0.03 美元，列出 40 個編號。每月 30 美元免費額度約 34 場（用 0.88 美元算）。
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

## 3. 上傳完自動在雲端分析（先在本機試）

按一次「上傳並開始分析」：影片到自己的 Drive → 網站伺服器檢查是不是球隊管理員 → Modal 的機器從 Drive 下載影片、分析、回報網站 → `.stitched.csv` 放回 Drive 同一個資料夾。上傳完就可以關掉網頁和電腦。

- 影片只在那台機器的暫存空間，跑完、出錯都刪掉，機器關掉也會消失。
- 顯示卡先試 A10，排不到換 T4。全站同時最多 2 支。
- 按「取消分析」：還沒輪到就不會下載；正在跑的，下一次回報進度時停下來。跑超過預期 1.5 倍也會停。
- Google 的允許約 1 小時有效。上傳太久、剩不到 15 分鐘時，會請使用者再按一次「開始分析」。跑完時已經過期的話，結果檔先留在 Modal（`football-potato-results`，7 天後刪），第 5 步再接回來；比賽頁的編號和小圖不受影響。
- **第 4 步（額度）和第 6 步（政策）做完之前，下面三個值只放自己的電腦，不要放到 Vercel。**

### 設定（約 5 分鐘）

1. 在專案資料夾的終端機：

```powershell
git switch v3.3
git pull origin v3.3
$env:PYTHONUTF8=1
py -m modal deploy infra/cloud/service.py
```

第一次要幾分鐘。最後會印出一個網址，結尾是 `start.modal.run`，複製起來。沒有人用的時候沒有機器開著，不用錢（每天有一次幾秒鐘的清理）。

2. 打開 https://modal.com/settings/proxy-auth-tokens → 建立一組，名稱 `potato-website`。會給兩段：`wk-` 開頭和 `ws-` 開頭。**像密碼一樣，不要貼給任何人（包括 Claude）。** 這組還要能用在 `main` 這個環境（分析程式在那裡）；沒有的話 Modal 會回 401「invalid credentials」，看起來像鑰匙打錯。補開的方法：`py -m modal workspace proxy-tokens allow wk-開頭那段 main`。
3. 在 `web/.env.local` 加三行：

```
MODAL_START_URL=剛剛複製的網址
MODAL_KEY=wk- 開頭那段
MODAL_SECRET=ws- 開頭那段
```

4. 在跑網站的終端機按 Ctrl+C，再 `npm.cmd run dev`。

### 先按「測試連線」（不分析、不開顯示卡，幾乎不用額度）

比賽頁的「影片分析」最下面，只有網站管理員看得到。它用一個幾十個字的小檔走完整條路，五項都打 ✓ 才需要真的分析；測完小檔會刪掉，也不會動到這場比賽現在的結果：

1. 網站 → 雲端（鑰匙對不對） 2. 電腦 → 自己的 Drive 3. 雲端讀得到 Drive 4. 雲端的結果回得來 5. 雲端 → 網站的資料庫

平常改了網站或雲端的程式，用這個測就好；只有分析程式本身改了才需要真的跑一次。

### 驗收（118577 約 0.04 美元）

- [ ] 測試隊的比賽頁按鈕變成「上傳並開始分析」；選 `118577.mp4` → 允許 → 上傳完顯示「雲端分析已經排隊」
- [ ] 關掉分頁，5 分鐘後再打開：進度有前進或已經完成
- [ ] 完成後有追蹤編號和小圖；Drive 的「Football Analysis Potato」資料夾多了 `118577.stitched.csv`
- [ ] 再按一次（不會重新上傳），馬上「取消分析」→ Modal 的紀錄顯示 `cancelled`
- [ ] 一般球員看不到上傳按鈕
- [ ] 用新的 `118577.stitched.csv` 打開球場圖：看得到白色的球、傳球箭頭、GK、R、AR；0:00 球在空中（比較大、外面一圈）

出錯時到 https://modal.com/apps 點 `football-potato` 看紀錄（只有錯誤種類）。

**自己訓練的找球模型（可以不做）**：權重不在 repo 裡，放在 Modal 私人的空間；沒放就用原本的找法。

```
py -m modal volume create football-potato-models
py -m modal volume put football-potato-models <ball_net.pt 的位置> /ball_net.pt
py -m modal deploy infra/cloud/service.py
```

在 Git Bash 裡要先加 `MSYS_NO_PATHCONV=1`，不然 `/ball_net.pt` 會被改成 `C:/Program Files/Git/ball_net.pt`（用 `modal volume ls` 檢查）。

不想用了：`py -m modal volume rm football-potato-models /ball_net.pt`，下一次分析就會用原本的找法。

## 4. 每隊的雲端額度（0022）

**先跑 SQL，再拉新的程式。** 新網站會讀 `match_videos.runner`，沒跑 0022 整個球隊頁面都會打不開；反過來先跑 SQL 沒關係，現在的正式網站不受影響。

1. Supabase → SQL Editor → 貼上 [`supabase/migrations/0022_cloud_limits.sql`](../supabase/migrations/0022_cloud_limits.sql) 全部 → Run。
2. 再貼上 [`supabase/tests/rls_test.sql`](../supabase/tests/rls_test.sql) 全部 → Run，要看到 `RLS OK`（最後會全部還原，不會改到資料）。
3. 筆電：`git pull origin v3.3`，重新 `npm.cmd run dev`。

規則（Evan 12-25 同意的）：只有球隊管理員、一隊一次一支、一天 2 支、一個月 6 小時的影片；整個網站一個月 34 小時（大約 20 美元，免費的是 30 美元）。每個月 1 號（台灣時間）重新算。Colab 不受限制。

- 沒開始就取消、分析失敗、影片不合格：不算在一天 2 支裡（但一天最多按 6 次開始）。跑到一半取消：要算。
- 比賽刪掉、開新賽季，額度不會變回來。
- 網站管理員沒有每隊的限制：0022 之後再跑 [`supabase/migrations/0023_admin_no_limits.sql`](../supabase/migrations/0023_admin_no_limits.sql)（全部貼上 → Run，再跑一次 `rls_test.sql`）。整個網站每月的上限還是要看。
- 影片比剩下的額度長：網站會先說、不讓上傳；瀏覽器讀不出長度的話，雲端知道長度時就停下來。

要改數字或緊急關掉（在 SQL Editor，馬上有效）：
```sql
update public.cloud_settings set team_per_day = 3 where id;    -- 一天 3 支
update public.cloud_settings set enabled = false where id;     -- 全部關掉
```

驗收：影片分析頁看得到「今天還能用 2 次，這個月還剩 6 小時的影片」；一般球員看不到。

## 5. 分析完直接打開影片和球場圖

不用再從 Drive 下載檔案。影片一小段一小段從你的 Drive 讀（每段 8 MB），不經過我們的網站伺服器。

**要先更新雲端的程式**（多了「把留在雲端的結果放回 Drive」）：在專案資料夾 `py -m modal deploy infra/cloud/service.py`。

驗收（用跑過一次雲端分析的比賽）：
1. 影片分析頁選那場 → 按「打開影片和球場圖」→ 影片和球員都出來，沒有叫你選檔案。
2. 拖時間軸到後面、按 ±5 秒，影片跟得上。
3. 一小時後影片會停住，按「接著看」要回到剛剛的地方。
4. iPad：要等網站上線（或有測試網址）才能試，本機的 localhost 只有筆電打得開。

自己選檔案還在，收在「自己選電腦裡的檔案」；Colab 跑的結果要用這個（網站看不到自己沒放進去的檔案）。

## 之後的步驟

6. 隱私權政策、`POLICY_VERSION`、資安檢查

## 被擋住的人、熱區圖（2026-12-26）

- 熱區圖：比賽頁的球場圖上面按「熱區圖」。用現在的 .stitched.csv 就看得到，不用重新分析。
- 被前面的人擋住的人畫成虛線圈，也不用重新分析；「比較不會換人」要重新分析才有。
- **合併到 main 前**：在 Colab（或有 NVIDIA 顯示卡的電腦）用 117093、128058 跑 `analysis/follow_eval.py`，v3.3 那一行的 HOTA 要比 v3.2 高、「每場要修」不能多一成以上；2026-12-27 已經跑過：加上 `[follow] min_conf = 0.2` 後兩場都贏（數字在 `docs/PROGRESS.md`）。
