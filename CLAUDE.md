# CLAUDE.md

給在這個 repo 工作的 Claude（例如 VS Code 裡的 Claude Code）看的專案說明。

## 溝通

- 用**繁體中文**回覆。擁有者是資工系大一學生 Evan（林宥成），有 Python 基礎、還在學 CS；說明時用白話，能用足球比喻更好。
- 比較大的改動：先列待辦清單（大分類＋細項），**等確認再動手**。小事直接做。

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

## 資料夾

```
app.py                     入口：頁面導覽、隊伍密碼（網站名稱 Football Analysis Potato 🥔）；v2.9 起 [site] moved_to 有值就只顯示搬家公告
domain/                    Core：snapshots.py（v3.1.2 每個編號挑哪幾格當小圖）、roles.py（v3.1.2 猜誰不是場上球員：裁判、門將、場邊）、models.py、rating.py、positions.py、foot.py（慣用腳）、formations.py（陣型）、performance.py（表現評分權重）、fixture.py（聯賽比賽、裁判任務）、video.py（v3.0 影片品質規則）、tracking.py（v3.1 追蹤編號整理、球衣顏色分隊）
stats/                     Inner shell：player.py、team.py、match.py、ranking.py（排行榜）、lineup.py + assignment.py（自動排人）、schedule.py（戰績、裁判任務）、referee.py（抽裁判，Picker 可替換）、tracking_eval.py（v3.1 追蹤準確度：偵測率、編號切換）、benchmark.py（v3.1.1 追蹤設定成績單：HOTA 簡化版、IDF1、每場要修幾次、速度門檻、排名；標準在 `[benchmark]`）
adapters/                  Translate shell：form.py（表單翻譯）、repository.py（資料庫讀寫）、schedule.py（系際聯賽賽程表 → Fixture，修年份、合併儲存格）、video.py（品質結果 → report_video_job 參數、進度）
infra/config.py            讀 config/*.toml → RatingRules、FormSpec、陣型、表現評分規則、影片門檻 [video]
infra/video/               v3.0 OpenCV：quality.py（讀影片資訊、取樣量模糊／亮度／晃動／場地線）；v3.1 tracker.py（Ultralytics YOLO＋ByteTrack、球衣顏色、每格結果 CSV）；v3.1.2 thumbs.py（切人像小圖、JPEG base64）、follow.py（v3.2 重新編號）、reid.py（OSNet re-ID 指紋，torchreid 層名，Colab 下載權重）
infra/db.py                SQLite 連線；MIGRATIONS 只能往後加
infra/sources.py           Google 試算表（有 secrets 時）/ data/team.xlsx
infra/pipeline.py          組裝：來源 → 翻譯 → 資料庫
infra/schedule.py          賽程來源（Google 試算表 / data/schedule.xlsx）、裁判名單存檔（DutyStore 可替換）
infra/coach.py             教練檢查（v1 密碼，v2 換帳號）
infra/charts/              style.py 深色配色、radar.py（Plotly 雷達圖，圖例由網頁畫）、bars.py、pitch.py、lineup.py（陣容球場圖＋下載 PNG）、feet.py（雙腳 SVG）
infra/ui/                  theme.py（CSS、圖例）、common.py（共用）、pages/（home 首頁、overview 能力總覽、player、compare、leaderboard、lineup、matches、coach 教練專區）
web/                       v2.2 Next.js 網站（Tools shell，TypeScript）：瀏覽器直接連 Supabase（supabase-js），動作呼叫資料庫函式
  app/                     頁面：首頁、login、join、teams（選球隊）、settings、t/[teamId]/（我的、home、players、players/[playerId]、form 能力表、claim、coach 管理專區、lineup/matches/practice 即將推出）；v2.2.1：consent（同意頁）、privacy、terms、contact、api/contact/route.ts（伺服器端，轉發到 Discord）；v2.9：feedback（我的回饋、回饋管理）
  components/              共用元件：motion-kit.ts、motion.tsx（v3.3.2 共用動畫）、score-slider.tsx（能力表滑桿）、team-layout.tsx（球隊頁外層）、ui.tsx（雷達圖＋滑鼠移上去顯示分數、標籤、KPI、提示訊息、頁尾）、anim.tsx（useTween、AnimatedNumber：圖表動畫，尊重「減少動態效果」）、line-chart.tsx（生涯趨勢折線圖）、career.tsx（球員報告的生涯分頁）、shell.tsx（側邊欄）、feedback.tsx（v2.9 右下角回饋按鈕、回饋表單、側邊欄數字）、add-to-calendar.tsx（.ics 下載）、guard.tsx（RequireLogin：要登入＋同意最新政策）、doc.tsx（政策頁版面）、position-picker.tsx…
  lib/                     calendar.ts、practices.ts、practice-import.ts（v2.7 練習月曆、固定練習展開、AI 匯入的指令與解析）、rating.ts（= domain/rating.py 的 TS 版，純計算）、teamview.ts、todos.ts、positions.ts、career.ts（生涯時間線）、compare.ts（同位置平均、進步退步）、anim.ts（緩動、插值）、roster.ts（名單檢查：背號、隊長不重複）、progress.ts（v2.8 賽季進步：每季取最後一份、進退步、全隊排行）、attendance-rate.ts（出席率：比賽／練習分開，請假不算分母，沒回覆算沒到）、seasons.ts（同一個 lineage 的賽季分組）、feedback.ts（v2.9 裝置名稱、回饋狀態、未讀回覆）、ics.ts（v2.9 加到日曆）、browser-notice.ts（v2.9 不是 iOS Safari 時的提醒）（純計算）；api.ts（所有 Supabase 查詢與 rpc）、policies.ts（POLICY_VERSION、網站管理員、資料存放地區）、status.ts（狀態訊息，跟 backend/accounts.py 一樣）、auth.tsx、team.tsx
  lib/config.json          由 config/settings.toml 產生：py web/scripts/sync_config.py（不要手改）
  tests/                   node --test 的計算測試（npm test）
backend/                   v2 後端（Tools shell）：main.py（FastAPI）、accounts.py（v2.1 帳號 API：加入、教練碼、認領、教練管理）、db.py（as_user = 用使用者身分查詢，RLS 生效）、auth.py（驗證 Supabase JWT）、importer.py（v1 資料匯入）、scripts/（migrate、rls_check）；v2.2 起網站不經過這個 API
supabase/migrations/       v2 資料表與 RLS 的 SQL，編號只能往後加（0023_admin_no_limits.sql：v3.3 網站管理員沒有每隊的雲端額度；0022_cloud_limits.sql：v3.3 雲端額度 cloud_settings、cloud_runs、match_videos.runner、start_cloud_job、get_cloud_quota；0021_our_side.sql：v3.1.2 哪一隊是我們 match_videos.our_side、set_video_side、move_video_tracks；0020_track_roles.sql：v3.1.2 video_tracks 多 role、split_from、split_at，split_video_track；0019_track_thumbs.sql：v3.1.2 人像小圖 video_track_thumbs（只給球隊管理員、30 天刪）、report_video_job 多 p_thumbs、purge_video_thumbs；0018_track_fixes.sql：v3.1.1 提示 video_track_hints、report_video_job 多 p_hints、assign_video_tracks、answer_video_hint；0017_tracks.sql：v3.1 追蹤編號 video_tracks、report_video_job 多 p_tracks、assign_video_track；0016_video_ux.sql：v3.0.1 不用填檔名、回報真檔名 p_file_name、renew_video_token；0015_video.sql：v3.0 影片分析 match_videos、權杖 video_tokens、create / cancel / report_video_job；0014_security.sql：v2.10 資安修補（能力表只能用函式寫、資料表字數上限、下載資料補齊）；0013_feedback.sql：聯絡我們升級成意見回饋、set_feedback_status / reply_feedback / mark_feedback_read；0012_seasons.sql：賽季系列 lineage_id、開新賽季 start_new_season、舊賽季唯讀 season_guard、進步資料 get_progress；0010_roster.sql：球隊管理員新增球員、改姓名／背號／隊長；0004_web.sql：網站用的資料表權限、submit_self_rating；0005_privacy.sql：同意紀錄、刪除帳號、下載資料、聯絡訊息；0006_career.sql：生涯開關 career_shared、set_career_shared、get_career）；supabase/tests/ 是權限測試
config/settings.toml       能力分類、表單欄位、位置適合度權重、回饋網址
config/formations.toml     11 人制、8 人制陣型（位置、座標）
config/performance.toml    比賽表現評分的維度與各位置權重（v4 才用）
analysis/                  v3.0 run_job.py（Colab 跑品質檢查＋v3.1 追蹤、回報網站）、eval_tracking.py（v3.1 跟 MOT 標準答案打分數）、follow_eval.py（v3.2 新舊編號比一比）、potato_v3.ipynb（Colab 筆記本，進 repo 前清掉輸出）＋ import_match_csv.py
tests/                     test_architecture.py（分層規則）、test_layers.py、test_lineup_ranking.py、test_v13.py、test_v14.py、test_v20.py、test_v21.py、test_v22.py（網站和資料庫對得起來）、test_v221.py（政策、同意、刪帳號、安全標頭）、test_v23.py（生涯、雷達切換、同位置比較、動畫）、test_v332_motion.py（換頁速度、共用動畫）
docs/PROJECT_PLAN.md       軟工專題規劃
docs/SPEC.md               產品規格與版本規劃
docs/V2_SETUP.md           v2 上線步驟（建表、權限測試、匯入、啟動後端）
docs/V2_1_SETUP.md         v2.1 上線步驟（帳號系統、Google 登入設定、設定系統管理者、試用流程）
docs/V2_2_SETUP.md         v2.2 上線步驟（0004 migration、web/.env.local、npm、Vercel 部署、手機驗收）
docs/V2_2_1_SETUP.md       v2.2.1 上線步驟（0005、Discord Webhook、Vercel 環境變數、Google 登入正式版）
docs/V2_3_SETUP.md         v2.3 上線步驟（0006、手機驗收、合併到 main、打標籤）
docs/V2_5_SETUP.md         v2.5 上線步驟（0008、比賽列表與出賽登記驗收、合併到 main、打標籤）
docs/V2_6_SETUP.md         v2.6 上線步驟（0009、聊天室與 Discord 通知驗收、合併到 main、打標籤）
docs/V2_6_1_SETUP.md       v2.6.1 上線步驟（0010、名單管理、管理專區開放輸入管理員碼）
docs/V2_7_SETUP.md         v2.7 上線步驟（0011、練習月曆與出席、固定練習、AI 匯入；先跑 0011 再開網站）
docs/V2_8_SETUP.md         v2.8 上線步驟（0012、賽季進步、開新賽季、舊賽季唯讀、出席率；先跑 0012 再開網站）
docs/V2_9_SETUP.md         v2.9 上線步驟（0013、意見回饋、加到日曆、舊網站退役、給隊友的加入訊息）
docs/V2_10_SETUP.md        v2.10 上線步驟（舊資料檢查 v210_precheck.sql、0014、舊網站金鑰清理）
docs/V3_0_SETUP.md         v3.0 上線步驟（0015、瀏覽器驗收、Colab 驗收、校正品質門檻）
docs/V3_0_1_SETUP.md       v3.0.1 上線步驟（0016、三步驟、一格筆記本）
docs/V3_1_SETUP.md         v3.1 上線步驟（0017、Colab GPU 追蹤、SoccerTrack 打分數、對應球員）
docs/V3_1_1_SETUP.md       v3.1.1 上線步驟（0018、片段合併、網站修正工具）
docs/V3_1_2_SETUP.md       v3.1.2 上線步驟（0019、人像小圖、政策重新同意）
docs/V3_2_SETUP.md         v3.2 上線步驟（影片＋即時球場圖、點場地、新的編號方法；沒有 migration）
docs/V3_3_2_SETUP.md       v3.3.2 上線步驟（Gmail 寄信、Cloudflare 機器人檢查、寄信上限、信的內容；順序不能換）
docs/SECURITY.md           金鑰保管、換金鑰、個資外洩處理順序
docs/SECURITY_REVIEW.md    v2.10 資安檢查報告（OWASP 對照、分級、修了什麼、以後每版要做的）
docs/MISTAKES.md           犯過的錯（開工前先看）
docs/HANDOFF.md            交接說明：上一版做了什麼、下一版要做什麼、環境的坑（新工作階段先讀它）
```

