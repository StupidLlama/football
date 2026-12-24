# 資料夾與檔案說明

> 從 `CLAUDE.md` 搬來。新增或搬動檔案時更新這份。

```
app.py                     入口：頁面導覽、隊伍密碼（網站名稱 Football Analysis Potato 🥔）；v2.9 起 [site] moved_to 有值就只顯示搬家公告
domain/                    Core：models.py、rating.py、positions.py、foot.py（慣用腳）、formations.py（陣型）、performance.py（表現評分權重）、fixture.py（聯賽比賽、裁判任務）、video.py（v3.0 影片品質規則）、tracking.py（v3.1 追蹤編號整理、球衣顏色分隊）
stats/                     Inner shell：player.py、team.py、match.py、ranking.py（排行榜）、lineup.py + assignment.py（自動排人）、schedule.py（戰績、裁判任務）、referee.py（抽裁判，Picker 可替換）、tracking_eval.py（v3.1 追蹤準確度：偵測率、編號切換）
adapters/                  Translate shell：form.py（表單翻譯）、repository.py（資料庫讀寫）、schedule.py（系際聯賽賽程表 → Fixture，修年份、合併儲存格）、video.py（品質結果 → report_video_job 參數、進度）
infra/config.py            讀 config/*.toml → RatingRules、FormSpec、陣型、表現評分規則、影片門檻 [video]
infra/video/               v3.0 OpenCV：quality.py（讀影片資訊、取樣量模糊／亮度／晃動／場地線）；v3.1 tracker.py（Ultralytics YOLO＋ByteTrack、球衣顏色、每格結果 CSV）
infra/db.py                SQLite 連線；MIGRATIONS 只能往後加
infra/sources.py           Google 試算表（有 secrets 時）/ data/team.xlsx
infra/pipeline.py          組裝：來源 → 翻譯 → 資料庫
infra/schedule.py          賽程來源（Google 試算表 / data/schedule.xlsx）、裁判名單存檔（DutyStore 可替換）
infra/coach.py             教練檢查（v1 密碼，v2 換帳號）
infra/charts/              style.py 深色配色、radar.py（Plotly 雷達圖，圖例由網頁畫）、bars.py、pitch.py、lineup.py（陣容球場圖＋下載 PNG）、feet.py（雙腳 SVG）
infra/ui/                  theme.py（CSS、圖例）、common.py（共用）、pages/（home 首頁、overview 能力總覽、player、compare、leaderboard、lineup、matches、coach 教練專區）
web/                       v2.2 Next.js 網站（Tools shell，TypeScript）：瀏覽器直接連 Supabase（supabase-js），動作呼叫資料庫函式
  app/                     頁面：首頁、login、join、teams（選球隊）、settings、t/[teamId]/（我的、home、players、players/[playerId]、form 能力表、claim、coach 管理專區、lineup/matches/practice 即將推出）；v2.2.1：consent（同意頁）、privacy、terms、contact、api/contact/route.ts（伺服器端，轉發到 Discord）；v2.9：feedback（我的回饋、回饋管理）
  components/              共用元件：ui.tsx（雷達圖＋滑鼠移上去顯示分數、標籤、KPI、提示訊息、頁尾）、anim.tsx（useTween、AnimatedNumber：圖表動畫，尊重「減少動態效果」）、line-chart.tsx（生涯趨勢折線圖）、career.tsx（球員報告的生涯分頁）、shell.tsx（側邊欄）、feedback.tsx（v2.9 右下角回饋按鈕、回饋表單、側邊欄數字）、add-to-calendar.tsx（.ics 下載）、guard.tsx（RequireLogin：要登入＋同意最新政策）、doc.tsx（政策頁版面）、position-picker.tsx…
  lib/                     calendar.ts、practices.ts、practice-import.ts（v2.7 練習月曆、固定練習展開、AI 匯入的指令與解析）、rating.ts（= domain/rating.py 的 TS 版，純計算）、teamview.ts、todos.ts、positions.ts、career.ts（生涯時間線）、compare.ts（同位置平均、進步退步）、anim.ts（緩動、插值）、roster.ts（名單檢查：背號、隊長不重複）、progress.ts（v2.8 賽季進步：每季取最後一份、進退步、全隊排行）、attendance-rate.ts（出席率：比賽／練習分開，請假不算分母，沒回覆算沒到）、seasons.ts（同一個 lineage 的賽季分組）、feedback.ts（v2.9 裝置名稱、回饋狀態、未讀回覆）、ics.ts（v2.9 加到日曆）、browser-notice.ts（v2.9 不是 iOS Safari 時的提醒）（純計算）；api.ts（所有 Supabase 查詢與 rpc）、policies.ts（POLICY_VERSION、網站管理員、資料存放地區）、status.ts（狀態訊息，跟 backend/accounts.py 一樣）、auth.tsx、team.tsx
  lib/config.json          由 config/settings.toml 產生：py web/scripts/sync_config.py（不要手改）
  tests/                   node --test 的計算測試（npm test）
backend/                   v2 後端（Tools shell）：main.py（FastAPI）、accounts.py（v2.1 帳號 API：加入、教練碼、認領、教練管理）、db.py（as_user = 用使用者身分查詢，RLS 生效）、auth.py（驗證 Supabase JWT）、importer.py（v1 資料匯入）、scripts/（migrate、rls_check）；v2.2 起網站不經過這個 API
supabase/migrations/       v2 資料表與 RLS 的 SQL，編號只能往後加（0017_tracks.sql：v3.1 追蹤編號 video_tracks、report_video_job 多 p_tracks、assign_video_track；0016_video_ux.sql：v3.0.1 不用填檔名、回報真檔名 p_file_name、renew_video_token；0015_video.sql：v3.0 影片分析 match_videos、權杖 video_tokens、create / cancel / report_video_job；0014_security.sql：v2.10 資安修補（能力表只能用函式寫、資料表字數上限、下載資料補齊）；0013_feedback.sql：聯絡我們升級成意見回饋、set_feedback_status / reply_feedback / mark_feedback_read；0012_seasons.sql：賽季系列 lineage_id、開新賽季 start_new_season、舊賽季唯讀 season_guard、進步資料 get_progress；0010_roster.sql：球隊管理員新增球員、改姓名／背號／隊長；0004_web.sql：網站用的資料表權限、submit_self_rating；0005_privacy.sql：同意紀錄、刪除帳號、下載資料、聯絡訊息；0006_career.sql：生涯開關 career_shared、set_career_shared、get_career）；supabase/tests/ 是權限測試
config/settings.toml       能力分類、表單欄位、位置適合度權重、回饋網址
config/formations.toml     11 人制、8 人制陣型（位置、座標）
config/performance.toml    比賽表現評分的維度與各位置權重（v4 才用）
analysis/                  v3.0 run_job.py（Colab 跑品質檢查＋v3.1 追蹤、回報網站）、eval_tracking.py（v3.1 跟 MOT 標準答案打分數）、potato_v3.ipynb（Colab 筆記本，進 repo 前清掉輸出）＋ import_match_csv.py
tests/                     test_architecture.py（分層規則）、test_layers.py、test_lineup_ranking.py、test_v13.py、test_v14.py、test_v20.py、test_v21.py、test_v22.py（網站和資料庫對得起來）、test_v221.py（政策、同意、刪帳號、安全標頭）、test_v23.py（生涯、雷達切換、同位置比較、動畫）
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
docs/SECURITY.md           金鑰保管、換金鑰、個資外洩處理順序
docs/SECURITY_REVIEW.md    v2.10 資安檢查報告（OWASP 對照、分級、修了什麼、以後每版要做的）
docs/HANDOFF.md            交接說明：上一版做了什麼、下一版要做什麼、環境的坑（新工作階段先讀它）
```
