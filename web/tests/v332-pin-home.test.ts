// 聊天室置頂：原位看不看得到、飛回去的路線。
import { test } from "node:test";
import assert from "node:assert/strict";
import { atHome, flightOf } from "../lib/pin-home.ts";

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

test("飛到的時候：底色剛好蓋住訊息，裁切框的右邊緣跟底色對齊，字停在訊息裡的位置", () => {
  const from = { x: 260, y: 42, w: 900, h: 80 }, to = { x: 800, y: 400, w: 360, h: 120 }, f = flightOf(from, to, [-2, -2]);
  const nums = (t: string) => t.match(/-?[\d.]+/g)!.map(Number);
  const [by, sy] = nums(f.bg), [ux] = nums(f.cut), [lx] = nums(f.fill), [cx, cy] = nums(f.clip), [tx, ty] = nums(f.text);
  const right = from.x + ux + from.w, left = from.x + ux + lx;
  assert.deepEqual([left, from.y + by, right - left, from.h * sy], [to.x, to.y, to.w, to.h]);
  assert.equal(from.x + cx + from.w, to.x + to.w);
  assert.deepEqual([from.x + cx + tx, from.y + cy + ty], [to.x - 2, to.y - 2]);
});