## UI 風格（v3.3 起：新外觀）

- 樣式都在 `web/app/globals.css`，不用 Tailwind、shadcn。顏色、圓角、動畫秒數只用檔案最上面的變數，頁面裡不寫死色碼（球隊顏色、位置三線顏色例外）。取新的 class 名字前先 `grep`（曾經跟影片分析頁撞名）。
- 顏色：接近黑的底、藍色主色 `--main`；**`--acc` 萊姆綠 = 重要顏色**，只給隊長／管理員標籤、還沒處理的提醒、選取中的人；`--vs` 橘 = 比較時的另一邊。勝綠、和灰、負紅。
- 字體只有思源黑體；只有 Logo 的「Potato」是草寫（Kaushan Script）。
- 層次：一塊裡只有一個最大的東西（首頁的對手 36px），同一組的東西靠近、不同組拉開；邊緣對齊；按鈕左右的空間 = 上下的兩倍，有圖示的那邊少一點；按鈕不加底線。任何寬度都不能左右捲動。
- 共用元件（不要自己再做一份）：`Icon`（線條圖示）、`Glide`（選項列裡滑動的框，放在 `.seg`／`.tabs` 裡面）、`Select`（下拉選單，選單跟框一樣寬）、`Pop`（跳出視窗；`hold` = 關掉前先問）、`ConfirmButton`（刪除：跳出視窗，寫清楚要刪什麼）、`skeleton.tsx`（先出現灰色的版面，內容再淡入）、`SecretCode`（管理員碼，藏起來和打開一樣寬）、`claims.tsx`（同意後有 7 秒可以復原，時間到才送出）。
- 組隊：球場在 `components/lineup-pitch.tsx`（人是 HTML 圖層不是 SVG，拖拉才不會卡；上面的字變了球場不能動）。選場上的人只幫場上的位置上色，選替補也是幫場上的位置上色。**多出來的陣型只放 `lib/more-formations.ts`**，不要放進 `config/formations.toml`：影片分析用那個檔案猜陣型。
- **三個地方用同一個球場**（Evan 2026-12-28）：草地和白線只在 `web/lib/turf.ts`（`components/turf.tsx` 的 `Turf`、`ScoreBug`），球員圓圈、球、傳球線在 `components/live-pitch.tsx`；未登入首頁直接用 `LivePitch`，只是斜著放（`.tv-sheet`），影片分析和組隊從正上方看。只有顏色可以不一樣，不要再各畫一份。空心虛線圈 = 還不確定。
- **Evan 2026-12-28 晚上看過 v3.3.2 後定的**：選單順序在 `shell.tsx` 的 `navItems`（首頁、我的、能力表、球員、練習、比賽、組隊、聊天室、影片分析、管理專區；管理專區用重要顏色）。聊天室最新的在最下面，輸入框固定在底部（這一頁沒有頁尾和回饋按鈕）。能力表：填完的類別條才變藍；雷達圖 `Radar` 的 `active` 會把正在填的那一項轉到最左邊、`grow` 拉分數時從圓心稍微放大（Evan 試過放很大，改回小的）、`live` 讓線和白點直接跟著滑桿。位置圖只有一份 `PositionMap`（圓圈，不要再畫範圍框）。組隊的球員選單是一整圈（`Ring`，選項平分一圈，評分在上面）。比賽的出席名單三組一定都在、我不在的那一組多留一格，改答案時下面不會動。 選位置一律在球場上點（`PositionPicker` = `PositionMap` 加 `onPick`，我的和能力表最後一步共用）；我的頁最上面按「編輯」改暱稱和給球隊的話，下面不再有另一塊編輯區。 能力表長條：有分數就是藍的（送出過再回來也是），按「全部重填」才變灰，只清分數；能力表沒有暱稱和給球隊的話（Evan 要拿掉，送出時把現在的值原樣帶過去）。聊天室附的陣容用 `components/lineup-mini.tsx` 畫小球場。**位置左右分開**：畫面用 `splitSides`／`joinSides`（`lib/positions.ts`），資料庫兩邊都選才寫「LB/RB」、只選一邊寫「LB」（不用 migration）；組隊的加分扣分看 `playsSlot`（= `domain/positions.py` 的 `plays_slot`）；適合度分不出左右，還是一組。 **儲存、送出一律用 `components/save-button.tsx`**（綠色，真的成功才 `flash()` 打勾；存完會關掉的表單先 `await flash()` 再關）；登入、下一步、開始分析這些不是儲存的維持藍色。聊天室置頂是 `components/pin-stack.tsx`（最新的在最前面、最下面，舊的從上面露出一條邊，越舊越暗越透明；剛置頂的從聊天裡的位置滑上來）。組隊的圓形選單：滑鼠移上去那一片變藍、從圓心往外變大（`.pc`），可以點的範圍是看不見的 `.hit`（不跟著變大，才不會閃）。頁尾用 sticky 推到每一頁最下面（外層至少一個畫面高）。捲到底的彈回在 `components/bounce.tsx`（只給 Windows／Linux 的滾輪；手機和 Mac 本來就會彈）：新頁面的外層要是 `.main`、`.page`、`.narrow` 或包著 `Footer`。登入、忘記密碼、選球隊用 `components/split.tsx`（剛好一整個畫面、只有球隊清單會捲；右邊的球場在 `lib/passing.ts`，藍隊一直傳球，沒有比分和時間；手機只留左邊）；Logo 一律用 `LogoLink`（登入後到選球隊 `/teams`）。
- **聊天室置頂（Evan 2026-12-28）**：置頂的訊息在聊天裡留在原本的位置，最上面那一疊照發文時間疊（最新的訊息在最前面，不看哪一則比較晚置頂）；一次只有最前面那張會飛、而且飛在最上面，後面的只從前面那張的背後滑出滑進（`slip`、`ghost`），卡片不會互相穿過去，半路反悔就同一張掉頭；疊著的卡片是實心的、越後面越暗，不要改回半透明（疊在一起會透出來，很亂）；只放「原位不在畫面上」的：捲到原位，卡片縮成泡泡飛回去；離開畫面再浮上來。卡片跟聊天的訊息同一種樣子（自己的藍色、別人有頭像和標籤，不另外包框），打開、收起是最前面那張變形，其他幾則淡入淡出。位置只在版面變的時候量，飛的時候只動 transform 和 opacity，不要每一格量位置、不要用 clip-path 或 filter。規則在 `web/lib/pin-home.ts`（`atHome` 進出差 28 像素、`flightOf`），畫面 `components/pin-stack.tsx` 的 `fly`；改 `.pin-top`、`.cm-top` 的字級或留白要兩邊一起改，不然變形時字會跳。
- 畫面上叫「公開陣容」（Evan 2026-12-28），不要寫「正式陣容」；資料庫的 `kind='official'` 不變。
- **只有圖示的按鈕（Evan 2026-12-28）**：看圖就懂的動作（返回、編輯、刪除、置頂、回覆、複製、下載、分享、關閉、復原、排序、設定、登出）用 `components/icon-button.tsx` 的 `IconButton`／`IconLink`，刪除用 `ConfirmButton icon="trash"`：沒有底框、點的範圍 44×44、滑鼠停著時圖示照自己的意思動＋浮出名字、按下去彈一下＋散開一圈。主要動作和看圖猜不到的留文字。雷達圖外圍的名字（`.rl`）跟圖上的點一樣可以停、可以點，看到的那個變大變亮。登入和選球隊的球場左邊是曲線（`split.tsx` 的 `split-wave`），上下貼齊視窗；會動的球場傳球箭頭用半透明白（`LivePitch soft`），影片分析照舊用球隊顏色。
- 影片分析：只有打開放大鏡才放大（Evan 2026-12-29 拿掉滑鼠停著就放大）；播到 AI 沒把握的地方會提醒球隊管理員（`lib/unsure.ts`）；球場圖角落的時間是**影片時間**，不是比賽時間。
- 登入：沒登入就打開的網址先記在這個分頁（`lib/after-login.ts`），登入後回到那一頁。Google Drive 的允許跟登入網站是兩件事：用 Google 登入的人會先建議同一個帳號（`accountHint`），用 Email 登入的人自己選任何一個 Google 帳號。
- **寄信和忘記密碼（v3.3.2）**：錯誤翻譯和連結格式在 `lib/auth-text.ts`，機器人檢查 `components/robot-check.tsx`（Cloudflare Turnstile，沒設定 `NEXT_PUBLIC_TURNSTILE_SITE_KEY` 就不出現）。會寄信或用密碼登入的呼叫都要帶 `captchaToken`，一個只能用一次（`tests/test_v332_email.py` 會檢查）。信裡的連結是 `/reset-password#t=…`、`/confirm-email#t=…`：放在 `#` 後面、按了才用掉；信的內容在 `supabase/templates/`，改了要自己貼到 Supabase。忘記密碼的回覆不能透露有沒有這個帳號（`resetReply`）。`EMAIL_WAIT_SECONDS` 要跟 Supabase 的設定一樣。
- 影片的部分（球隊顏色、白球、GK／R／AR 標籤、虛線圈、`.live-wrap`）不跟著這裡的顏色改。
- Logo：`components/ui.tsx` 的 `Logo`（`text` = 加「FOOTBALL ANALYSIS Potato」字樣）；球的圖是 `web/public/logo.png`（使用者提供的透明 PNG），favicon 是同一顆球裁緊的 `app/icon.png`（96×96，v3.2.2 起）。不畫手繪／插畫風元素。
- **加到手機主畫面（v2.11.2）**：`app/manifest.ts`（產生 `/manifest.webmanifest`）、圖示 `public/icon-192.png`／`icon-512.png`／`icon-maskable-512.png`、iPhone 圖示 `app/apple-icon.png`（都從使用者的 Logo 原檔做，深色底）。教學視窗 `components/install-guide.tsx`（步驟和判斷在 `lib/install-guide.ts`）：側邊欄和設定頁有按鈕；第一次用手機登入自動跳一次（`fap.installGuideSeen`），有「有新功能」或瀏覽器提醒要跳時先讓它們。不做離線（v3.3 有一個只用來播 Drive 影片的 service worker）。
- **側邊欄自己捲動（v2.11.3）**：`.sidebar` 固定 `100dvh` 高、`overflow-y: auto`、`overscroll-behavior: contain`；手機抽屜打開時 `shell.tsx` 會鎖住 `body` 捲動。側邊欄加東西不用擔心太長。
- **共用的動畫零件（v3.3.2）**在 `components/motion-kit.ts`（不綁 React）和 `components/motion.tsx`，`app/providers.tsx` 的 `<Motions />` 整站生效：換頁的灰框和淡入、按鈕彈一下、`<details>` 平順展開。頁面自己要接的：會變長變短的清單用 `FlowList`（每列要有 key）、分頁內容用 `Swap`、會變的人數用 `Bump`、數字用 `AnimatedNumber` 並給 `id`（回到同一頁不重跑）。讀取中的畫面一定要用 `skeleton.tsx`（換成內容時才會接著淡入）。底框滑動用 `slidingBox`（三片拼成、只動 transform），不要改回 `clip-path`。
- **換頁要馬上有反應（v3.3.2）**：`/t/[teamId]` 底下是靜態的空外殼，每一層 `[參數]` 資料夾的 `layout.tsx` 都要有 `generateStaticParams`（`tests/test_v332_motion.py` 會檢查），頁面不能在伺服器讀資料；選單和清單的連結加 `prefetch`。看過的球隊和聊天室記在 `lib/memo.ts`（只在記憶體，鑰匙要包含 userId，登出時 `forgetAll()`）。
- **動畫**：按下去 160ms、換選項 240ms、移動位置 280ms；只動 transform／translate／scale／opacity／clip-path，不動大小和位置，選到的框不能變大變小。圖表用 `components/anim.tsx` 的 `useTween`，捲到才播用 Motion 的 `useInView(ref, { once: true })`（`Bar`、`Radar` 的寫法）；其他動畫用 Motion（`motion/react`）。整站包在 `app/providers.tsx` 的 `<MotionConfig reducedMotion="user">` 裡，**Motion 只動 transform（x、y、scale、rotate）**，這樣「減少動態效果」才會關掉（`cx`、`cy` 這類屬性動畫不會被關）。CSS 動畫一樣要加進 `@media (prefers-reduced-motion: reduce)`。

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

