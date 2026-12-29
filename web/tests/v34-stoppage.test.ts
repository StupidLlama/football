import assert from "node:assert/strict";
import { test } from "node:test";
import { findStops, stopAt } from "../lib/stoppage.ts";
import type { BallPlay } from "../lib/ball.ts";
import type { Spot } from "../lib/heatmap.ts";

const size = { length: 105, width: 68 };
/** 20 個人，每半秒照 pace(t)（公尺／秒）往前走。 */
const walk = (end: number, pace: (t: number) => number): Spot[] => {
  const out: Spot[] = [];
  let x = 0;
  for (let t = 0; t <= end; t += 0.5) { x += pace(t) * 0.5; for (let no = 0; no < 20; no++) out.push({ t, no, side: no % 2 ? "A" : "B", at: [x, no * 3], keeper: false }); }
  return out;
};
const ball = (pts: [number, number, number][], holds: BallPlay["holds"] = []): BallPlay => ({
  flights: [{ from: pts[0][0], to: pts.at(-1)![0], top: 0, start: null, end: null, spots: pts.map(([t]) => ({ t, u: 0, v: 0 })),
    pos: (t: number) => { const p = pts.findLast((q) => q[0] <= t) ?? pts[0]; return [p[1], p[2], 0.1]; } }] as unknown as BallPlay["flights"], touches: [], holds, seen: 1 });

test("大家停下來很久 = 暫停；一小段慢的不算", () => {
  const [s, ...more] = findStops(walk(90, (t) => (t >= 30 && t < 60 ? 0.5 : t >= 75 && t < 81 ? 0.8 : 2.5)), null, size);
  assert.equal(more.length, 0);
  assert.ok(Math.abs(s.from - 30) < 3 && Math.abs(s.to - 60) < 3, JSON.stringify(s));
  assert.equal(stopAt([s], 45), s);
  assert.equal(stopAt([s], 70), null);
});

test("暫停中間有人走動一下，還是同一次；有人在傳球就不算停", () => {
  const spots = walk(80, (t) => (t >= 20 && t < 60 ? (t >= 38 && t < 41 ? 1.7 : 0.5) : 2.5));
  assert.equal(findStops(spots, null, size).length, 1);
  const pass = (t: number) => ball([[t, 10, 30], [t + 1, 30, 30]]).flights[0];
  assert.equal(findStops(spots, { flights: [pass(39)], touches: [], holds: [], seen: 1 }, size).length, 1, "踢一下球還是同一次暫停");
  assert.deepEqual(findStops(spots, { flights: [20, 26, 32, 38, 44, 50, 56].map(pass), touches: [], holds: [], seen: 1 }, size), [], "慢慢傳球不是暫停");
});

test("球出界：到球回場內，或有人在邊線拿好球", () => {
  const spots = walk(60, () => 2.5);
  assert.deepEqual(findStops(spots, ball([[10, 50, 60], [11, 50, 71], [12, 50, 72], [20, 50, 60]]), size), [{ from: 11, to: 20, why: "out" }]);
  assert.deepEqual(findStops(spots, ball([[10, 50, 60], [11, 50, 71], [12, 50, 72], [20, 50, 60]], [{ no: 1, from: 16, to: 19, up: true, out: true }]), size), [{ from: 11, to: 16, why: "out" }]);
  assert.deepEqual(findStops(spots, ball([[10, 50, 40], [10.4, 50, 71], [11.2, 50, 72], [20, 50, 60]]), size), [], "高空球：地面位置跳太快");
  assert.deepEqual(findStops(spots, ball([[10, 50, 60], [11, 50, 68.5], [12, 50, 60]]), size), [], "剛好在線上不算出界");
});
