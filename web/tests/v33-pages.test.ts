import assert from "node:assert/strict";
import { test } from "node:test";
import { everyRow, PAGE } from "../lib/pages.ts";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);
for (const n of [0, 5, PAGE, PAGE * 2 + 440]) {
  test(`${n} 列全部讀得到`, async () => {
    const rows = table(n);
    const r = await everyRow(async (a, b) => ({ data: rows.slice(a, b + 1), error: null }));
    assert.deepEqual(r.data, rows);
  });
}
test("讀到一半出錯就回報錯誤，不會給一半的資料", async () => {
  const r = await everyRow(async (a) => (a ? { data: null, error: { message: "x" } } : { data: table(PAGE), error: null }));
  assert.equal(r.error?.message, "x");
});