## 絕對不要

- 不要 commit `.env`（Supabase 金鑰）、`.streamlit/secrets.toml`、`data/` 裡的資料、任何 `*service_account*.json`：裡面有 Google 服務帳號金鑰和隊員個資（`.gitignore` 已排除，改 `.gitignore` 時要小心）。
- repo 是**公開**的（AGPL-3.0）：程式碼、設定檔、測試裡不要出現隊員的真實姓名或任何個資；有名字的設定放 secrets。
- 不要改舊的資料庫 migration，只能在 `MIGRATIONS` 最後面新增。
- 表單欄位名稱、能力、權重寫在 `config/settings.toml`，不要寫死在程式裡。

## 已知的資料細節

- Google 試算表「資訊系足 (回覆)」，工作表「表單回覆 1」；有兩個欄位都叫 `Weak Foot`（左右腳、弱腳分數），讀取時第二個會自動改名 `Weak Foot 2`。
- 時間格式是「2026/9/29 下午 2:33:09」，`adapters/form.py` 的 `parse_timestamps` 會處理。
- 同一人重複填表只保留最新一筆。
- 第一個 `Weak Foot` 欄位是「哪一腳是弱腳」，自由填寫（左 / Left / 左腳 / Lesft…），`adapters/form.py` 的 `parse_side` 整理成 left / right；看不出來就是空字串。
- 畫面上暱稱一律另外用灰色小字或獨立的「暱稱」欄顯示，不要寫成「名字（暱稱）」。

## 賽程表的資料細節

- 系際聯賽賽程表：分頁「上學期賽程表」，標題列有 場次 / 輪次 / 日期 / 星期 / 時間 / 主場 / 比分 / 客場 / 主審 / 邊審 / 邊審 / 備註。
- 同一天第二場的日期是空白（合併儲存格）；年份常打錯，用「星期」欄修正；星期有時寫成注音「ㄧ」。
- 我們隊名是「資訊」（`[team] name`）；主審 / 邊審欄寫「資訊」= 我們要派人。

## v2 的規則

- 每張資料表都要開 RLS（`tests/test_v20.py` 會檢查）；權限規則改了要跑 `py -m backend.scripts.rls_check`。
- API 一律用 `db.as_user(conn, user_id)` 查詢，讓資料庫的 RLS 把關；`db.admin()` 只給匯入和建表用。
- 已執行過的 migration 不要改，新增下一號檔案（`0004_xxx.sql`）。
- 加入、兌換教練碼、認領這類「動作」寫成資料庫函式（`security definer` + `set search_path = public`），回傳 `{"status": ...}`，不要 `raise`（輸錯的紀錄才不會被 ROLLBACK）；後端在 `backend/accounts.py` 的 `STATUS` 把 status 翻成 HTTP 狀態碼。
- 新函式要從 `public, anon` 收回執行權限、只給 `authenticated`（`tests/test_v21.py` 會檢查）。
- 只給資料庫函式讀寫、沒有任何 RLS 規則的表（例如 `join_attempts`）要加進 `tests/test_v20.py` 的 `SECRET_TABLES`。
- Team ID 和教練碼的字母表去掉 0 / O、1 / I / L；Team ID 8 碼、教練碼 10 碼。

## v2.2 網站的規則

- 網站只能用 publishable key（`NEXT_PUBLIC_SUPABASE_*`），`web/` 裡不能出現 secret / service_role 金鑰（`tests/test_v22.py` 會檢查）。
- 資料庫一次最多回 1000 列、多的不會說：會一直變多的表（訊息、出席、能力表）用 `web/lib/pages.ts` 的 `everyRow` 讀，查詢要排序。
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

## v2.4 組隊的規則

