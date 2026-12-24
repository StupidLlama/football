# AGENTS.md

給在這個 repo 工作的 AI 助手看的規則（Claude Code 透過 `CLAUDE.md` 讀到這份）。這裡只放每次都要知道的事，細節在 `docs/`，要用到才讀：

| 要做什麼 | 先讀 |
|---|---|
| 接著上次做 | `docs/HANDOFF.md` |
| 新功能、版本規劃 | `docs/SPEC.md` |
| 影片分析 | `docs/PROJECT_PLAN.md` |
| 找檔案、看每個資料夾放什麼 | `docs/ARCHITECTURE.md` |
| 改畫面、動畫、Logo | `docs/FEATURE_RULES.md` 的「UI 風格」 |
| 改表單匯入、賽程表、組隊、賽季、回饋、日曆 | `docs/FEATURE_RULES.md` 對應的一節 |
| 資料庫權限、資安 | 下面的規則＋`docs/SECURITY_REVIEW.md` |
| 以前的版本做了什麼決定 | `docs/HISTORY.md` |

## 溝通

- 用**繁體中文**回覆。擁有者是資工系大一學生 Evan（林宥成），有 Python 基礎、還在學 CS；說明時用白話，能用足球比喻更好。
- 指令放在可以直接複製貼上的程式碼區塊，一個步驟一個區塊，照 VS Code 終端機寫，不要叫他另外開 PowerShell 視窗。
- 要他做選擇時給一張可以填的答案表，例如：`1. 資料庫：[ ] A  [ ] B　2. 現在上線？[ ] 是  [ ] 否`
- 要用任何圖片之前先問。

## 工作方法

**開始**
- 小事直接做。比較大的改動先讀相關檔案和測試，再列計畫（大分類＋細項），**等確認再動手**。
- 計畫要寫清楚：目標、怎樣算完成（可以檢查的條件）、怎麼驗證、哪裡不確定。
- 猜錯代價高才問；其他選最合理的做法，並說明選了哪一種。

**確認之後一路做完，只有這些要停下來問**
- 合併到 main 或上線、刪除資料或檔案、在 Supabase 執行 migration、改權限或隱私權政策、會花錢的事。
- 發現計畫有錯，要大改做法或範圍。
- 其他小狀況自己處理，最後一起回報。別的 AI 或舊筆記的警告要查證，不要直接照做；本檔的規則例外，一定要遵守。

**測試**
- 改到的部分，相關測試跑一次；全部測試在最後跑一次。已經通過、之後又沒動到的不要重跑。
- 失敗時：先重現、用一句話說出原因，再用最小的改動修；重跑失敗的那個，最後再跑一次全部。
- 慢的指令拆開同時跑，但不能少跑檢查。
- 同一種修法失敗兩次就換思路或問。不可以用放寬或刪除測試的方式讓測試通過。
- 測邊界：空的、只有一筆、非常多筆、型別不對。畫面改動要打開看。

**範圍與回報**
- 只做被要求的事，照現有風格；看到其他問題記下來回報，不要順手改。
- 會變的事實（版本、API、價格）要查。
- 先講結果，再列改了什麼、怎麼驗證、還有什麼沒做。沒跑過的檢查不能說跑過。

## 這個專案是什麼

1. **球員卡網站**（已完成、已部署）：從 Google 表單讀球隊球員的自評能力，顯示雷達圖、適合位置球場圖、球員比較。
   - v2 新網站（Next.js，在 `web/`）：https://football-analysis-potato.vercel.app（Vercel，Root Directory = `web`，push 到 main 自動重新部署）；**v2.9 起是唯一的正式網站**。
   - 舊網站：https://football-analysis-potato.streamlit.app（v2.9 退役：`config/settings.toml` 的 `[site] moved_to` 有值時只顯示搬家公告；程式碼留著當課程的 Clean Architecture 範例）
   - GitHub：StupidLlama/football（push 到 main 會自動重新部署）
2. **足球比賽影片分析**（軟工課專題，規劃中）：影片 → 辨識 → 數據 → 圖表。
   **完整規劃在 `docs/PROJECT_PLAN.md`，做影片分析相關的工作前先讀它。**
3. **產品規格與版本規劃在 `docs/SPEC.md`**（v1.x → v4.x）。新功能先對照規格裡的版本表。

## 架構原則（課程要求：Clean Architecture）

