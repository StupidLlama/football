import test from "node:test";
import assert from "node:assert/strict";
import { BOUNCE_MAX, push, step, type Pull } from "../lib/bounce.ts";

const run = (p: Pull) => { let far = 0, t = 0, back = 0; for (let q: Pull | null = p; q && t < 3; t += 1 / 60) { far = Math.max(far, q.x); back = Math.min(back, q.x); q = step(q, 1 / 60); } return { far, back, t }; };

test("捲一格：拉開一點，半秒內彈回原位，不會晃過頭", () => {
  const { far, back, t } = run(push({ x: 0, v: 0 }, 100));
  assert.ok(far > 15 && far < 40, String(far));
  assert.ok(back > -3, String(back));
  assert.ok(t < 0.55, String(t));
});

test("一直往外捲也不會超過上限", () => {
  let p: Pull = { x: 0, v: 0 };
  for (let i = 0; i < 300; i++) p = step(push(p, 110), 1 / 60) ?? { x: 0, v: 0 };
  assert.ok(p.x > 20 && p.x <= BOUNCE_MAX, String(p.x));
});

test("上下兩個方向一樣", () => {
  assert.equal(step(push({ x: 0, v: 0 }, -80), 0.02)!.x, -step(push({ x: 0, v: 0 }, 80), 0.02)!.x);
});