- 排人演算法（加分扣分、位置適合度比對）寫在 `domain/`、`stats/lineup.py`（Python 版）和 `web/lib/lineup.ts`／`assignment.ts`（網站版），兩邊邏輯要一致；改規則後重新產生 `web/tests/fixtures/lineup_cases.json`（`py web/scripts/lineup_fixture.py`），讓 `web/tests/v24.test.ts` 能對照 Python 的答案驗證。加分扣分數字只能放 `config/settings.toml` 的 `[lineup]`，不要寫死。
- 分享連結只能透過 `get_shared_lineup` 這一個函式讀（唯一 grant 給 anon 的函式），回傳欄位要白名單（背號、位置、隊名、賽季、陣型、比賽對手和時間；球員名字**只有分享的人勾「顯示名字」**（`share_names`）才給），絕對不能有球員 id、能力分數、是誰排的；新加欄位要同時檢查 `tests/test_v24.py` 的白名單測試。
- 官方陣容（`kind='official'`）只有球隊管理員能存/刪；草稿（`kind='draft'`）只有自己能存/刪/分享，規則在 `save_lineup`／`delete_lineup`／`set_lineup_share` 裡，不要放寬 RLS。
- 球場座標系統：105×68 公尺，進攻方向朝右（x 大 = 進攻方向），SVG 的 y 軸是往下的，畫的時候要用 `W - y` 反過來。

## 版本交接規則

**版本和分支的名字只用數字**（Evan 2026-12-28）：`v3.3.1`，不要 `v3.3-ui`；做了什麼寫在說明裡。

**什麼時候寫交接說明（`docs/HANDOFF.md`，整份覆蓋）**
- 小版本完成：第二個數字變了（v2.3 → v2.4），上線、打好標籤之後。
- 階段切換（v2.x → v3.0）：一樣要寫，而且**更詳細**：整個階段的成果和沒做完的、資料庫全部的表和函式、下一階段要用的新工具和新環境、風險。
- 大的修補版（有新 migration、改政策、改權限、改很多畫面，例如 v2.2.1）：也要寫。
- 小的修 bug（只改幾行、沒動資料庫）：不用寫，在 commit 和 CLAUDE.md「下一步」記一行就好。

**每版上線都要**：在 `web/lib/updates.ts` 的 `UPDATES` 最上面加一段（版本號跟 GitHub 標籤一樣、用球員看得懂的話寫 2～5 條；小版本 `big: true` 會讓使用者下次打開網站跳出「有新功能」視窗，修補版 `big: false` 只亮小圓點）。

**交接說明要有**：開場指令和建議模型、專案目標、目前線上狀態、這一版的功能和檔案、測試結果、還沒驗收的、下一版的 SPEC 和計畫草稿、要先問使用者的決定、使用者的習慣、環境的坑。
寫完 commit、push，再告訴使用者：開一個新對話，貼上 HANDOFF.md 第 0 節的開場指令。

**模型**
- 助手不能切換自己的模型。開始一項工作前，如果它適合換模型，**先提醒使用者在 App 切換，等使用者說好再開工**：
  - 規劃、架構、資料庫和權限設計、難的 bug、寫交接說明 → Opus
  - 照確認過的計畫寫畫面、補測試、改文件、小修 → Sonnet
- 可以獨立完成的雜事交給子代理並指定便宜的模型：找檔案、讀大量文件、整理測試輸出 → Haiku；照清楚規格的小改動 → Sonnet。需要整段對話脈絡的工作（設計、除錯）留在主對話。

## v2.8 賽季的規則

- 一筆 `teams` = 一支球隊的一個賽季（**不拆 `seasons` 表**，原因在 SPEC F8）；同一支隊的各賽季共用 `lineage_id`，`prev_team_id` 記上一季，`archived_at` 有值 = 舊賽季（只能看）。
- 舊賽季唯讀由資料庫的 `season_guard` 觸發器統一擋，新增屬於球隊的資料表時要把它掛上去（`tests/test_v28.py` 的 GUARDED 清單會檢查）；網站只負責把按鈕收起來，不能只靠網站。資料庫擋下來的錯誤叫 `season_archived`，`api.ts` 翻成 `archived` 狀態。
- `players.prev_player_id` 只能由 `start_new_season` 設定（`app.new_season`）；跨賽季的資料只經過 `get_progress` / `get_team_progress`，不放寬 RLS。
- 出席率只在網站算（`attendance-rate.ts`），本人看自己的、球隊管理員看全隊；不要在別人的球員報告對一般球員顯示。
- 新賽季**不複製**能力表、比賽、練習、聊天室、陣容；名單和帳號自動帶過去。

## v2.9 意見回饋與日曆的規則

- 意見回饋就是 `contact_messages`（「聯絡我們」升級，**不要另開 feedback 表**）。改狀態、回覆只能用 `set_feedback_status` / `reply_feedback`（函式裡檢查 `is_admin`）；本人只能用 `mark_feedback_read`；這張表沒有直接 update 的權限，不要加回去。
- 回饋屬於使用者、不屬於球隊：不掛 `season_guard`。刪帳號靠外鍵 cascade 一起刪。
- 自動附的資訊只能是頁面路徑（不含 `?` 參數）、網站版本、粗略裝置（`lib/feedback.ts` 的 `deviceLabel`）；**不要存完整 User-Agent、IP、螢幕截圖**（要加的話先改隱私權政策）。
- Discord 只用 `DISCORD_WEBHOOK_URL`、只在 `app/api/contact/route.ts`；訊息一律 `allowed_mentions: { parse: [] }`。
- 右下角回饋按鈕（`FeedbackFab`，放在 `app/providers.tsx`）：正在輸入時要藏起來；新增「整頁輸入」的頁面時確認它不會擋到送出鍵。
- 瀏覽器提醒（`BrowserNoticePopup`，放在 `app/providers.tsx`）：只對手機／平板、不是 iOS Safari 時跳，每一種情況只跳一次（localStorage `fap.browserNoticeSeen`）；電腦不跳。
- 加到日曆只在瀏覽器產生 `.ics`（`lib/ics.ts`）：時間寫 UTC、每行 CRLF、超過 75 位元組折行；**不放 VALARM**，提醒通知等接 LINE 機器人再做。

## v2.10 資安的規則

- 報告在 `docs/SECURITY_REVIEW.md`；以後每版照最後一節「以後每一版要做的」檢查。
- **寫入一律經過 security definer 函式**（檢查身分、長度、次數）；不要再開放資料表直接 insert / update / delete。現在還開放直接寫的只有：本人改 `players` 的暱稱／位置／話、本人改 `profiles.display_name`、球隊管理員改 `teams`、`fixtures`、`duties`、`players`——這些表本身都有 check 上限（0014）。`ability_ratings` 只能用 `submit_self_rating`（`tests/test_v210.py` 會擋）。
- 加 check 上限到已經有資料的表時用 `NOT VALID`，並附一個只讀的檢查 SQL（像 `supabase/tests/v210_precheck.sql`）先給使用者跑。
- 新資料表要決定放不放進 `export_my_data`（`tests/test_v210.py` 的 `PERSONAL_TABLES` / `NOT_PERSONAL`）。
- `rls_test.sql` 最後有整個資料庫的總檢查（沒開 RLS、給 anon 的權限、definer 沒固定 `search_path`、anon 能呼叫的 definer 函式只能是 `get_shared_lineup`）：新增開放給 anon 的函式時要一起改那個白名單，並在報告寫理由。
- 跳轉網址一律經過 `lib/nav.ts` 的 `safeNext`（擋控制字元、用 URL 解析確認同一個網站）。
- 資安問題修好、上線**之後**才把細節寫進公開 repo（commit 訊息不寫怎麼攻擊）。

## v3 影片的規則

- **影片不經過網站和資料庫**：放球隊管理員自己的 Google Drive，在 Colab 跑 `analysis/run_job.py`；資料庫只存檔名、影片資訊、進度和品質結果。要改成上傳影片前先改隱私權政策。
- 品質規則在 `domain/video.py`（純 Python），門檻只放 `config/settings.toml` 的 `[video]`；OpenCV 只在 `infra/video/`。原因代碼三邊要一致：`domain/video.py` 的 `REASONS`、0015 `report_video_job` 的 `allowed`、`web/lib/video.ts` 的 `REASON_TEXT`（`tests/test_v30.py` 會檢查）。
- Colab 用**分析權杖**回報（`report_video_job`，不用登入）：權杖只存 sha256、7 天到期、做完就刪、只能改那一筆。給 anon 的函式只有 `get_shared_lineup`、`report_video_job` 兩個；要再加先在 `SECURITY_REVIEW.md` 寫理由。
- 網站給的「連線碼」= `pv_` 權杖（v3.0.1 起）；Supabase 網址和 publishable key 放 `config/settings.toml` 的 `[colab]`（公開的值，不是秘密）；舊的 JSON 連線碼也能用。筆記本只有一格，呼叫 `analysis/run_job.py` 的 `colab_main`（貼連線碼 → Drive 影片清單選 → 跑），用 `getpass` 讀連線碼，不寫在筆記本裡。筆記本進 repo 前清掉輸出（`test_v30.py` 會檢查）。
- Colab 只回報檔名（`Path.name`），不送資料夾路徑。產生新連線碼用 `renew_video_token`（舊的立刻失效，一筆工作只有一組權杖）。
- 網路上的比賽影片有版權：只在自己的 Drive 測，不進 repo、不放網站。
- **v3.1.2 小圖**：每個編號最多 3 張 64×106 JPEG（base64 存在 `video_track_thumbs`，不用 Storage）；只有 `can_manage` 讀得到、30 天後 RLS 看不到並由 `purge_video_thumbs` 刪；不進 `export_my_data`。網站顯示一律經過 `lib/video.ts` 的 `thumbSrc`（只收 `/9j/` 開頭）。要放大尺寸或給全隊看，先改隱私權政策。
- **v3.1.2 角色、切編號、re-ID**：`role` 只能是 player／keeper／other，三邊一致（`domain/roles.py` 的 `ROLES`、0020 的 check、`web/lib/video.ts` 的 `TrackRole`）。切編號只能經過 `split_video_track`。re-ID 指紋跟每格位置一樣**只存在使用者 Drive**，不進網站和資料庫；`infra/video/reid.py` 的層名不要改（權重對不上，`tests/test_v312_fix.py` 有 torch 時會檢查）。
- **v3.1 追蹤**：YOLO／ByteTrack 只在 `infra/video/tracker.py`（`ultralytics` 很大，函式裡才 import）；整理、分隊在 `domain/tracking.py`，門檻在 `[tracking]`。資料庫只存每個追蹤編號的摘要（`video_tracks`，最多 100 個、沒有畫面）；**每一格的位置不進資料庫**，存在使用者 Drive 的 `<影片>.tracks.csv`。`tracks_payload` 的欄位要跟 0017 `jsonb_to_recordset` 的欄位一樣（`tests/test_v31.py` 會檢查）。畫面位置白話 `screen_area` 有 Python 和 `web/lib/video.ts` 兩份，要一致。

