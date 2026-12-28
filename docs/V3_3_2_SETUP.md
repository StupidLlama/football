# v3.3.2 寄信、忘記密碼、機器人檢查：上線步驟

沒有 migration。**順序不能換**：先讓新版網站上線，再打開 Supabase 的機器人檢查。反過來的話，舊版網站的 Email 登入會整個不能用（Google 登入不受影響）。

密碼和 Secret key 都自己填進 Supabase，**不要貼給任何人，也不要貼給 Claude**。

## 1. 上線前：準備兩個帳號

1. 註冊一個**網站專用的新 Gmail**（不要用自己的）。打開 https://myaccount.google.com/security 的「兩步驟驗證」，再到 https://myaccount.google.com/apppasswords 建立一個應用程式密碼（16 個字母），先留在畫面上。
2. 到 https://dash.cloudflare.com 註冊免費帳號 → **Turnstile** → 新增 widget：
   - Hostname：`football-analysis-potato.vercel.app` 和 `localhost`
   - 模式：Managed
   - 會拿到 **Site key**（公開的）和 **Secret key**（秘密）
3. Vercel → 專案 → Settings → Environment Variables：新增 `NEXT_PUBLIC_TURNSTILE_SITE_KEY` = Site key，只勾 Production。（這時 Supabase 還沒打開檢查，先放沒關係。）
4. 自己電腦的 `web/.env.local` 也加同一行 `NEXT_PUBLIC_TURNSTILE_SITE_KEY=…`，不然第 3 節之後 `localhost:3000` 的 Email 登入會不能用。Vercel 的測試網址沒有放，那裡只能用 Google 登入。

## 2. 新版網站上線

合併到 main（等 Evan 說可以），打開正式網站的登入頁，確認看得到機器人檢查的框，Email 登入還是可以用。

## 3. 打開機器人檢查

Supabase → Authentication → **Attack Protection** → Enable Captcha protection → Turnstile → 貼 **Secret key** → 儲存。

馬上用 Email 登入一次。不行的話先關掉這個開關，網站就會恢復原狀。

## 4. 設定寄信（在機器人檢查打開之後）

Supabase → Authentication → **Emails** → SMTP Settings → 打開 Enable custom SMTP。**存好之後馬上做第 5 節**；第 5 節做完前，忘記密碼的信會寄出去但連結不能用：

| 欄位 | 填什麼 |
|---|---|
| Sender email | 新的 Gmail |
| Sender name | Football Analysis Potato |
| Host | `smtp.gmail.com` |
| Port | `587` |
| Minimum interval per user | `300`（秒） |
| Username | 新的 Gmail |
| Password | 16 個字母的應用程式密碼（不要空格） |

Authentication → **Rate Limits**：

| 欄位 | 填什麼 |
|---|---|
| 寄信（emails） | 每小時 `20`（一天最多 480，比 Gmail 的 500 少一點） |
| 註冊和登入（sign-ups and sign-ins） | 每 5 分鐘 `10` |

整隊同一天用 Email 註冊時，兩個數字都要暫時調高（10 是同一個網路一起算，整隊用同一個 Wi-Fi 很快就滿），之後調回來；或請大家用 Google 登入。

Authentication → Sign In / Providers → **Email**：Email OTP Expiration 填 `3600`（1 小時）；確認 Confirm email 是打開的、最短密碼是 8。

## 5. 貼上信的內容

Authentication → Emails → Templates。內容用 `supabase/templates/` 的檔案，整份取代（切到 Source）：

| 範本 | 主旨 | 檔案 |
|---|---|---|
| Confirm signup | `確認你的 Email｜Football Analysis Potato` | `confirm-signup.html` |
| Reset password | `重設密碼｜Football Analysis Potato` | `reset-password.html` |

Authentication → URL Configuration 的 **Site URL** 要是 `https://football-analysis-potato.vercel.app`（最後沒有 `/`），信裡的連結會用它。

## 6. 驗收

- [ ] 用一個沒註冊過的 Email 註冊 → 收到中文確認信 → 在 iPhone 打開 → 按「確認並登入」成功
- [ ] 忘記密碼 → 收到信 → 換密碼成功；另一台登入中的裝置最慢 1 小時內會被登出
- [ ] 同一個連結再打開一次 → 說不能用
- [ ] 忘記密碼輸入不存在的 Email → 畫面說的話一樣
- [ ] Google 登入照常

## 出問題時

- **被大量寄信**：先把每小時寄信上限改成 `1`，或關掉 custom SMTP。Google 登入和已經登入的人不受影響。
- **Gmail 說超過上限**：等 1 到 24 小時會恢復。
- **改了 Gmail 的密碼**：應用程式密碼會全部失效，要重新建立一個填回 Supabase。
- **檢查框打不開**：可能被擋廣告的功能擋住，請對方改用 Google 登入。
