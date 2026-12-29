import assert from "node:assert/strict";
import { test } from "node:test";
import { justReached, nextUnsure, stillNear, unsureSpots } from "../lib/unsure.ts";
import type { HintQuestion } from "../lib/video.ts";
import type { RefPlan } from "../lib/referee.ts";

const q = [{ kind: "same", hint: { id: "h", t: 40 }, a: { track_no: 3 }, b: { track_no: 9 } }] as unknown as HintQuestion[];
const cuts = [{ track: { id: "x", track_no: 5 }, at: 10, refFirst: false }] as unknown as RefPlan["cuts"];
const list = unsureSpots(q, [{ player: "p", a: 1, b: 2, t: 25 }], cuts);

test("三種沒把握的地方照時間排好，知道在哪裡回答", () => {
  assert.deepEqual(list.map((x) => [x.t, x.no, x.how, x.id]), [[10, 5, "cut", list[0].id], [25, 2, "two", list[1].id], [40, 9, "ask", "h"]]);
});
test("播到才跳一次；自己跳時間、往回拉不跳", () => {
  assert.equal(justReached(list, 8.98, 9.02)?.no, 5);
  assert.equal(justReached(list, 9.02, 9.06), null);
  assert.equal(justReached(list, 0, 30), null);
  assert.equal(justReached(list, 12, 8), null);
  assert.ok(stillNear(list[0], 15) && !stillNear(list[0], 17));
});
test("跳到下一個，最後一個之後回到第一個", () => {
  assert.equal(nextUnsure(list, 0)?.t, 10);
  assert.equal(nextUnsure(list, 10)?.t, 25);
  assert.equal(nextUnsure(list, 50)?.t, 10);
  assert.equal(nextUnsure([], 0), null);
});