- **v3.2 影片＋即時球場圖**：影片和 `.stitched.csv` 只在使用者的瀏覽器裡打開（`blob:`、File），**不上傳、每一格的位置不進資料庫**；要改成存在網站上，先問 Evan 並改隱私權政策。場地校正在 `web/lib/pitch.ts`（兩種鏡頭模型選比較準的，至少 6 點）、讀檔和位置在 `web/lib/livemap.ts`（純計算，`web/tests/v32.test.ts`）；畫面在 `components/match-map.tsx`、`pitch-points.tsx`、`live-pitch.tsx`。點的位置存在 localStorage `fap.pitch.<檔名>.<大小>`。球場座標 x 由左到右、y 從近邊線往遠邊線，畫圖用 `width - y`。CSP 的 `media-src` 只開 `'self' blob:`。鏡頭要固定不動才準。`sideRoles`：7 成以上時間在邊線 2 公尺內或場外 = 不是球員（球門線不算，守門員會站那裡），球場圖上變灰；球隊管理員按一下用既有的 `move_video_tracks(…, 'other')` 改，不自動改資料庫。主審在 `web/lib/referee.ts`（`findReferee`：每秒挑一個場內穿得跟兩隊都不一樣的人、前後接起來；`refereePlan`：哪些編號要切開）；門檻只用 118577 調過。用草地顏色修正球衣**來分隊、追蹤**試過、沒比較好，不要再加（數字在 `docs/PROGRESS.md`）；但選「哪一隊是我們」時**顯示的顏色**有用：`web/lib/shirt.ts` 在瀏覽器裡從小圖算（球衣 ÷ 腳邊草地），小圖過期就退回 `video_tracks.color` 的平均。
- **v3.2 在球場圖上寫名字**：計算在 `web/lib/naming.ts`（先問誰 `toName`、跳到哪一刻 `clearMoment`、同一人在兩個地方 `doubles`），畫面在 `components/who-is-this.tsx`。放大的畫面從本機影片即時畫在 canvas，**不存、不上傳**。
- **v3.2 重新編號 `infra/video/follow.py`（`[follow] on = true`）**：Kalman＋衣服顏色＋匈牙利，不用 GPU；`analysis/follow_eval.py` 打分數。2026-12-25 在 117093、128058 都贏才打開（三支平均 HOTA 44.6% → 51.7%、每場要修 7025 → 4167），這三支不能再當沒看過的考題；片段合併改用 `suggest()`（只出題、不再接，再接會變差）。
- **v3.3 球、守門員、傳球線**：Colab／雲端找球 `infra/video/ball.py`（亮點＋原始大小的 YOLO）→ 挑一條路線 `domain/ball.py`（門檻在 `[ball]`，`on = false` 就關掉；找球出錯不能讓整場分析停下來）。網站計算在 `web/lib/ball.ts`（拋物線推算高度、碰球；突然轉彎又沒人在旁邊 = 落地彈起來）、`web/lib/keeper.ts`（每一秒挑離球門最近、穿得跟兩隊不一樣的人）。高度是推算的，畫面上不要寫得像量到的。測試只收送用「測試連線」（`components/cloud-check.tsx`），不要為了測試一直跑雲端 GPU。
- **v3.3 影片分析頁 `/t/[teamId]/analyse`**：選比賽、自動開始的規則在 `web/lib/analyse.ts`（`startsAlone`：剛剛親手選的、影片已在 Drive、從來沒分析過才自己開始）；手機（螢幕短邊 < 600）只顯示進度。`MatchVideo` 只放這一頁，比賽頁用 `MatchVideoLink`。版面（影片＋球場圖同一個畫面）在 globals.css 的 `.live-wrap`（container query，`--ar`、`--pr`）。
- **v3.3 熱區圖**：計算 `web/lib/heatmap.ts`（每 0.5 秒一點、暈開 3.5 公尺、`findSides` 找進攻方向和換邊）、畫面 `web/components/heat-map.tsx`；只在瀏覽器裡算。要存到網站給球員看，先問 Evan 並改隱私權政策。
- **v3.3 位置和手動標的裁判**：計算在 `web/lib/match-roles.ts`（`findRoles` 看站在隊友的哪一邊、套 `config/formations.toml` 的陣型；`readMarks` 讀手動標的），畫面在 `match-map.tsx`。手動標的優先，只存在 localStorage `fap.roles.<影片 id>`；要讓其他球隊管理員也看得到，得存進資料庫（新的 migration），先問 Evan。
- **v3.3 圓圈用球衣顏色（Evan 2026-12-27）**：`web/lib/team-color.ts` 的 `teamPaints`（球衣 → 圓圈 `fill`、字 `ink`、線 `line`、邊 `edge`），球場圖、影片上的圈、傳球線、熱區圖都用它，不要再寫死藍、橘。球衣顏色由 `video-tracks.tsx` 算好，經 `match-video.tsx` 傳給 `MatchMap`；看不到球衣或兩隊太像就兩隊都用原本的藍、橘；主審平常白色，有一隊穿白就換黃或粉紅。
- **v3.3 被擋住的人**：網站 `web/lib/covered.ts`（`steady` 挑出被擋住的幾段、`spotAt` 走直線，`Dot.unseen`）；編號 `infra/video/follow.py` 的 `_covered`、`[follow] covered`（1.0 = 關掉）。編號這一半在 118577 比較好、另外兩場比較差，先關掉（`covered = 1.0`）；網站那一半（畫虛線圈）照用。
- **v3.3 省雲端時間**：`[tracking] people_every = 2` = 每 2 格才找一次人、球每格都找；`[follow] on` 時不跑 ByteTrack（它只會把框丟掉）。讀影片在另一條執行緒（`tracker.py` 的 `read_ahead`）、小圖一格一格讀，不要一次把整場的畫面放進記憶體。`.stitched.csv` 是精簡版（沒有 `emb`）。**合併到 main 前要在 117093、128058 贏 v3.2**（`analysis/follow_eval.py`，標準寫在檔案開頭）；2026-12-27 加上 `[follow] min_conf = 0.2`（v3.2 和 v3.3 的混合：隔一格看，但丟掉沒把握的框）後兩場都贏。先過 ByteTrack 再隔一格看很差，不要再試；差 2～3 個百分點以內可能只是運氣（換從第幾格開始就會差這麼多）。
- **v3.3 自己訓練的找球模型**：`infra/video/ball_net.py`、`ball.py` 的 `NetBallFinder`；`[ball] net` 填權重檔才會用，空的或找不到檔案就用原本的方法。第一版換球場（118577）就有一半認錯；第 2 輪（2026-12-26）加上「不動的不算」和網站的「場外沒有人碰的不算」之後才夠好。設定指到 Modal 的 `football-potato-models`，**有沒有打開看那裡有沒有 `ball_net.pt`**（放上去要 Evan 同意）。換設定或重練後要在 118577 看圖檢查，不能只看同一個球場的分數。打分數用 `analysis/ball_eval.py`（`--final` 的 8 段是期末考，調設定時不要看）。權重和教材不進 repo。
- **v3.3 從 Drive 直接看影片**：`web/lib/drive-video.ts`＋`web/public/drive-video-sw.js`（全站唯一的 service worker，只管 `/drive-video/`、範圍是整個網站（只寫 `/t/` 的話，從首頁點進來的分頁接不上）、不做離線、不存東西；接著播時同時先拿後面 8 段、每段 2 MB，只在記憶體：Google 一條線給的速度剛好跟影片差不多，一條一條拿會停在 0:09，不要改回去；權杖每次跟頁面要，不能記在裡面）。Drive 檔案靠 `appProperties` 分：影片只有 `potatoMatch`，結果另外有 `potatoKind = stitched`、`potatoVideo`、`potatoRun`（= `match_videos.id`），配對在 `lib/drive.ts` 的 `pairOf`。放不回 Drive 的結果由 `/api/analyse` 的 `collect` 拿回來（`infra/cloud/job.py`）。
- **v3.3 上傳前的同意（Evan 2026-12-26）**：上傳、開始分析（雲端和 Colab）前一定要勾 `components/consent-tick.tsx`（字在 `lib/drive.ts` 的 `CONSENT_TEXT`）。同意跟著影片：Drive 的 `appProperties.potatoConsent`（ISO 時間，`withConsent`／`markConsent`）；沒有的影片不能自動開始。`/api/analyse` 開始分析要 `consent: true`（`readBegin`），測試連線和 `collect` 不用。不要拿掉，改字要一起改隱私權政策和條款。
- **v3.3 雲端額度（0022、0023）**：網站管理員沒有每隊的限制（0023 的 `cloud_runs.by_admin`，不扣球隊額度），總開關和整個網站的上限還是要看。規則只在資料庫的 `start_cloud_job`（網站的 `quotaProblem` 只是先說），數字和總開關在 `cloud_settings` 那一列；用量在 `cloud_runs`（觸發器 `cloud_run_track` 跟著 `match_videos` 更新，沒有外鍵、不能從 `match_videos` 重算）。`/api/analyse` 不能改回 `create_video_job`（那個沒有額度，是給 Colab 用的）。上次用的 Google 帳號存在 `lib/drive-account.ts`，不要放進 `drive-client.ts`（那裡不准碰 localStorage，怕把權杖存進去）。
- **v3.3 先改畫面再存**：一按就該有反應的動作用 `useTeamView().optimistic(key, change, send)`（`lib/team.tsx`），`change` 寫在 `lib/optimistic.ts`（純計算、可以套用兩次結果一樣）；`send` 不是 `ok` 會自動還原，呼叫的地方要說明原因。已經確定的小修改用 `patch`，不要為了一個小地方 `reload()`。讀取中用 `components/skeleton.tsx`。聊天室 `getMessages` 分批讀：置頂、最近有回覆的舊貼文一定要在裡面。`TeamProvider` 在 `RequireLogin` 外面，自己檢查有沒有同意政策，不要拿掉。
- **v3.4 影片時間 ≠ 分析時間**：有些 mp4 開頭有空白，瀏覽器算進播放時間、OpenCV 不算。`match-map.tsx` 裡的 `time`、`length` 都是分析時間，跟 `<video>` 說話時一律用 `lib/film-time.ts` 換算，不要直接用 `el.currentTime`。
- **v3.4 一隊最多 11 個人**：`web/lib/squads.ts`（`findFlips` 編號中途跳到對手身上那幾秒換隊；`findExtras` 多出來的人變灰、問球隊管理員）。寫過名字、標過位置、按過「是球員」（`marks` 的 `PLAYER`）的不動；每個都像球員就不硬猜。只改畫面，不改資料庫。改門檻要拿 118577 的標準答案看「真的球員被改成不確定」有沒有變多。
- **v3.4 分隊**：`domain/stitching.py` 的 `_two_means` 用距離和中位數，不要改回平方和平均：顏色很特別的一個人（螢光黃裁判）會自己占掉一隊（118576）。`SHADE` = 亮度只算四分之一。
- **v3.4 場地線自動找**：`web/lib/find-pitch.ts`（白線＋試鏡頭位置，不用訓練、只在瀏覽器裡算），第一次打開影片會自己找；算出來都要可以拖點修正，沒把握就請人點。有標好的點時用 `web/scripts/pitch_check.ts` 算差幾公尺。格線（`pitch.ts` 的 `gridMarks`）對齊禁區、球門區的線，不是每 10 公尺。
- **v3.4 球停在原地**：不見的球 30 秒內在 2.5 公尺內再出現，就當成一直在那裡（`ball.ts` 的 `how: "stay"`，畫空心虛線）；有人拿著球走遠了不算。
- **v3.4 讀球衣號碼（Evan 2026-12-29）**：分析時 `infra/video/numbers.py` 讀框高 60 像素以上的人（`[tracking] numbers`），每格的猜測寫在 `.stitched.csv` 的 `num`（只在 Drive，不進資料庫）；網站 `web/lib/shirt-number.ts` 把好幾格合起來，畫面上還沒對應的人先寫背號（`trackName`、`shirtNumbers`：「#25（編號 36）」），問「這是誰」時先建議一個人，**只是建議，按了才算**，不自動對應、不拿來接編號。模型 `numbers.pt` 只用畫出來的假球衣訓練（`analysis/train_numbers.py`），所以可以進 repo；118577 是考題，不要拿來訓練。舊的結果用 `analysis/read_numbers.py` 補。
- **v3.4 問球隊管理員就回到影片上（Evan 2026-12-29）**：問「這是誰」「是不是同一個人」一律經過 `match-map.tsx` 的 `showAt`（跳到那一刻、暫停、那個人圈起來、其他變暗、捲回影片），答案在影片旁邊的 `.ask-slot` 按；清單的題目用 portal 搬過去（`video-tracks.tsx` 的 `start`、`Look`），答完自動下一題。新的問題也要這樣做，不要叫人自己去找時間。
- **v3.4 高球的頭尾可以在人身上**：凌空踢、胸口停球時，球不在地上，直接投影到地上會差好幾公尺（118577 的 1:57 差 9 公尺）。`ball.ts` 的 `tipsAt` 用旁邊那個人的距離算（離地 0.4–1.6 公尺；頭球先不算）；兩個高球中間彈一下也當成在空中。
- **v3.4 球在空中不見**（Evan 2026-12-29）：`web/lib/ball.ts` 的 `SKY` 秒內、前後旁邊都沒有人、合起來是同一條拋物線才接，畫虛線（`how: "guess"`），不要當成看到的。
- **v3.4 高球從落地點接到落地點（Evan 2026-12-29）**：`web/lib/ball.ts` 的 `arcOf`：頭尾都在地上（位置準），中間照拋物線飛，只算最高幾公尺；視線對得上、飛的時間跟高度合得起來才算。畫面上有人擋在前面、切成好幾段、一截沒看到都沒關係。先找這種，剩下的才用 `fit`。
- **v3.4 3D 球場圖（Evan 2026-12-29）**：按「3D」把同一張 `LivePitch` 放斜（`sky` 有值 = 3D，globals.css 的 `.map-sheet`），球照推算的高度浮起來、地上有影子；不要另外畫一個球場。不要再轉角度（Evan 12-29 試過，要原本的）；斜的角度改了，`.sky-dot`、`.sky-ball` 轉回來的角度要一起改。
- **v3.4 很暗的影片先調亮**（Evan 2026-12-29 同意）：品質檢查說 `dark` 才用 `infra/video/quality.py` 的 `bright`（`run_job.py` 的 `fix`）。正常的影片不要調，球會少看到。用故意弄暗的影片量的，還沒用真的晚上比賽試過。
- **v3.4 誰在控球、一群人搶球（Evan 2026-12-29）**：控球 = `lib/ball.ts` 的 `holds`、`holdAt`（看「球場上」離腳幾公尺，不看畫面重疊；至少 0.5 秒），畫重要顏色的圈、球疊在他圓圈下面從前面露出來，猜的畫虛線。搶球 = `lib/scrum.ts`（球旁邊 4 公尺內至少 3 個人、兩隊都有；出界不算），圈裡的人在圖上推開、特寫下面寫是誰。不知道球在哪就不說在搶。
- **v3.4 側邊欄收成一排圖示（Evan 2026-12-29）**：`shell.tsx` 的 `SideRail`，平常露出 72px，滑鼠移上去或手指點一下就滑出來、蓋在頁面上；用 `clip-path`，頁面不會動。側邊欄加東西時，文字要包在 `span` 裡（收起來會藏）。手機照舊用抽屜。影片分析頁用比較寬的 `.main.wide`。
- **v3.4 2D 和 3D 是同一張球場圖慢慢放斜**（`.map-sheet` → `.map-sheet.up`，1 秒），不要改回換一張圖。
- **v3.4 點一個人（Evan 2026-12-29）**：球場圖上選到的人放大、畫出他最近 5 秒跑過的線，其他人變暗、半透明（`live-pitch.tsx` 的 `dim`、`run`）。軌跡一律經過 `livemap.ts` 的 `recent`（固定時間取樣，播放時不抖）和 `smoothLine`，用曲線畫。
- **v3.4 球用重要顏色（Evan 2026-12-29）**：影片分析的球外框、軌跡用 `--acc`（球本身還是白的），軌跡越舊越淡（`live-pitch.tsx` 的 `FadingTrail`，影片和球場圖共用）；登入、首頁的動畫（`soft`）維持白色。
- **v3.4 疊在一起時不學長相**：`[follow] mixed = 0.05`（`infra/video/follow.py`）。試過沒有比較好、不要再試：重疊後切開重新配對、重疊時完全不看衣服顏色、把框放大再比（數字在 `docs/PROGRESS.md` 12-29）。
- **v3.4 測試工具**：`analysis/local_run.py`（自己電腦跑整場，不碰網站）、`web/scripts/squad_check.ts`、`analysis/light_test.py`（調亮度、對比有沒有比較好，只是測試）、`analysis/shirt_table.py`（每個編號的球衣顏色）。
- **v3.4 球換方向時漏看幾格（Evan 2026-12-29）**：`lib/ball.ts` 的 `findBends`：前面的線往前延長、後面的線往回延長，在碰頭的地方轉彎（0.13～1.5 秒、只看地上的球）。碰頭的地方 2 公尺內要有人、需要的球速要跟看到的差不多，不然不猜；放寬「要有人」會變差（數字在 `docs/PROGRESS.md` 12-29）。
- **v3.4 疊在一起的人怎麼點（Evan 2026-12-29）**：球場圖上第一下把那一疊攤開（`lib/scrum.ts` 的 `stackOf`、`fanOut`，白線連回真正的位置），第二下才選人；點空的地方收回去。
- **v3.4 影片分析的版面（Evan 2026-12-29）**：左邊影片、右上球場圖、右下兩格特寫，中間有 `Divider`。全景影片太扁，放進 16:9 的框（`.screen`），框裡只看得到一段，自己跟著比賽左右移（`lib/follow-cam.ts`，用整場的位置先算好，前後 2 秒平均）；可以拖、滑、拉下面的橫條看別的地方，按「跟著比賽」才回來。點場地時還是看整張全景。影片留在頁面裡，側邊欄和下面的清單都要看得到；按放大才蓋滿視窗（`.live-wrap.full`），不要自己蓋滿、不用瀏覽器的全螢幕（Evan 2026-12-29）。影片、球場圖、特寫三個框的大小**只看視窗多大，播放時不能變**（提醒蓋在特寫下緣、選單在下面一整排，都不動框）。特寫 `CloseView`（`components/film-tools.tsx`）：字寫在畫面下面、固定留兩行，不蓋在畫面上；第一格永遠看球（搶球也在這格），第二格看放大鏡或點到的人、都沒有就看最近控球的人；手機只有一格，點了人就看他。擠在一起的人（`scrum.ts` 的 `packed`）圓圈裡不寫位置，搶球圈裡的照寫。選項全部收在選單（`match-map.tsx` 的 `beside`），按了才打開；AI 沒把握的提醒不要再蓋在影片上；看不到球時不要用直線慢慢滑（`ballAt` 的 `near`）。球不見時從前後兩頭往中間追（`[ball] chase = 0.2`，`domain/ball.py` 第 7 步，Evan 的點子），不追到人的頭上；之後再沿著帶球的人和兩頭之間的路線找一次（`lane = 0.05`，第 8 步，也是 Evan 的點子）；放大再找、放寬到 0.1、照滾的路線找、從腳邊找傳球都沒比較好，不要再試（數字在 `docs/PROGRESS.md` 12-29）。
- **v3.4 比賽暫停（Evan 2026-12-29）**：`web/lib/stoppage.ts` 的 `findStops`（全部的人幾乎停下來 12 秒以上；或看到球在場外，到球回來或邊線有人拿好球為止）。這些時間不算進熱區圖、猜位置、控球、搶球、傳球線、提醒，播放時跳過；球場圖上面寫「比賽暫停」（球出界會寫出來）；按「跳過暫停」關掉就全部照算。只在瀏覽器裡算，雲端還是分析整支影片。寧可漏掉，不要把正在踢的時間當暫停。
- **v3.3 雲端分析（2026-12-28 上線）**：流程在 `infra/cloud/job.py`（不 import modal，可以本機測）、`drive.py`（Drive 下載／存回）、`service.py`（Modal）；網站伺服器 `web/app/api/analyse/route.ts`、格式檢查 `web/lib/cloud.ts`。`MODAL_*` 只能在這個 route 用、不能加 `NEXT_PUBLIC_`；Google 權杖只經過、不存、不寫進紀錄；錯誤訊息和紀錄不放檔名。`run_job.run` 的 `budget` = 最多跑幾秒。Vercel 沒有 `MODAL_*` 和 `NEXT_PUBLIC_GOOGLE_CLIENT_ID` 時，網站不顯示上傳；要關掉功能就拿掉它們，或把 `cloud_settings.enabled` 改成 false。

