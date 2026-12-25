// v3.3 熱區圖（lib/heatmap.ts）：熱點在對的地方、邊線不會變淡、下半場換邊會轉過來。
import assert from "node:assert/strict";
import { test } from "node:test";
import { findSides, heatColor, heatOf, type Spot } from "../lib/heatmap.ts";
import type { XY } from "../lib/pitch.ts";

const SIZE = { length: 105, width: 68 };
const spot = (t: number, side: "A" | "B", at: XY, no = 1, keeper = false): Spot => ({ t, no, side, at, keeper });
const all = { side: "A" as const, keep: (s: Spot) => s.side === "A", from: 0, to: Infinity };
/** 兩隊各 4 個人站在自己那一邊；swap 之後左右對調。 */
function match(seconds: number, swap = Infinity, step = 5): Spot[] {
  const out: Spot[] = [];
  for (let t = 0; t < seconds; t += step) for (let i = 0; i < 4; i++) for (const side of ["A", "B"] as const) {
    const x = side === "A" ? 40 : 60, y = 10 + i * 8, turn = t >= swap;
    out.push(spot(t, side, turn ? [105 - x, 68 - y] : [x, y], i + (side === "A" ? 1 : 11)));
  }
  return out;
}

test("最亮的地方就是最常站的地方，單位是公尺", () => {
  const h = heatOf([...Array(20)].map((_, i) => spot(i, "A", [80.5, 20.5])), SIZE, null, all)!;
  const top = h.cells.indexOf(1);
  assert.deepEqual([top % h.cols, Math.floor(top / h.cols)], [80, 20]);
  assert.equal(h.seconds, 10);
  assert.equal(h.thirds, null);        // 不知道往哪邊攻，就不說前場、後場
});

test("站在邊線跟站在中間一樣久，邊線至少一樣亮", () => {
  const h = heatOf([spot(0, "A", [52.5, 0.5]), spot(1, "A", [20.5, 34.5])], SIZE, null, all)!;
  assert.ok(h.cells[52] >= h.cells[34 * h.cols + 20]);
});

test("下半場換邊：找得到時間，而且整場疊起來還是同一邊", () => {
  const spots = match(5400, 2700), sides = findSides(spots)!;
  assert.deepEqual(sides, { swap: 2700, aRight: true });
  const h = heatOf(spots, SIZE, sides, all)!;
  assert.deepEqual(h.thirds, [0, 1, 0]);
  assert.ok(h.cells[20 * h.cols + 40] > 0.5 && h.cells[20 * h.cols + 65] < 0.01);
});

test("短片段不猜換邊；兩隊混在一起就說不知道", () => {
  assert.deepEqual(findSides(match(240)), { swap: null, aRight: true });
  assert.equal(findSides(match(240, 120))?.swap ?? null, null);
  assert.equal(findSides(match(240).map((s) => ({ ...s, at: [50, 30] as XY }))), null);
});

test("往左攻的那一隊：後場在右邊，左路在靠鏡頭這一邊", () => {
  const sides = { swap: null, aRight: true };
  const h = heatOf([spot(0, "B", [95, 5])], SIZE, sides, { side: "B", keep: () => true, from: 0, to: 9 })!;
  assert.deepEqual([h.thirds, h.lanes], [[1, 0, 0], [1, 0, 0]]);
  const a = heatOf([spot(0, "A", [95, 5])], SIZE, sides, all)!;
  assert.deepEqual([a.thirds, a.lanes], [[0, 0, 1], [0, 0, 1]]);
});

test("只看選的那一段；沒有資料回傳 null；少去的地方看得到草地", () => {
  const spots = [spot(1, "A", [10, 10]), spot(9, "A", [90, 50])];
  assert.equal(heatOf(spots, SIZE, null, { ...all, from: 5 })!.seconds, 0.5);
  assert.equal(heatOf(spots, SIZE, null, { ...all, from: 20, to: 30 }), null);
  assert.equal(heatColor(0, [96, 165, 250])[3], 0);
  assert.ok(heatColor(1, [96, 165, 250])[3] > heatColor(0.4, [96, 165, 250])[3]);
});
