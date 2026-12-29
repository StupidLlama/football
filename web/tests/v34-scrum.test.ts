import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dot, Team } from "../lib/livemap.ts";
import { fanOut, packed, scrumNow, spread, stackOf, steadyScrum } from "../lib/scrum.ts";

const man = (no: number, team: Team, x: number, y: number): Dot => ({ no, team, at: [x, y], u: 0, v: 0, h: 0.1 });

const size = { length: 105, width: 68 };

test("搶球：球旁邊 3 個人以上、兩隊都有才算；裁判和遠的人不算", () => {
  const near = [man(1, "A", 50, 30), man(2, "B", 51, 30), man(3, "B", 50, 32), man(4, "referee", 51, 31), man(5, "A", 60, 30)];
  assert.deepEqual(scrumNow(near, [[50.5, 30.5]], size), [1, 2, 3]);
  assert.deepEqual(scrumNow(near, [], size), []);                                                        // 不知道球在哪就不說
  assert.deepEqual(scrumNow([...near.map((d) => ({ ...d, at: [d.at[0], d.at[1] - 31] as [number, number] }))], [[50, -0.5]], size), []);      // 出界
  assert.deepEqual(scrumNow(near.map((d) => ({ ...d, team: "A" as Team })), [[50.5, 30.5]], size), []);     // 只有一隊
  assert.deepEqual(scrumNow([...near, man(6, "A", 50, 34)], [[50.5, 30.5]], size), [1, 2, 3, 6]);           // 貼著裡面的人也算
});

test("搶球：一閃而過的人不算，圈裡的人推開到看得清楚", () => {
  assert.deepEqual(steadyScrum([[1, 2, 3], [1, 2, 3, 4], [1, 2], [1, 2], [1, 2]]).nos, [1, 2, 3]);
  assert.deepEqual(steadyScrum([[1, 2, 3], [], [], [], []]).nos, []);
  const all = [man(1, "A", 50, 30), man(2, "B", 50, 30), man(3, "B", 50.5, 30.5), man(9, "A", 20, 20)], { dots, ring } = spread(all, [1, 2, 3]);
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) assert.ok(Math.hypot(dots[a].at[0] - dots[b].at[0], dots[a].at[1] - dots[b].at[1]) > 3.4);
  assert.deepEqual(dots[3], all[3]);
  assert.ok(ring && ring.r < 8 && Math.hypot(ring.at[0] - 50, ring.at[1] - 30) < 3);
  assert.equal(spread(all, []).ring, null);
});

test("擠在一起的人不寫位置；只有兩個人靠近的照寫", () => {
  assert.deepEqual([...packed([man(1, "A", 50, 30), man(2, "B", 51, 30), man(3, "B", 50, 32), man(4, "A", 80, 30), man(5, "B", 81, 30)])], [1, 2, 3]);
});

test("疊在一起的人：點了就攤開，每個都隔得夠遠；沒疊的不動", () => {
  const dots = [[1, 10, 10], [2, 11, 10], [3, 13.5, 10], [4, 30, 10]].map(([no, x, y]) => ({ no, at: [x, y] }) as unknown as Dot);
  assert.deepEqual(stackOf(dots, 1).sort(), [1, 2, 3]);
  assert.deepEqual(stackOf(dots, 4), [4]);
  const { dots: out, pulled } = fanOut(dots, [1, 2, 3]);
  for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) assert.ok(Math.hypot(out[a].at[0] - out[b].at[0], out[a].at[1] - out[b].at[1]) > 4.4);
  assert.deepEqual(out[3].at, [30, 10]);
  assert.deepEqual(pulled.get(2), [11, 10]);
  assert.deepEqual(dots[1].at, [11, 10]);
});