- 四層：Core（規則）→ Inner shell（統計）→ Translate shell（轉換）→ Tools shell（OpenCV、YOLO、SQLite、Streamlit）。
- **依賴只能往內**。核心與統計層只用純 Python，不能 import `cv2`、`streamlit`、`sqlite3`、`gspread`、`matplotlib`。
- 資料夾就是四層：`domain/`（Core）、`stats/`（Inner shell）、`adapters/`（Translate shell）、`infra/`（Tools shell）。`tests/test_architecture.py` 會擋下違規的 import。
- 新功能先想清楚屬於哪一層；規則、公式放 domain / stats，畫面和工具放 infra。

資料夾一覽（詳細在 `docs/ARCHITECTURE.md`）：`domain/`、`stats/`、`adapters/`、`infra/` 四層；`web/` 正式網站（Next.js）；`supabase/` 資料表與權限；`analysis/` Colab 影片分析；`config/` 設定；`backend/`、`app.py` 已不在正式網站使用；`tests/`、`web/tests/` 測試。新增檔案時更新 `docs/ARCHITECTURE.md`。

## 常用指令（Windows，用 `py`，不是 `python`）

```
py -m pip install -r requirements.txt      # 安裝
py -m streamlit run app.py                 # 本機執行（或雙擊 run.bat）
py -m pip install -r requirements-dev.txt  # 測試用套件
py -m pytest                               # 跑測試，改完程式一定要跑

cd web                                     # 新網站（第一次先 npm install，並建立 .env.local）
npm run dev                                # 本機打開 http://localhost:3000
npm test                                   # 計算測試
npm run typecheck                          # 型別檢查，改完網站一定要跑
py web/scripts/sync_config.py              # 改了 config/settings.toml 的能力或權重後執行
```

- 雲端環境每次不一定一樣：2026-12-24 `npm ci`、pytest、typecheck 都能跑，以前曾經連不到 npm，先試再說。有 PostgreSQL 16（`service postgresql start`，照 `local_shim.sql` → migrations → `rls_test.sql` 的順序用 `psql` 跑）；npm 裝不了時才用全域 `tsc` 粗略檢查。真實瀏覽器測試可以用 Claude in Chrome 操作使用者的 `localhost:3000`（`device_bash` 是獨立 VM、不是使用者電腦）。

## 絕對不要

- 不要 commit `.env`（Supabase 金鑰）、`.streamlit/secrets.toml`、`data/` 裡的資料、任何 `*service_account*.json`：裡面有 Google 服務帳號金鑰和隊員個資（`.gitignore` 已排除，改 `.gitignore` 時要小心）。
- repo 是**公開**的（AGPL-3.0）：程式碼、設定檔、測試裡不要出現隊員的真實姓名或任何個資；有名字的設定放 secrets。
- 不要改舊的資料庫 migration，只能在 `MIGRATIONS` 最後面新增。
- 表單欄位名稱、能力、權重寫在 `config/settings.toml`，不要寫死在程式裡。

## 資料庫與權限的規則

- 每張資料表都要開 RLS（`tests/test_v20.py` 會檢查）；權限規則改了要跑 `py -m backend.scripts.rls_check`。
- API 一律用 `db.as_user(conn, user_id)` 查詢，讓資料庫的 RLS 把關；`db.admin()` 只給匯入和建表用。
- 已執行過的 migration 不要改，新增下一號檔案（`0004_xxx.sql`）。
- 加入、兌換教練碼、認領這類「動作」寫成資料庫函式（`security definer` + `set search_path = public`），回傳 `{"status": ...}`，不要 `raise`（輸錯的紀錄才不會被 ROLLBACK）；後端在 `backend/accounts.py` 的 `STATUS` 把 status 翻成 HTTP 狀態碼。
- 新函式要從 `public, anon` 收回執行權限、只給 `authenticated`（`tests/test_v21.py` 會檢查）。
- 只給資料庫函式讀寫、沒有任何 RLS 規則的表（例如 `join_attempts`）要加進 `tests/test_v20.py` 的 `SECRET_TABLES`。
- Team ID 和教練碼的字母表去掉 0 / O、1 / I / L；Team ID 8 碼、教練碼 10 碼。
- 舊賽季唯讀由資料庫的 `season_guard` 觸發器統一擋，新增屬於球隊的資料表時要把它掛上去（`tests/test_v28.py` 的 GUARDED 清單會檢查）；網站只負責把按鈕收起來，不能只靠網站。資料庫擋下來的錯誤叫 `season_archived`，`api.ts` 翻成 `archived` 狀態。
- `players.prev_player_id` 只能由 `start_new_season` 設定（`app.new_season`）；跨賽季的資料只經過 `get_progress` / `get_team_progress`，不放寬 RLS。

