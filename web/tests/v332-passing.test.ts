import test from "node:test";
import assert from "node:assert/strict";
import { LOOP, MEN, ballOf, menAt, passesOf } from "../lib/passing.ts";

const far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("一直傳：沒有人瞬間移動、跑得太快，球也不會跳，頭尾接得起來", () => {
  const dt = 1 / 30;
  let man = 0, ball = 0, close = 99;
  for (let t = 0; t < LOOP + 1; t += dt) {
    const a = menAt(t), b = menAt(t + dt);
    a.forEach((p, i) => { man = Math.max(man, far(p, b[i]) / dt); });
    ball = Math.max(ball, far(ballOf(t), ballOf(t + dt)) / dt);
    a.forEach((p, i) => a.forEach((q, j) => { if (i < j) close = Math.min(close, far(p, q)); }));
  }
  assert.ok(man < 10, `人最快 ${man.toFixed(1)} m/s`);
  assert.ok(ball < 40, `球最快 ${ball.toFixed(1)} m/s`);
  assert.ok(close > 3.5, `最近 ${close.toFixed(1)} m`);
});

test("都在場內，一次最多一條傳球線", () => {
  for (let t = 0; t < LOOP; t += 0.1) {
    for (const [x, y] of [...menAt(t), ballOf(t)]) assert.ok(x > 0 && x < 105 && y > 0 && y < 68, `${x},${y}`);
    assert.ok(passesOf(t).length <= 1);
  }
  assert.equal(MEN.length, 21);
});
