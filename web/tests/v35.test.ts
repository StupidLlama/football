import assert from "node:assert/strict";
import test from "node:test";
import { type BallPlay, suggestEvents } from "../lib/ball.ts";

// 一段直線飛行：from 秒在 a，to 秒在 b
const fly = (from: number, to: number, a: [number, number], b: [number, number], no: number) => ({
  from, to, spots: [], start: { no, at: a }, end: null, top: 0,
  pos: (t: number): [number, number, number] => { const w = (t - from) / (to - from); return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, 0.11]; },
});
const touch = (no: number, t: number) => ({ no, from: t, to: t, at: [0, 0] as [number, number], air: 0 });

test("傳球、丟球、射門的建議", () => {
  const play: BallPlay = {
    seen: 0, holds: [],
    touches: [touch(1, 0), touch(2, 2), touch(3, 4)],
    flights: [fly(0, 2, [40, 30], [55, 30], 1), fly(2, 4, [55, 30], [75, 34], 2), fly(10, 11, [80, 34], [105, 34], 2)],
  };
  const got = suggestEvents(play, (no) => (no === 3 ? "B" : "A"), { length: 105, width: 68 });
  assert.deepEqual(got.map((e) => [e.kind, e.no, e.to]), [["pass", 1, 2], ["lost", 2, 3], ["shot", 2, undefined]]);
});

test("球很快回到同一個人、或根本沒移動：不算", () => {
  const play: BallPlay = { seen: 0, holds: [], touches: [touch(1, 0), touch(2, 0.3), touch(1, 0.6), touch(4, 3)], flights: [fly(0, 3, [40, 30], [40.5, 30], 1)] };
  assert.deepEqual(suggestEvents(play, () => "A", { length: 105, width: 68 }), []);
});