## 資安與個資的規則

- 報告在 `docs/SECURITY_REVIEW.md`；以後每版照最後一節「以後每一版要做的」檢查。
- **寫入一律經過 security definer 函式**（檢查身分、長度、次數）；不要再開放資料表直接 insert / update / delete。現在還開放直接寫的只有：本人改 `players` 的暱稱／位置／話、本人改 `profiles.display_name`、球隊管理員改 `teams`、`fixtures`、`duties`、`players`——這些表本身都有 check 上限（0014）。`ability_ratings` 只能用 `submit_self_rating`（`tests/test_v210.py` 會擋）。
- 加 check 上限到已經有資料的表時用 `NOT VALID`，並附一個只讀的檢查 SQL（像 `supabase/tests/v210_precheck.sql`）先給使用者跑。
- 新資料表要決定放不放進 `export_my_data`（`tests/test_v210.py` 的 `PERSONAL_TABLES` / `NOT_PERSONAL`）。
- `rls_test.sql` 最後有整個資料庫的總檢查（沒開 RLS、給 anon 的權限、definer 沒固定 `search_path`、anon 能呼叫的 definer 函式只能是 `get_shared_lineup`、`report_video_job`）：新增開放給 anon 的函式時要一起改那個白名單，並在報告寫理由。
- 跳轉網址一律經過 `lib/nav.ts` 的 `safeNext`（擋控制字元、用 URL 解析確認同一個網站）。
- 資安問題修好、上線**之後**才把細節寫進公開 repo（commit 訊息不寫怎麼攻擊）。
- 分享連結只能透過 `get_shared_lineup` 這一個函式讀（唯一 grant 給 anon 的函式），回傳欄位要白名單（背號、位置、隊名、賽季、陣型、比賽對手和時間；球員名字**只有分享的人勾「顯示名字」**（`share_names`）才給），絕對不能有球員 id、能力分數、是誰排的；新加欄位要同時檢查 `tests/test_v24.py` 的白名單測試。
- 官方陣容（`kind='official'`）只有球隊管理員能存/刪；草稿（`kind='draft'`）只有自己能存/刪/分享，規則在 `save_lineup`／`delete_lineup`／`set_lineup_share` 裡，不要放寬 RLS。
- 意見回饋就是 `contact_messages`（「聯絡我們」升級，**不要另開 feedback 表**）。改狀態、回覆只能用 `set_feedback_status` / `reply_feedback`（函式裡檢查 `is_admin`）；本人只能用 `mark_feedback_read`；這張表沒有直接 update 的權限，不要加回去。
- 回饋屬於使用者、不屬於球隊：不掛 `season_guard`。刪帳號靠外鍵 cascade 一起刪。
- 自動附的資訊只能是頁面路徑（不含 `?` 參數）、網站版本、粗略裝置（`lib/feedback.ts` 的 `deviceLabel`）；**不要存完整 User-Agent、IP、螢幕截圖**（要加的話先改隱私權政策）。
- Discord 只用 `DISCORD_WEBHOOK_URL`、只在 `app/api/contact/route.ts`；訊息一律 `allowed_mentions: { parse: [] }`。

## 網站的規則（`web/`）

