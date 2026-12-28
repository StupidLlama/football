// v3.3 先改畫面、背後再存。
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerMatch, answerPractice, chatRead, editRoster, inOrder, removeFromRoster, withPending } from "../lib/optimistic.ts";
import type { TeamData } from "../lib/api.ts";

const data = () => ({
  team: { id: "t" }, me: { user_id: "u" },
  players: [{ id: "p1", name: "甲", jersey_number: "7", badge: null }, { id: "p2", name: "乙", jersey_number: null, badge: null }],
  attendance: [{ match_id: "m", player_id: "p2", status: "out", note: "感冒" }],
  practiceAttendance: [], chat: { lastReadAt: null, unread: 3, newPinned: true },
}) as unknown as TeamData;

test("登記、改、清掉出席：只動那一個人那一場，原本的資料不變", () => {
  const d = data();
  const a = answerMatch("m", "p1", "in")(d);
  assert.deepEqual(a.attendance.map((x) => [x.player_id, x.status]), [["p2", "out"], ["p1", "in"]]);
  const b = answerMatch("m", "p1", "out")(a);
  assert.equal(b.attendance.filter((x) => x.player_id === "p1").length, 1);
  assert.equal(answerMatch("m", "p1", null)(b).attendance.length, 1);
  assert.equal(d.attendance.length, 1);
  assert.equal(answerPractice("x", "p1", "in")(d).practiceAttendance[0].practice_id, "x");
});

test("沒存成功：拿掉那一筆，畫面回到原本；後面按的還在", () => {
  const d = data();
  const first = { id: 1, change: answerMatch("m", "p1", "in") }, second = { id: 2, change: editRoster("p2", { name: " 丙 ", jersey: "07", badge: "C" }) };
  assert.equal(withPending(d, [first, second]).attendance.length, 2);
  const back = withPending(d, [second]);
  assert.equal(back.attendance.length, 1);
  assert.deepEqual([back.players[1].name, back.players[1].jersey_number, back.players[1].badge], ["丙", "7", "C"]);
  assert.equal(withPending(d, []), d);
});

test("刪名字、讀過聊天室", () => {
  assert.deepEqual(removeFromRoster("p1")(data()).players.map((p) => p.id), ["p2"]);
  assert.deepEqual(chatRead("now")(data()).chat, { lastReadAt: "now", unread: 0, newPinned: false });
});

test("同一個東西連按兩次照順序送；前一次失敗不會卡住下一次", async () => {
  const send = inOrder(), log: string[] = [];
  const slow = send("a", async () => { await new Promise((r) => setTimeout(r, 20)); log.push("1"); throw new Error("x"); });
  const next = send("a", async () => { log.push("2"); return 2; });
  const other = send("b", async () => { log.push("b"); });
  await assert.rejects(slow); assert.equal(await next, 2); await other;
  assert.deepEqual(log, ["b", "1", "2"]);
});
