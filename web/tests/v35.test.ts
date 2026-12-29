import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { type BallPlay, readBall, suggestEvents, possession } from "../lib/ball.ts";
import { dropFurniture, furnitureNumbers, lostSpots, PathReader } from "../lib/livemap.ts";
import { calibrate } from "../lib/pitch.ts";
import { grassGamma } from "../lib/grass.ts";
import { findStill } from "../lib/squads.ts";
import { outlineOf } from "../lib/silhouette.ts";
import { differentShirts } from "../lib/shirt.ts";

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

test("跟丟的地方：追夠久、影片沒完就不見的才算", () => {
  const path = (no: number, t: number[], ball = false) => ({ no, ball, t, u: t, v: t, h: t, ab: null, shirt: [] });
  const got = lostSpots([path(1, [0, 10]), path(2, [0, 1]), path(3, [0, 59]), path(4, [20, 30]), path(5, [0, 5], true)], [], 60);
  assert.deepEqual(got.map((x) => [x.no, x.t]), [[1, 10], [4, 30]]);
});

test("身體描邊：圈中間那一塊，細白線不算", () => {
  const w = 40, h = 60, rgba = new Uint8ClampedArray(w * h * 4).fill(100);
  const paint = (x: number, y: number) => rgba.fill(250, (y * w + x) * 4, (y * w + x) * 4 + 3);
  for (let y = 15; y < 45; y++) for (let x = 14; x < 26; x++) paint(x, y);
  for (let x = 0; x < w; x++) paint(x, 55);
  const on = outlineOf(rgba, w, h);
  assert.equal(on[30 * w + 12], 1);
  assert.equal(on[30 * w + 20], 0);
  assert.equal(on.slice(50 * w).includes(1), false);
  assert.equal(outlineOf(new Uint8ClampedArray(w * h * 4), w, h).includes(1), false);
});

test("球衣紅和藍、藍和白不問是不是同一人；同色照問", () => {
  const pic = (r: number, g: number, b: number) => {
    const data = new Uint8ClampedArray(64 * 106 * 4);
    for (let i = 0; i < data.length; i += 4) data.set([r, g, b, 255], i);
    return { data, width: 64, height: 106 };
  };
  const red = [pic(180, 40, 60)], blue = [pic(50, 80, 190)];
  assert.equal(differentShirts(red, blue), true);
  assert.equal(differentShirts(blue, blue), false);
  assert.equal(differentShirts(red, [pic(200, 200, 200)]), true);       // 有色 對 白衣
  assert.equal(differentShirts(red, [pic(100, 100, 100)]), false);      // 灰灰的看不清楚：照問
});

test("柱子：同一個小點、很久、很多編號 → 丟掉；走來走去的人留著", () => {
  const path = (no: number, at: number, moving = false) => {
    const t = Array.from({ length: 20 }, (_, i) => at + i);
    return { no, ball: false, t, u: t.map((_, i) => (moving ? 0.1 + i * 0.01 : 0.6816)), v: t.map(() => 0.231), h: t.map(() => 0.027), ab: null, shirt: t.map(() => null), conf: t.map(() => 0.3) };
  };
  const got = dropFurniture([path(1, 0), path(2, 30), path(3, 60), path(4, 90), path(5, 0, true)]);
  assert.deepEqual(got.map((p) => p.no), [5]);
  assert.deepEqual(furnitureNumbers([path(1, 0), path(5, 0, true)], got), [1]);
});

test("高球飛到一半不見：從起腳直接接到下一個人，不照後半段亂猜（132831 開頭）", () => {
  const f = JSON.parse(readFileSync(new URL("./fixtures/ball_high_lost.json", import.meta.url), "utf8"));
  const r = new PathReader(); r.push(f.csv);
  const high = readBall(r.done(), calibrate(f.points, 3840 / 1504)!.camera, [], () => false).flights.find((x) => x.top > 5)!;
  assert.ok(high.from < 1.6 && Math.abs(high.to - 4.32) < 0.2, `${high.from}-${high.to}`);
});

test("草地調成差不多的綠：太亮的壓下來、本來就對的不動、不是草地不調", () => {
  const flat = (r: number, g: number, b: number) => [r, g, b, 255, r, g, b, 255, r, g, b, 255];
  const bright = grassGamma(flat(165, 185, 170))!;
  assert.ok(bright.every((x) => x > 1.5));
  assert.ok(grassGamma(flat(90, 130, 74))!.every((x) => Math.abs(x - 1) < 0.01));
  assert.equal(grassGamma(flat(170, 90, 80)), null);
});

test("站著不動：5 秒變不確定、場外 10 秒拿掉、場內只變灰；大家都不動（等開球）不算；說過是球員的不動", () => {
  const f = JSON.parse(readFileSync(new URL("./fixtures/ball_high_lost.json", import.meta.url), "utf8"));
  const cam = calibrate(f.points, 3840 / 1504)!.camera;
  const path = (no: number, move: number, v = 0.4) => {
    const t = Array.from({ length: 201 }, (_, i) => i / 10);
    return { no, ball: false, t, u: t.map((x) => 0.4 + no * 0.02 + move * x), v: t.map(() => v), h: t.map(() => 0.04), ab: null, shirt: t.map(() => null) };
  };
  const who = { keeper: () => false, sure: () => false };
  const got = findStill([path(1, 0), path(2, 0.01), path(3, 0.01)], cam, [], who);
  assert.deepEqual([got.unsure(1, 5), got.gone(1, 5), got.unsure(2, 5)], [true, false, false]);
  assert.equal(findStill([path(1, 0, 0.95), path(2, 0.01), path(3, 0.01)], cam, [], who).gone(1, 5), true);
  assert.equal(findStill([path(1, 0), path(2, 0)], cam, [], who).unsure(1, 5), false);
  assert.equal(findStill([path(1, 0), path(2, 0.01), path(3, 0.01)], cam, [], { ...who, sure: () => true }).unsure(1, 5), false);
});

test("哪一隊有球：混戰（兩隊 1.5 秒內都碰到）算給最後控球的隊，暫停不算", () => {
  const hit = (no: number, from: number) => ({ no, from });
  // 2 秒 A、6 秒 B；8 秒 A 碰一下、8.5 秒 B 又碰：混戰，一直是 B；9 是裁判
  const got = possession([hit(1, 2), hit(2, 6), hit(1, 8), hit(2, 8.5), hit(9, 9)], (no) => (no === 9 ? null : no === 1 ? "A" : "B"), 12, (t) => t >= 10);
  assert.deepEqual([got.now, got.secs.get("A"), got.secs.get("B")], ["B", 4, 4]);
});