- 網站只能用 publishable key（`NEXT_PUBLIC_SUPABASE_*`），`web/` 裡不能出現 secret / service_role 金鑰（`tests/test_v22.py` 會檢查）。
- 所有 Supabase 查詢寫在 `web/lib/api.ts`；不用 embed（`teams(*)`），每張表分開查。查的欄位、rpc 名稱和參數名稱 `test_v22.py` 會對照 migration 檢查。
- 新資料表要在新的 migration 裡明確 grant 給 authenticated（0004 先全部收回再給），不要給 TRUNCATE。
- 計算（評分、排序、待辦）寫在 `web/lib/` 的純 TS 檔（不 import React / Supabase），import 時加 `.ts` 副檔名，才能用 `node --test` 測。
- `app/**/page.tsx`、`layout.tsx` 只能 export 預設元件（和 metadata），其他東西放 `lib/` 或 `components/`，不然 build 會失敗。
- 狀態訊息改了要同時改 `web/lib/status.ts` 和 `backend/accounts.py` 的 `STATUS`。
- 用詞：畫面上叫「球隊管理員」「管理員碼」「管理專區」「網站管理員」，不要寫「教練」「系統管理者」（`test_v221.py` 會檢查）；資料庫的角色值仍是 `coach`。政策裡不寫擁有者真名。
- 登入後的頁面都用 `RequireLogin` 包起來（會檢查同意版本）。政策內容有實質改變時，改 `web/lib/policies.ts` 的 `POLICY_VERSION`，大家下次登入會重新同意。
- 需要秘密的東西（目前只有 `DISCORD_WEBHOOK_URL`）只能用在 `app/api/**/route.ts`，不能加 `NEXT_PUBLIC_`。
- 圖表動畫一律用 `components/anim.tsx` 的 `useTween` / `AnimatedNumber` 或 globals.css 的 `.line-draw` `.pop-in` `.fade-up`；新的 CSS 動畫要加進 `@media (prefers-reduced-motion: reduce)` 關掉（`test_v23.py` 會檢查）。
- 跨隊的資料只能經過資料庫函式拿（例如 `get_career`），不要放寬 RLS 讓別隊的表直接讀得到。
- 手機版版面改動後，用 360 和 390 像素寬檢查：沒有左右捲動、雷達圖能力名稱不重疊。

## 影片分析的規則（v3）

- **影片不經過網站和資料庫**：放球隊管理員自己的 Google Drive，在 Colab 跑 `analysis/run_job.py`；資料庫只存檔名、影片資訊、進度和品質結果。要改成上傳影片前先改隱私權政策。
- 品質規則在 `domain/video.py`（純 Python），門檻只放 `config/settings.toml` 的 `[video]`；OpenCV 只在 `infra/video/`。原因代碼三邊要一致：`domain/video.py` 的 `REASONS`、0015 `report_video_job` 的 `allowed`、`web/lib/video.ts` 的 `REASON_TEXT`（`tests/test_v30.py` 會檢查）。
- Colab 用**分析權杖**回報（`report_video_job`，不用登入）：權杖只存 sha256、7 天到期、做完就刪、只能改那一筆。給 anon 的函式只有 `get_shared_lineup`、`report_video_job` 兩個；要再加先在 `SECURITY_REVIEW.md` 寫理由。
- 網站給的「連線碼」= `pv_` 權杖（v3.0.1 起）；Supabase 網址和 publishable key 放 `config/settings.toml` 的 `[colab]`（公開的值，不是秘密）；舊的 JSON 連線碼也能用。筆記本只有一格，呼叫 `analysis/run_job.py` 的 `colab_main`（貼連線碼 → Drive 影片清單選 → 跑），用 `getpass` 讀連線碼，不寫在筆記本裡。筆記本進 repo 前清掉輸出（`test_v30.py` 會檢查）。
- Colab 只回報檔名（`Path.name`），不送資料夾路徑。產生新連線碼用 `renew_video_token`（舊的立刻失效，一筆工作只有一組權杖）。
- 網路上的比賽影片有版權：只在自己的 Drive 測，不進 repo、不放網站。
- **v3.1 追蹤**：YOLO／ByteTrack 只在 `infra/video/tracker.py`（`ultralytics` 很大，函式裡才 import）；整理、分隊在 `domain/tracking.py`，門檻在 `[tracking]`。資料庫只存每個追蹤編號的摘要（`video_tracks`，最多 100 個、沒有畫面）；**每一格的位置不進資料庫**，存在使用者 Drive 的 `<影片>.tracks.csv`。`tracks_payload` 的欄位要跟 0017 `jsonb_to_recordset` 的欄位一樣（`tests/test_v31.py` 會檢查）。畫面位置白話 `screen_area` 有 Python 和 `web/lib/video.ts` 兩份，要一致。

## 版本交接規則

**什麼時候寫交接說明（`docs/HANDOFF.md`，整份覆蓋）**
- 小版本完成：第二個數字變了（v2.3 → v2.4），上線、打好標籤之後。
- 階段切換（v2.x → v3.0）：一樣要寫，而且**更詳細**：整個階段的成果和沒做完的、資料庫全部的表和函式、下一階段要用的新工具和新環境、風險。
- 大的修補版（有新 migration、改政策、改權限、改很多畫面，例如 v2.2.1）：也要寫。
- 小的修 bug（只改幾行、沒動資料庫）：不用寫，在 commit 和本檔「現在狀態」記一行就好。