## 下一步（2026-12-28）

- **v3.4.1（小修，2026-12-29 上線）**：球的路線有兩個高球接不起來時 `readBall` 會當掉、影片分析頁打不開。沒有 migration。使用者要打標籤 `v3.4.1`。

- **v3.4 已上線（2026-12-29 合併到 main，沒有 migration，下一個還是 0024）**：影片分析看得更清楚。上線時重新部署了 Modal。使用者要打標籤 `v3.4`。下一版 v3.5（事件偵測）和還沒收尾的在 `docs/HANDOFF.md` 第 5 節。

- **v3.3 已上線（2026-12-28 合併到 main @ `95e8a28`）**：雲端 GPU 分析、球／守門員／傳球線／熱區圖、新外觀（`v3.3.1`）、忘記密碼（`v3.3.2`）、左右位置分開。0022、0023 已在 Supabase 執行，**下一個 migration 是 0024**；`POLICY_VERSION = 2026-12-28`（大家要重新同意）。使用者要打標籤 `v3.3`。Google 同意畫面（正式版）、Vercel 雲端分析的 4 個設定、機器人檢查和寄信都在 12-28 設定好；正式網站的「測試連線」也通過，第一支真的分析（132831）也跑完了。還沒用真的 iPhone 試過。下一版 v3.4 = 對時間、球衣顏色、分隊、球場圖介面、在人堆裡找球（計畫，等 Evan 同意；事件偵測改成 v3.5），見 `docs/HANDOFF.md`。之後再做：自己上傳照片（要儲存空間、migration、改政策）、進球者（migration）。
- v3.2.2（小修）：已上線（2026-12-27）。瀏覽器分頁圖示換成馬鈴薯足球 `web/app/icon.png`，沒有 migration。
- **v3.2 已上線（2026-12-26 合併到 main，沒有 migration，下一個還是 0022）**：影片＋即時球場圖、球場圖上寫名字、主審和邊審、選隊伍的球衣顏色、新的編號方法（三支平均 HOTA 51.7%、每場要修約 4,167 次、偵測率 89.8%）。使用者要打標籤 `v3.2`。**下一版 v3.3：在網站上傳影片、用雲端 GPU 分析**（`v3.3` 分支進行中，使用者 12-25 選的；SPEC 原本的 v3.3 事件偵測往後排），見 `docs/HANDOFF.md`。之後：全隊熱區圖。

