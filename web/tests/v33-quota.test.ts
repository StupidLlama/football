// v3.3 雲端額度：剩多少、為什麼不能開始（真的擋人的是資料庫 start_cloud_job，見 rls_test.sql）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { quotaProblem, quotaText, type CloudQuota } from "../lib/cloud.ts";

const q = (o: Partial<CloudQuota> = {}): CloudQuota => ({ open: true, runs_left: 2, per_day: 2, seconds_left: 21600, month_seconds: 21600, ...o });

test("剩多少：小時、不滿 10 分鐘說分鐘，不會多報", () => {
  assert.equal(quotaText(q()), "雲端分析：今天還能用 2 次，這個月還剩 6 小時的影片。");
  assert.match(quotaText(q({ seconds_left: 5399 })), /1\.4 小時/);
  assert.match(quotaText(q({ seconds_left: 539 })), /8 分鐘/);
});

test("不能開始的原因；讀不到額度、不知道影片長度就不擋", () => {
  assert.equal(quotaProblem(q(), 5400), null);
  assert.equal(quotaProblem(null, 99999), null);
  assert.equal(quotaProblem(q({ seconds_left: 600 }), null), null);
  assert.match(quotaProblem(q({ open: false }), null)!, /網站這個月/);
  assert.match(quotaProblem(q({ seconds_left: 0 }), null)!, /球隊這個月/);
  assert.match(quotaProblem(q({ runs_left: 0 }), null)!, /明天再來/);
  assert.equal(quotaProblem(q({ seconds_left: 3000 }), 3001), "這支影片 51 分鐘，這個月的雲端額度只剩 50 分鐘。");
  assert.equal(quotaProblem(q({ seconds_left: 3000 }), 3000), null);
});

test("網站管理員沒有每隊的限制，但整個網站用完還是要停（0023）", () => {
  const boss = q({ unlimited: true, runs_left: 0, seconds_left: 0 });
  assert.equal(quotaProblem(boss, 99999), null);
  assert.match(quotaText(boss), /沒有次數和時間限制/);
  assert.match(quotaProblem({ ...boss, open: false }, null)!, /網站這個月/);
});