**每版上線都要**：在 `web/lib/updates.ts` 的 `UPDATES` 最上面加一段（版本號跟 GitHub 標籤一樣、用球員看得懂的話寫 2～5 條；小版本 `big: true` 會讓使用者下次打開網站跳出「有新功能」視窗，修補版 `big: false` 只亮小圓點）。

**交接說明要有**：開場指令和建議模型、專案目標、目前線上狀態、這一版的功能和檔案、測試結果、還沒驗收的、下一版的 SPEC 和計畫草稿、要先問使用者的決定、使用者的習慣、環境的坑。
寫完 commit、push，再告訴使用者：開一個新對話，貼上 HANDOFF.md 第 0 節的開場指令。

**模型和思考強度**
- 助手不能切換自己的模型。開始一項工作前，如果它適合換模型，**先提醒使用者在 App 切換，等使用者說好再開工**：
  - 規劃、架構、資料庫和權限設計、難的 bug、寫交接說明 → Opus
  - 照確認過的計畫寫畫面、補測試、改文件、小修 → Sonnet
- 思考強度（effort）從 Medium 開始；很快就能檢查對錯的小事用 Low；難的設計或 bug 卡住了再調高。
- 只有大量讀檔、整理測試輸出這種能獨立完成的雜事才交給子代理，並指定便宜的模型（Haiku；照清楚規格的小改動用 Sonnet）。設計、除錯留在主對話。

## 現在狀態（2026-12-24 整理；只留還沒做完的，做完就移到 `docs/HISTORY.md`）

- **v3.0 已上線（2026-12-22 合併到 main）。** 0015 早就在 Supabase 執行過，rls_test RLS OK；Colab 用 SoccerTrack v2 的 4 分鐘片段跑通（4096×1080 · 25 fps → 品質合格，網站即時更新）。合併前補了：解析度／幀率／長度不合格直接拒絕、處理中超過 10 分鐘沒回報顯示「可能斷線」、比賽頁直接顯示完整連線碼。**還沒驗收**：不合格影片（720p、很暗）會被拒絕、`evan` 看不到建立表單、同一場建兩次、還沒踢的比賽沒有影片分析；糊／晃／場地線門檻只用一支影片測過。使用者要打標籤 `v3.0`。
- **v3.1 球員辨識與追蹤：做好在 `v3.1` 分支（從 v3.0.1 開，2026-12-22），還沒上線**；0017 還沒執行，照 `docs/V3_1_SETUP.md` 驗收（Colab T4 GPU、SoccerTrack v2 打分數）。YOLO 在沙盒沒有真的跑過（沙盒裝不了 torch），第一次在 Colab 跑要看有沒有錯。要使用者決定：隱私權政策要不要升版本、`video_tracks` 放不放進下載資料（建議都等 v3.2）。下一版 v3.2 場地 4 點校正、跑動距離、熱區圖。
- **v3.0.1 讓球隊管理員更好用：做好在 `v3.0.1` 分支（2026-12-22），還沒上線**；0016 還沒在 Supabase 執行，照 `docs/V3_0_1_SETUP.md` 驗收。內容：一格筆記本＋Drive 影片下拉選單、連線碼只剩 `pv_` 權杖（網址和 publishable key 寫進筆記本）、網站不用填檔名（筆記本回報真檔名，0016）、「產生新連線碼」不用取消（0016）、比賽頁三步驟框。之後 v3.1 YOLO＋ByteTrack。
- 以前版本還沒回報做完的事（動手前先問使用者做了沒）：
  - 標籤：`v3.0`、`v2.3` 還沒打（2026-12-24 查過 GitHub）。
  - v2.10：清空 Streamlit secrets、停用 Google 服務帳號金鑰（`docs/V2_10_SETUP.md` 第 6 節）。
  - v2.9：手機驗收、關 Google 表單、貼加入訊息到隊群組；還沒決定要不要做 Android「加到 Google 日曆」按鈕。
  - v2.8：iPad 寬度驗收。v2.6.1：一般球員兌換管理員碼的畫面驗收。
  - v2.3：還沒用真實資料測過比較動畫、看別人的生涯、兩個時間點比較。
  - v2.2.1：Google 登入正式版（`docs/V2_2_1_SETUP.md`）。
- 往後排：多語系、左右邊位置分開存、球場自由擺放。
