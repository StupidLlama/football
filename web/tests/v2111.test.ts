// v2.11.1：未登入首頁轉播動畫的計算（lib/broadcast.ts）。執行：npm test（在 web 資料夾）
import test from "node:test";
import assert from "node:assert/strict";
import { GOAL_AT, OURS, SEGS, SQUAD, STILL_AT, TOTAL, ballAt, bannerAt, clockAt, passesAt, playersAt, trailAt } from "../lib/broadcast.ts";

test("球的路線接得起來：每一段的終點就是下一段的起點，最後一腳進網", () => {
  for (let i = 1; i < SEGS.length; i++) {
    assert.deepEqual(SEGS[i].from, SEGS[i - 1].to);
    assert.ok(SEGS[i].at >= SEGS[i - 1].at + SEGS[i - 1].dur - 1e-9, "段落不能重疊");
  }
  const last = SEGS.at(-1)!;
  assert.ok(Math.abs(last.at + last.dur - GOAL_AT) < 1e-9, "最後一腳結束就是進球的時間");
  assert.ok(ballAt(GOAL_AT)[0] > 105, "進球時球在球門線後面");
  assert.deepEqual(ballAt(TOTAL - 0.01), ballAt(GOAL_AT), "進球後球停在網子裡，直到下一輪");
  assert.deepEqual(ballAt(0).slice(0, 2), SEGS[0].from, "下一輪從 8 號腳下開始");
});

test("踢球的人在踢的那一刻就在球旁邊", () => {
  for (const g of SEGS) {
    if (!g.kick) continue;
    const [px, py] = playersAt(g.at)[g.kick], [bx, by] = ballAt(g.at);
    assert.ok(Math.hypot(px - bx, py - by) < 2.5, `${g.kick} 號在 ${g.at} 秒離球太遠`);
  }
  assert.deepEqual(Object.keys(OURS).sort(), ["10", "7", "8"]);
});

test("比分條和 GOAL 橫幅：進球前不出現、靜止那一格已經是 1 – 0", () => {
  assert.equal(clockAt(0), "67:00");
  assert.equal(clockAt(8.99), "67:26");
  assert.equal(bannerAt(GOAL_AT - 0.5), null);
  assert.equal(bannerAt(STILL_AT), 0);
  assert.ok(STILL_AT > GOAL_AT && STILL_AT < TOTAL);
});

test("11 對 11 都站在場內，兩個圓圈不會疊在一起；一輪播完接得回開頭", () => {
  assert.equal(SQUAD.length, 22);
  for (let t = 0; t < TOTAL; t += 0.1) {
    const p = playersAt(t), at = SQUAD.map((s) => p[s.id]);
    at.forEach(([x, y], i) => {
      assert.ok(x > 0 && x < 105 && y > 0 && y < 68, `${SQUAD[i].id} 在 ${t.toFixed(1)} 秒跑出場`);
      at.slice(i + 1).forEach(([a, b], j) => assert.ok(Math.hypot(a - x, b - y) > 2.6, `${SQUAD[i].id} 和 ${SQUAD[i + 1 + j].id} 在 ${t.toFixed(1)} 秒疊在一起`));
    });
  }
  const first = playersAt(0), last = playersAt(TOTAL - 0.01);
  for (const s of SQUAD) if (!["10", "7", "8", "gk", "d1", "d2", "d3"].includes(s.id)) assert.ok(Math.hypot(first[s.id][0] - last[s.id][0], first[s.id][1] - last[s.id][1]) < 1.5);
});

test("傳球線從踢的人腳下開始，進球後清掉", () => {
  assert.equal(passesAt(0).length, 0);
  assert.deepEqual(passesAt(GOAL_AT).map((p) => p.key.split("-")[0]), ["8", "10", "7", "10"]);
  assert.equal(passesAt(TOTAL - 0.1).length, 0);
  assert.deepEqual(trailAt(3).at(-1)!.length, 2);
});
