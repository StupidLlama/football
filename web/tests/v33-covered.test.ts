// v3.3 被前面的人擋住：不跟著近的人飄，從最後看到的地方走直線到再出現的地方
import assert from "node:assert/strict";
import { test } from "node:test";
import { spotAt, steady } from "../lib/covered.ts";
import type { Path } from "../lib/livemap.ts";

const A = 4096 / 1080, H = 0.08;
const T = Array.from({ length: 101 }, (_, i) => i * 0.08);     // 8 秒
const path = (no: number, at: (t: number) => [number, number] | null): Path => {
  const p: Path = { no, ball: false, t: [], u: [], v: [], h: [], ab: null, shirt: [] };
  for (const t of T) { const x = at(t); if (x) { p.t.push(t); p.u.push(x[0]); p.v.push(x[1]); p.h.push(H); p.shirt.push(null); } }
  return p;
};
const near = path(2, () => [0.5, 0.52]);                       // 近的人站著不動
const run = (t: number) => 0.46 + 0.01 * t;                    // 遠的人從他後面跑過去

test("被擋住的時候框滑到近的人身上：畫的還是他自己的路線，標成看不到", () => {
  const far = path(1, (t) => [Math.abs(run(t) - 0.5) < 0.008 ? 0.5 : run(t), 0.5]);
  const s = steady([far, near], A).get(far)!, hid = spotAt(s, 3.6)!;
  assert.equal(hid.unseen, true);
  assert.ok(Math.abs(hid.u - run(3.6)) < 0.001, String(hid.u));
  assert.equal(spotAt(s, 1)!.unseen, false);
  for (let t = 0.3; t < 7.7; t += 0.05) assert.ok(Math.abs(spotAt(s, t)!.u - spotAt(s, t - 0.05)!.u) < 0.0015, `${t} 秒跳了一下`);
});

test("整個不見了也有位置；前面沒有人的時候不亂猜", () => {
  const gone = (t: number): [number, number] | null => (t > 3 && t < 5 ? null : [run(t), 0.5]);
  const far = path(1, gone);
  assert.equal(spotAt(steady([far, near], A).get(far)!, 4)?.unseen, true);
  assert.equal(spotAt(steady([far], A).get(far)!, 4), null);
});

test("站在前面的人不算被擋住；之後沒再出現就不畫", () => {
  const far = path(1, (t) => (t < 3 ? [run(t), 0.5] : null)), all = steady([far, near], A);
  assert.equal(all.get(near)!.gaps.length, 0);
  assert.equal(spotAt(all.get(far)!, 4), null);
});
