# 版本歷史與以前的決定

> 從 `CLAUDE.md`「下一步」搬來的舊紀錄，照當時寫的原文保留，新的在上面。**狀態可能已經過時**（例如下面第一條寫 v3.0 還沒上線，其實 2026-12-22 已上線），現在的狀態看 `AGENTS.md`。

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
- **視覺改版放在 v2 最後一版（v2.10，2026-10-12 決定）**，內容見 `docs/SPEC.md` 版本表。示範稿（Logo、A/B/C 三種風格）在使用者的 Design 畫布「Potato 視覺改版示範」；使用者選 C 戰情室、Logo 用 Kaushan Script 版。新 Logo 的球是使用者用 Gemini 生成的圖，改版時再請使用者提供原檔。v2.10 也要做**完整資安檢查**（範圍見 SPEC 版本表），結果寫成 `docs/SECURITY_REVIEW.md`；這項適合 Opus。
- 版本順序（2026-10-08 調整）：**v2.7 練習行事曆與出席（F11）＋ AI 匯入練習**（網站不串 AI：網站產生給 AI 的指令 → 使用者貼給自己的 AI → AI 回固定格式 → 貼回網站解析、預覽、確認）；v2.8 賽季進步追蹤（F8）；v2.9 意見回饋、全隊上線、舊網站退役；之後語言設定（多語系）。
- 使用者問過「球場上能不能自由擺放（不限定 11 個位置框）」，討論後決定 v2.4.1 先不做，先維持「拖到固定位置框互換」。有空可以再提出來討論要不要做。
- 使用者之後會裝插畫風格的外掛，再加入手繪 / 人性化的視覺元素。
- 之後：依 `docs/PROJECT_PLAN.md` 的開發順序做影片分析（Video translate 放 `adapters/video.py`，OpenCV/YOLO 放 `infra/video/`）。
