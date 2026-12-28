import assert from "node:assert/strict";
import { test } from "node:test";
import { addOnce, stepsReady } from "../lib/refill.ts";

const steps = [["a", "b"], ["c"]];
test("重新填：帶入的舊分數不算填完，動過或按過下一步才算", () => {
  const d = { scores: { a: 3, b: 4, c: 5 }, touched: [] as string[], passed: [] as number[] };
  assert.deepEqual(stepsReady(d, steps, true), [false, false]);
  assert.deepEqual(stepsReady({ ...d, touched: ["a"] }, steps, true), [false, false]);
  assert.deepEqual(stepsReady({ ...d, touched: ["a", "b"] }, steps, true), [true, false]);
  assert.deepEqual(stepsReady({ ...d, passed: [1] }, steps, true), [false, true]);
});
test("第一次填：選了就算；按過下一步但沒填的不算", () => {
  assert.deepEqual(stepsReady({ scores: { a: 3, b: 4 }, touched: [], passed: [1] }, steps, false), [true, false]);
  assert.deepEqual(addOnce([1], 1), [1]);
});
