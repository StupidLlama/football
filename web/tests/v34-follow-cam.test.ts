import assert from "node:assert/strict";
import { test } from "node:test";
import { camAt, camPath, panOf } from "../lib/follow-cam.ts";
import type { Spot } from "../lib/heatmap.ts";

const crowd = (end: number, u: (t: number) => number): Spot[] => Array.from({ length: end * 2 + 1 }, (_, k) => k / 2).flatMap((t) =>
  [-0.05, 0, 0.05].map((d, no) => ({ t, no, side: "A" as const, at: [0, 0] as [number, number], keeper: false, u: u(t) + d })));

test("跟著人群走，而且不會突然跳", () => {
  const path = camPath(crowd(20, (t) => (t < 10 ? 0.2 : 0.8)), null);
  assert.ok(Math.abs(camAt(path, 2) - 0.2) < 0.01 && Math.abs(camAt(path, 18) - 0.8) < 0.01);
  for (let k = 1; k < path.length; k++) assert.ok(Math.abs(path[k] - path[k - 1]) < 0.15);
  assert.equal(camAt([], 5), 0.5);
});

test("框不會超出影片", () => {
  assert.equal(panOf(0.05, 2), 0);
  assert.equal(panOf(0.95, 2), 1);
  assert.equal(panOf(0.5, 2), 0.5);
  assert.equal(panOf(0.9, 1), 0, "一般 16:9 影片不用移");
});
