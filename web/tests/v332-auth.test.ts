import assert from "node:assert/strict";
import { test } from "node:test";
import { attempt, authMessage, clock, EMAIL_WAIT_SECONDS, linkToken, resetReply, waitLeft } from "../lib/auth-text.ts";

test("忘記密碼：有沒有這個帳號，說的話都一樣", () => {
  const none = resetReply(null);   // 沒有帳號：Supabase 回成功
  assert.equal(none.sent, true);
  assert.deepEqual(resetReply({ code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" }), none);
  assert.deepEqual(resetReply({ code: "unexpected_failure", message: "Error sending recovery email", status: 500 }), none);
  assert.deepEqual(resetReply({ code: "email_address_not_authorized", message: "Email address not authorized" }), none);
  assert.deepEqual(resetReply({ message: "For security purposes, you can only request this after 42 seconds." }), none);
});

test("忘記密碼：真的沒送出去要說", () => {
  for (const e of [{ code: "captcha_failed" }, { code: "over_request_rate_limit", status: 429 }, { message: "Failed to fetch" }]) {
    assert.equal(resetReply(e).sent, false, JSON.stringify(e));
  }
  assert.match(resetReply({ code: "captcha_failed" }).text, /機器人檢查/);
});

test("錯誤翻成中文", () => {
  assert.equal(authMessage({ code: "invalid_credentials", message: "Invalid login credentials" }), "Email 或密碼不對");
  assert.match(authMessage({ message: "Password should be at least 8 characters.", code: "weak_password" }), /至少要 8 個字/);
  assert.match(authMessage({ message: "Password is known to be weak and easy to guess", code: "weak_password" }), /外洩/);
  assert.match(authMessage({ code: "same_password" }), /不能跟舊的一樣/);
  assert.match(authMessage({ code: "otp_expired" }), /過期/);
  assert.match(authMessage({ code: "over_email_send_rate_limit", status: 429 }), /Google 登入/);
});

test("信裡的連結：只收格式對的", () => {
  const t = "pkce_" + "a1".repeat(28);
  assert.equal(linkToken(`#t=${t}`), t);
  for (const bad of ["", "#", "#t=", "#t=short", `#x=${t}`, `#t=${t}<script>`, `#t=${"a".repeat(300)}`]) assert.equal(linkToken(bad), null, bad);
});

test("倒數", () => {
  assert.equal(waitLeft(null, 5), 0);
  assert.equal(waitLeft(1000, 1000), EMAIL_WAIT_SECONDS);
  assert.equal(waitLeft(0, EMAIL_WAIT_SECONDS * 1000 + 1), 0);
  assert.equal(clock(299), "4:59");
  assert.equal(clock(5), "0:05");
});

test("丟出來的例外也變成一般的錯誤", async () => {
  assert.equal((await attempt(async () => { throw new Error("boom"); })).error?.message, "boom");
  assert.equal((await attempt(async () => ({ error: null }))).error, null);
});