- **v3.1.2 已上線（2026-12-25 合併到 main）**：人像小圖、哪一隊是我們、猜誰不是球員、切編號、分隊鎖。0019～0021 已在 Supabase 執行、rls_test RLS OK；`POLICY_VERSION = 2026-12-24`。使用者要打標籤 `v3.1.2`。下一個 migration 是 0022。接下來：v3.1.3（分支做好、沒合併：斷線接著跑、不用 GPU 重算編號）→ v3.2。追蹤成績以三支片段平均為準（HOTA 約 43%、每場要修約 7,300 次），見 `docs/HANDOFF.md`（v3.2 換編號方法後約 52%、4,200 次）。

- **v3.1.2 追加：哪一隊是我們（Evan 2026-12-25 的點子，選「先放進 v3.1.2 再合併」）**：網站只有我們的球員，對手永遠對應不到。球隊管理員每支影片選一次（`match_videos.our_side`：A／B／unsure／還沒選），對手收起來、不算「還沒對應」、兩個都是對手的問題不問（`web/lib/video.ts` 的 `isOpponent`）。A、B 是每次分析各自編的，重新分析要重選。AI 分錯隊用 `move_video_tracks` 移。**0021 要先在 Supabase 執行，網站才讀得到影片**。
- **v3.1.2 追加（同一分支，Evan「全部都做」）**：`domain/roles.py` 猜誰不是球員（門檻 `[roles]`，網站另外列「可能不是場上球員」）；0020 `split_video_track`（放大小圖切編號，小圖照時間分過去；Drive 的 CSV 不改，看 `split_from`／`split_at`）；re-ID `infra/video/reid.py`（每秒一格、512 bytes 存在 `.tracks.csv` 的 `emb`，`[tracking] reid_fps`、`[stitching] w_reid`；**還沒用真的權重跑過**，用 `analysis/stitch_eval.py --reid` 調）。v3.2 的 migration 變 0022（0021 是下面的「哪一隊是我們」）。
- **v3.1.2 修正（同一分支）：分隊鎖＋跑動方向**：`domain/stitching.py` 的 `team_labels`（上衣只看色調、加權 2-means）、`team_run` 連續 8 格換隊就切、兩隊不接、`w_turn` 掉頭成本、速度用 1 秒最小平方法；`overlap_s` 緩衝區（Evan 的點子）實測略差預設 0；小圖用 `snapshots.main_team` 只挑主要隊伍。118577：要修 5671 → 4793、HOTA 41 → 46%。
- **v3.1.2 人像小圖。** 使用者 2026-12-24 選「放在網站上」，四個決定：64×106、只給球隊管理員、30 天自動刪除、不放進下載資料；`POLICY_VERSION = 2026-12-24`（大家要重新同意）。發現：看小圖會看到有些編號前後是不同的人（合併或 ByteTrack 換人），之後可能要做「把一個編號從某秒切開」。

