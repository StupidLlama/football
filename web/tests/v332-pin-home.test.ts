// 聊天室置頂：原位看不看得到、飛回去的路線。
import { test } from "node:test";
import assert from "node:assert/strict";
import { atHome, flightAt } from "../lib/pin-home.ts";

const view = { top: 116, bottom: 640 };
const row = (y: number) => ({ x: 300, y, w: 400, h: 80 });

test("原位在畫面中間才算看得到，捲出上面或下面就不算", () => {
  assert.equal(atHome(row(300), view, false), true);
  assert.equal(atHome(row(20), view, false), false);
  assert.equal(atHome(row(660), view, false), false);
});

test("停在邊邊時維持原本的狀態，不會來回跳", () => {
  for (const y of [116 - 80 + 20, 640 - 20]) { assert.equal(atHome(row(y), view, true), true); assert.equal(atHome(row(y), view, false), false); }
});

test("飛的頭尾剛好是那一疊和原位，中間只會越來越小", () => {
  const from = { x: 260, y: 42, w: 900, h: 66 }, to = { x: 800, y: 400, w: 320, h: 120 };
  const a = flightAt(from, to, 0), b = flightAt(from, to, 1);
  for (const k of ["x", "y", "w", "h"] as const) { assert.ok(Math.abs(a[k] - from[k]) < 1e-9); assert.ok(Math.abs(b[k] - to[k]) < 1e-9); }
  assert.ok(Math.abs(b.r - 6) < 1e-9);
  for (let p = 0.05; p <= 1; p += 0.05) assert.ok(flightAt(from, to, p).w <= flightAt(from, to, p - 0.05).w + 1e-9);
});