- **v3.0 已上線（2026-12-22 合併到 main）。** 0015 早就在 Supabase 執行過，rls_test RLS OK；Colab 用 SoccerTrack v2 的 4 分鐘片段跑通（4096×1080 · 25 fps → 品質合格，網站即時更新）。合併前補了：解析度／幀率／長度不合格直接拒絕、處理中超過 10 分鐘沒回報顯示「可能斷線」、比賽頁直接顯示完整連線碼。**還沒驗收**：不合格影片（720p、很暗）會被拒絕、`evan` 看不到建立表單、同一場建兩次、還沒踢的比賽沒有影片分析；糊／晃／場地線門檻只用一支影片測過。使用者要打標籤 `v3.0`。
- **v3.1 球員辨識與追蹤：已上線（2026-12-24 合併到 main）**；0017 已在 Supabase 執行、rls_test RLS OK；Colab T4 實跑成功（4 分鐘 4K 全景約 4 分鐘），對應球員重新整理還在。SoccerTrack 118577 打分數：預設 2560＋`config/bytetrack_potato.yaml`＋每秒 10 格，偵測率 93%，但編號切換很多（每 10 分鐘約 820 次、每人約 3.6 個編號／分鐘）→ v3.1.1 追蹤片段合併（`v3.1.1` 分支，另一個討論串）。使用者決定政策不升版本、`video_tracks` 不放進下載資料（等 v3.2）。使用者要打標籤 `v3.1`。下一版 v3.2 場地 4 點校正、跑動距離、熱區圖。
- **v3.1.1 追蹤片段合併＋網站修正工具：已上線（2026-12-24 合併到 main）**；0018 已在 Supabase 執行、rls_test RLS OK；Colab 實跑 118577 → 317 段接成 89 個編號、列出 55 個、2 題；網站驗收（勾選一次對應、回答提示、一般球員只能看、手機 360／390）通過。使用者要打標籤 `v3.1.1`。還沒決定：沒對應球員的小圖（放使用者 Drive 的對照圖 或 網站）。 `domain/stitching.py`（切段、接段、消去法）、`stats/benchmark.py`（標準成績單：HOTA、IDF1、每場要修幾次、速度）、`analysis/stitch_eval.py`（同一份 .tracks.csv 合併前後打分數，不用 GPU）。SoccerTrack 答案格號從 0 開始，`read_mot` 會 +1（之前差 1 格）。118577 實測：每場要修 6301 → 5580（加了長相 look：`infra/video/tracker.py` 的 `look`，舊檔用 `analysis/add_looks.py` 補）；就算接法完全正確，現在的片段最好也只到約 520（進出人群、旁邊有編號出現消失時切開的話）。只用位置＋顏色接，最好的猜法 95% 對，不夠。下一步：加 re-ID「長相」特徵（研究報告的 GTA 方法），再打開 `crowd`／`event` 切段。 **網站修正工具（使用者選「不放截圖」）：** 接不確定的地方不硬接，變成提示（`StitchResult.hints`，`adapters/video.py` 的 `hints_payload`）；0018 `video_track_hints`、`report_video_job` 多 `p_hints`、`assign_video_tracks`（一次多個）、`answer_video_hint`；比賽頁 `components/video-tracks.tsx` 依球員分組、勾選一次對應、回答提示（計算在 `lib/video.ts`）。上線步驟 `docs/V3_1_1_SETUP.md`。
- **v3.0.1 讓球隊管理員更好用：已上線（2026-12-24 合併到 main）**，0016 已在 Supabase 執行、rls_test RLS OK，Colab 一格筆記本＋選影片＋回報真檔名驗收通過。使用者要打標籤 `v3.0.1`。之後想做：網站用 Google Picker 選／上傳 Drive 影片（檢查副檔名＋檔頭 `ftyp`＋大小），Colab 只要貼連線碼（使用者 2026-12-24 提出，建議 v3.1 之後）。

- **v3.0 影片分析排隊＋品質檢查＋Colab：做好在 `v3.0` 分支，還沒上線。** 0015 還沒在 Supabase 執行；照 `docs/V3_0_SETUP.md` 驗收（含用網路影片校正品質門檻）。使用者 2026-10-29 的決定：權杖給 Colab（第二個 anon 函式）、網路影片自己放 Drive、轉播影片照規格標「可信度低」、進度 = 秒數 ÷ 總長、政策只補文字不升版本。下一版 v3.1 YOLO＋ByteTrack。


- **v2 完成，下一版 v3.0（影片分析排隊、品質檢查）。** v2.11 視覺改版已上線（main @ `1a9819b`），標籤 `v2.11` 還沒打。v2 → v3 交接說明在 `docs/HANDOFF.md`（含資料庫全貌、v3 新工具、風險）。使用者決定：影片不經過網站、在 Google Colab 跑（使用者筆電沒有 NVIDIA 顯卡），其他隊的球隊管理員用自己的帳號跑同一份筆記本；先用網路比賽影片測；期限學期末。首頁轉播動畫做成 v2.11.1（另一個討論串）。多語系、左右邊位置分開存往後排。

- **v2.10 完整資安檢查：已上線（main @ `0cfbf1f`，0014 已執行，rls_test RLS OK）。** 報告 `docs/SECURITY_REVIEW.md`（沒有高風險；中風險 2 個、低風險 11 個，該修的都修了）；第二輪用 Trail of Bits 的 differential-review／insecure-defaults／sharp-edges 檢查清單。Supabase Auth：Email 確認開、密碼最短 8、擋外洩密碼開。還沒做：使用者清空 Streamlit secrets、停用 Google 服務帳號金鑰（`V2_10_SETUP.md` 第 6 節）、打標籤 `v2.10`。交接說明在 `docs/HANDOFF.md`（v2.10 → v2.11）。
- **下一版 v2.11（v2 最後一版）：視覺改版**（SPEC 版本表），適合 Sonnet；上線後是階段切換（v2 → v3），交接說明要寫得更詳細。多語系往後變 v2.12。

- **v2.9 意見回饋、加到日曆、舊網站退役：已上線（main @ `6341553`，標籤 `v2.9`，0013 已執行）。** 最後追加：不是 iOS Safari 的手機／平板跳一次瀏覽器提醒（`lib/browser-notice.ts`、`components/browser-notice.tsx`）。使用者手機驗收、關 Google 表單、貼加入訊息到隊群組還沒回報。還沒決定：Android「加到 Google 日曆」按鈕。交接說明在 `docs/HANDOFF.md`（v2.9 → v2.10）。
- （2026-10-13 的計畫：v2.10 拆成資安 v2.10、視覺 v2.11，2026-10-14 決定。）

- **v2.8 賽季進步追蹤與出席率：已上線（main @ `0fc3c28`，標籤 `v2.8`，0012 已執行）。** `POLICY_VERSION = 2026-10-13`，大家下次登入要重新同意。iPad 寬度還沒驗收。交接說明在 `docs/HANDOFF.md`（v2.8 → v2.9）。
- v2.7.1 的標籤已重打在 main（`c18a8b0`）。

- v2.2 / v2.2.1：已上線（見 `docs/V2_2_1_SETUP.md` 的剩餘事項：Google 登入正式版、v2.2.1 標籤）。
- v2.3：已上線（main，從來沒打過 GitHub 標籤，不影響功能，有空再補）。還沒用真實資料測過：兩位球員比較的變形動畫、隊友看別人的生涯、兩個時間點比較。
- v2.4 組隊（F3）：**已上線（main，標籤 `v2.4.1`）**。
- v2.5 比賽列表＋出賽登記（F7）、v2.6 隊伍聊天室（F6）：**已上線**（標籤 `v2.5`、`v2.6`）。
- **v2.6.1 名單管理（SPEC F6.1）：已上線（main @ `d9a93ac`），0010 已在 Supabase 執行。** 標籤 `v2.6.1` 已打。一般球員兌換管理員碼的畫面還沒親眼驗收。交接說明在 `docs/HANDOFF.md`（v2.6.2 → v2.7）。
- v2.6.2（小修）：**已上線**（main @ `40b996b`）。網站管理員在自己不是球隊管理員的隊伍（例如被取消過），管理專區最下面也看得到「輸入管理員碼」。
- **v2.7 練習行事曆與出席（F11）：已上線**（main @ `2cce416`，標籤 `v2.7`，0011 已執行）。上線步驟 `docs/V2_7_SETUP.md`。
- **v2.7.1（返回鍵、更新紀錄、放棄修改確認）：已上線**（main @ `9d67c2c`，沒有 migration）。更新紀錄頁 `/updates`（`lib/updates.ts`、`components/updates.tsx`）；返回鍵與離開保護都在 `components/back-button.tsx`：`BackButton`（子頁）、`PanelBack`＋`useDirty`＋`useLeave`（編輯面板）、`useLeaveGuard`（整頁：站內連結和重新整理）、`useGuardedAction`（組隊換陣容）。**標籤 `v2.7.1` 打錯在 `2cce416`，要刪掉重打在 main。** 交接說明在 `docs/HANDOFF.md`（v2.7.1 → v2.8）。
- 沙盒連不到 npm registry（`npm install` 403）、也沒有 `pandas`；但有 PostgreSQL 16（`service postgresql start`，照 `local_shim.sql` → migrations → `rls_test.sql` 的順序用 `psql` 跑）和全域 `tsc`（沒有 React 型別，只能粗略檢查）。真實瀏覽器測試可以用 Claude in Chrome 操作使用者的 `localhost:3000`（`device_bash` 是獨立 VM、不是使用者電腦）。
- **視覺改版放在 v2 最後一版（v2.10，2026-10-12 決定）**，內容見 `docs/SPEC.md` 版本表。示範稿（Logo、A/B/C 三種風格）在使用者的 Design 畫布「Potato 視覺改版示範」；使用者選 C 戰情室、Logo 用 Kaushan Script 版。新 Logo 的球是使用者用 Gemini 生成的圖，改版時再請使用者提供原檔。v2.10 也要做**完整資安檢查**（範圍見 SPEC 版本表），結果寫成 `docs/SECURITY_REVIEW.md`；這項適合 Opus。
- 版本順序（2026-10-08 調整）：**v2.7 練習行事曆與出席（F11）＋ AI 匯入練習**（網站不串 AI：網站產生給 AI 的指令 → 使用者貼給自己的 AI → AI 回固定格式 → 貼回網站解析、預覽、確認）；v2.8 賽季進步追蹤（F8）；v2.9 意見回饋、全隊上線、舊網站退役；之後語言設定（多語系）。
- 使用者問過「球場上能不能自由擺放（不限定 11 個位置框）」，討論後決定 v2.4.1 先不做，先維持「拖到固定位置框互換」。有空可以再提出來討論要不要做。

- 使用者之後會裝插畫風格的外掛，再加入手繪 / 人性化的視覺元素。
- 之後：依 `docs/PROJECT_PLAN.md` 的開發順序做影片分析（Video translate 放 `adapters/video.py`，OpenCV/YOLO 放 `infra/video/`）。
