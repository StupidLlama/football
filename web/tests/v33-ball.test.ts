// v3.3 球的高度、傳球線、守門員：用真的全景鏡頭（118577 的場地校正）模擬，知道答案。
import assert from "node:assert/strict";
import { test } from "node:test";
import { ballAt, eyeOf, holdAt, lastTouches, readBall } from "../lib/ball.ts";
import { findKeepers, keeperAt } from "../lib/keeper.ts";
import type { Path } from "../lib/livemap.ts";
import { calibrate, LANDMARKS, FULL_SIZE, toFrame, type XY } from "../lib/pitch.ts";
import type { VideoTrack } from "../lib/video.ts";

const PANO: Record<string, XY> = {
  nl: [108.5, 598], fl: [1156.5, 216.5], hf: [2034, 154], fr: [2895, 196.5], nr: [3936, 550],
  hn: [2130, 714], lpn: [712.5, 453.5], lpf: [1294, 224], rpf: [2767.5, 206.5], rpn: [3363.5, 421],
};
const cam = calibrate(Object.entries(PANO).map(([id, [x, y]]) => ({ id, u: x / 4096, v: y / 1080 })), 4096 / 1080)!.camera;
const eye = eyeOf(cam)!;
const STEP = 0.08, no = () => false;

/** 球場上（x、y、高 z）→ 畫面：從鏡頭穿過球，看視線落在地面哪裡。jitter = 量球的誤差（像素）。 */
const see = ([x, y, z]: number[], jitter = 0, i = 0): XY => {
  const k = eye.at[2] / (eye.at[2] - z), at = toFrame(cam, eye.at[0] + (x - eye.at[0]) * k, eye.at[1] + (y - eye.at[1]) * k)!;
  return [at[0] + (jitter * Math.sin(i * 7.3)) / 4096, at[1] + (jitter * Math.cos(i * 4.1)) / 1080];
};
const person = (n: number, where: (t: number) => XY, until: number, ab: XY = [125, 133], L = 120): Path => {
  const p: Path = { no: n, ball: false, t: [], u: [], v: [], h: [], ab, shirt: [] };
  for (let i = 0; i * STEP <= until; i++) {
    const [x, y] = where(i * STEP), foot = see([x, y, 0]), head = see([x, y, 1.75]);
    p.t.push(i * STEP); p.u.push(foot[0]); p.v.push(foot[1]); p.h.push(foot[1] - head[1]); p.shirt.push([L, ab[0], ab[1]]);
  }
  return p;
};
const ball = (n: number, from: number, to: number, where: (s: number) => number[], jitter = 0.6): Path => {
  const p: Path = { no: n, ball: true, t: [], u: [], v: [], h: [], ab: null, shirt: [] };
  for (let i = 0; from + i * STEP <= to + 1e-9; i++) {
    const at = see(where(i * STEP), jitter, i);
    p.t.push(from + i * STEP); p.u.push(at[0]); p.v.push(at[1] + 0.005); p.h.push(0.01); p.shirt.push(null);
  }
  return p;
};
const track = (track_no: number, side: "A" | "B" | null): VideoTrack => ({ id: String(track_no), track_no, team_side: side, role: "player", player_id: null, split_from: null, split_at: null, first_s: 0, seen_s: 60 }) as unknown as VideoTrack;

test("鏡頭位置：場邊、離地幾公尺", () => {
  assert.ok(eye.at[0] > 45 && eye.at[0] < 60 && eye.at[1] < -5 && eye.at[1] > -30 && eye.at[2] > 4 && eye.at[2] < 15, String(eye.at));
});

test("一般鏡頭（手機）也算得出鏡頭位置", () => {
  // 鏡頭在 (52, −20, 10) 往場中間看，焦距 = 半個畫面寬的 0.8 倍
  const at = [52, -20, 10], look = [0.02, 0.93, -0.36], n = Math.hypot(...look), f = look.map((v) => v / n), r = [f[1], -f[0], 0].map((v) => v / Math.hypot(f[0], f[1]));
  const down = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  const shot = (p: XY) => { const d = [p[0] - at[0], p[1] - at[1], -at[2]], c = (v: number[]) => d.reduce((s, x, i) => s + x * v[i], 0); return [0.5 + (0.4 * c(r)) / c(f), 0.5 + ((0.4 * c(down)) / c(f)) * (16 / 9)] as XY; };
  const ids = ["hf", "hn", "cf", "cn", "lpn", "lpf", "rpn", "rpf"];
  const fit = calibrate(ids.map((id) => { const [u, v] = shot(LANDMARKS.find((l) => l.id === id)!.at(FULL_SIZE)); return { id, u, v }; }), 16 / 9)!;
  const e = eyeOf(fit.camera)!;
  assert.ok(e && Math.hypot(e.at[0] - 52, e.at[1] + 20, e.at[2] - 10) < 1.5, String(e?.at));
});

test("高球：推算的最高點差不到 1.5 公尺，落點差不到 2 公尺；地滾球不會變成高球", () => {
  const A = person(1, () => [30, 20], 6), B = person(2, () => [62, 40], 6), C = person(3, () => [70, 15], 6), T = [track(1, "A"), track(2, "A"), track(3, "B")];
  const up = (s: number) => [30 + 16 * s, 20 + 10 * s, 0.3 + 9.8 * s - 4.905 * s * s];          // 2 秒、最高 5.2 公尺
  const roll = (s: number) => [62 + 6 * s, 40 - 18.75 * s, 0.11];
  const play = readBall([A, B, C, ball(1, 1.04, 3.04, up), ball(2, 3.84, 5.12, roll)], cam, T, no);
  assert.deepEqual(play.flights.map((f) => f.top > 0), [true, false]);
  assert.ok(Math.abs(play.flights[0].top - 5.2) < 1.5, `最高 ${play.flights[0].top}`);
  const mid = ballAt(play, 2.04, () => null)!, want = up(1);
  assert.equal(mid.how, "seen");
  assert.ok(Math.hypot(mid.at[0] - want[0], mid.at[1] - want[1]) < 2 && Math.abs(mid.z - want[2]) < 1.5, JSON.stringify(mid));
  assert.deepEqual(play.touches.map((t) => t.no), [1, 2, 3]);
  assert.ok(play.touches[0].air > 3 && play.touches[1].air === 0);
  assert.deepEqual(lastTouches(play, 3.5).map((t) => t.no), [1, 2]);
  const held = ballAt(play, 3.4, (n) => (n === 2 ? [62, 40] : null))!;      // 中間 0.8 秒看不到：在 2 號腳下
  assert.deepEqual([held.how, held.at], ["feet", [62, 40]]);
});

test("高球在空中不見：前後接成同一條拋物線；中間落地滾一段的、有人碰到的不接", () => {
  const A = person(1, () => [30, 20], 6), B = person(2, () => [78, 50], 6), T = [track(1, "A"), track(2, "A")];
  const up = (s: number) => [30 + 16 * s, 20 + 10 * s, 0.3 + 14.6 * s - 4.905 * s * s];         // 3 秒、最高 11 公尺
  const part = (from: number, to: number, where = up) => ball(from * 10, 1 + from, 1 + to, (s) => where(from + s));
  const play = readBall([A, B, part(0, 0.8), part(2.24, 2.96)], cam, T, no);
  assert.equal(play.flights.length, 1);
  const mid = ballAt(play, 2.5, () => null)!, want = up(1.5);
  assert.ok(mid.how === "guess" && !mid.px && Math.hypot(mid.at[0] - want[0], mid.at[1] - want[1]) < 3 && Math.abs(mid.z - want[2]) < 2, JSON.stringify([mid, want]));
  assert.ok(play.seen < 1.7 && ballAt(play, 1.4, () => null)!.how === "seen");
  const header = person(3, () => [46, 30], 6);                                                    // 不見之前剛好有人在旁邊：可能是他頂的
  const low = (s: number) => [30 + 16 * s, 20 + 10 * s, 0.11];
  assert.ok(readBall([A, B, part(0, 0.8, low), part(2.24, 2.96, low)], cam, T, no).flights.length === 2);
  assert.ok(readBall([A, header, part(0, 0.96, low), part(2.24, 2.96)], cam, [...T, track(3, "B")], no).flights.length === 2);
});

test("一直都在的備用球不算球；看不到又接不上就不畫", () => {
  const spare = ball(9, 0, 6, () => [90, 5, 0.11], 0), T = [track(1, "A")];
  assert.equal(readBall([person(1, () => [30, 20], 6), spare], cam, T, no).flights.length, 0);
  const far = readBall([ball(1, 0, 1.04, (s) => [20 + 15 * s, 30, 0.11]), ball(2, 6, 7.04, (s) => [80 - 15 * s, 30, 0.11])], cam, T, no);
  assert.equal(far.flights.length, 2);
  assert.equal(ballAt(far, 3, () => null), null);
});

test("場外又沒有人碰的不算球；滾出界、有人碰到的還是算", () => {
  const T = [track(1, "A")], people = [person(1, () => [30, 4], 6)];
  const spare = ball(7, 1, 2, (s) => [80 + s, -5 - 2 * s, 0.11]);                    // 近邊線外 5 公尺滾動的備用球
  const sky: Path = { ...ball(8, 1, 2, (s) => [50 + s, 30, 0.11]), v: Array.from({ length: 13 }, (_, i) => 0.02 + 0.002 * i) };      // 地平線以上（樹、看台）
  for (const p of [spare, sky]) assert.equal(readBall([...people, p], cam, T, no).flights.length, 0);
  const out = readBall([...people, ball(9, 1, 2, (s) => [30, 4 - 12 * s, 0.11])], cam, T, no);
  assert.deepEqual([out.flights.length, out.touches.map((t) => t.no)], [1, [1]]);
});

test("守門員：離球門最近、穿得不一樣；跑到更裡面的前鋒不算；守的是自己那隊的球門", () => {
  const wob = (t: number) => Math.sin(t), A: XY = [125, 133], B: XY = [155, 139];
  const team = (n0: number, x: number, ab: XY) => [0, 1, 2, 3].map((i) => person(n0 + i, (t) => [x + 4 * i + wob(t), 12 + 14 * i], 40, ab));
  const gk = person(20, (t) => [8 + 4 * wob(t / 3), 34], 40, [112, 125]);
  const striker = person(30, (t) => (t > 10 && t < 20 ? [2, 30] : [40, 30]), 40, B);
  const paths = [...team(1, 25, A), ...team(5, 55, B), gk, striker], T = [1, 2, 3, 4].map((n) => track(n, "A")).concat([5, 6, 7, 8, 30].map((n) => track(n, "B")), track(20, null));
  const spans = findKeepers(paths, cam, T, no);
  assert.deepEqual(spans.map((s) => [s.no, s.side, s.team]), [[20, "left", "A"]]);
  assert.ok(spans[0].to - spans[0].from >= 38 && keeperAt(spans, 20, 15) && !keeperAt(spans, 30, 15));
  assert.deepEqual(findKeepers(paths, cam, T, (n) => n === 20), []);      // 已經知道是別人（例如主審）就不算
});

test("誰在控球：球跟著他跑才算，滾過旁邊的不算；守門員抱在手上看得出來", () => {
  const run = (t: number): XY => [30 + 4 * t, 20], A = person(1, run, 8), B = person(2, () => [66, 24], 8), GK = person(3, (t) => [85 + t, 34], 8), T = [track(1, "A"), track(2, "B"), track(3, "B")];
  const carry = ball(1, 0, 3.04, (s) => [30.4 + 4 * s, 19.8, 0.11]), pass = ball(2, 3.12, 5.04, (s) => [42.9 + 25 * s, 19.8 + 7.5 * s, 0.11]), held = ball(3, 5.6, 7.6, (s) => [90.6 + s, 34, 1.2]);
  const play = readBall([A, B, GK, carry, pass, held], cam, T, no);
  assert.deepEqual(play.holds.map((h) => [h.no, h.up, h.out]), [[1, false, false], [3, true, false]], JSON.stringify(play.holds));
  assert.equal(holdAt(play, 1.5)?.no, 1);
  assert.equal(holdAt(play, 4.2), null);
});

test("有人碰一下、球換方向，那幾格沒看到：沿著兩條線走到碰頭的地方；那裡沒有人就不猜", () => {
  const kid = person(1, () => [50, 30], 5), far = person(1, () => [70, 50], 5), T = [track(1, "A")];
  const come = (s: number) => [40 + 8 * s, 30, 0.11], leave = (s: number) => [50, 30 + 8 * (s + 0.35), 0.11];      // 1.25 秒後碰到 (50, 30)，直角往上踢
  const parts = [ball(1, 1, 1.96, come), ball(2, 2.6, 3.6, leave)];
  const play = readBall([kid, ...parts], cam, T, no), mid = ballAt(play, 2.25, () => null)!;
  assert.ok(Math.hypot(mid.at[0] - 50, mid.at[1] - 30) < 0.8, String(mid.at));
  assert.equal(mid.how, "guess");
  assert.equal(readBall([far, ...parts], cam, T, no).bends!.length, 0);
});

test("高球飛過時畫面上有人擋在前面、又有一截沒看到：從落地點接到落地點；落點準，直直滾的球不會變成高球", () => {
  const up = (s: number) => [38 + 15 * s, 46 + 4 * s, 0.11 + 13.2 * s - 4.905 * s * s], top = 0.11 + 13.2 ** 2 / 19.62;      // 2.69 秒、最高 9 公尺
  const kicker = person(1, () => [38, 46.5], 6), under = person(2, () => [up(2.2)[0], 34], 6), T = [track(1, "A"), track(2, "B")], bounce = (s: number) => [78.4 + 2 * s, 56.8, 0.11 + 5 * s - 4.905 * s * s];
  const play = readBall([kicker, under, ball(1, 1.04, 2.0, up), ball(2, 2.64, 3.76, (s) => up(1.6 + s)), ball(3, 3.76, 4.72, bounce)], cam, T, no);
  const high = play.flights.find((f) => f.top > 5)!;
  assert.ok(high && Math.abs(high.top - top) < 1.5, JSON.stringify(play.flights.map((f) => [f.from, f.to, f.top])));
  for (const t of [1.6, 2.3, 3.2]) { const b = ballAt(play, t, () => null)!, want = up(t - 1.04); assert.ok(Math.hypot(b.at[0] - want[0], b.at[1] - want[1]) < 3 && Math.abs(b.z - want[2]) < 1.5, `${t} ${JSON.stringify(b)} ${want}`); }
  const roll = readBall([kicker, under, ball(1, 1.04, 3.04, (s) => [38 + 14 * s, 46 + 4 * s, 0.11])], cam, T, no);
  assert.deepEqual(roll.flights.map((f) => f.top), roll.flights.map(() => 0));
});

test("高球落地彈起來、還在空中就被踢走：中間照彈起來的高度算，從踢的人身上飛出去，不會往外跳好幾公尺再跳回來", () => {
  const slow = (s: number) => (1 - Math.exp(-0.2 * s)) / 0.2, first = (s: number) => [38 + 18 * slow(s), 46 + 3 * slow(s), 13.2 * s - 4.905 * s * s], T1 = 13.2 / 4.905, land = first(T1);
  const hop = (s: number) => [land[0] + 4 * s, land[1] - 1.5 * s, 4.6 * s - 4.905 * s * s], T2 = 0.76, hit = hop(T2);          // 0.76 秒後離地 0.7 公尺，被跑過來的人踢走
  const back = (s: number) => [hit[0] - 14 * slow(s), hit[1] - 4 * slow(s), hit[2] + 11 * s - 4.905 * s * s];
  const all = (s: number) => (s < T1 ? first(s) : s < T1 + T2 ? hop(s - T1) : back(s - T1 - T2));
  const kicker = person(1, () => [38, 46.5], 8), other = person(2, (t) => [hit[0] + 0.3 + 5 * Math.abs(t - 1.04 - T1 - T2), hit[1] - 0.2], 8), T = [track(1, "A"), track(2, "B")];
  const play = readBall([kicker, other, ball(1, 1.04, 1.04 + T1 + T2 + 2.32, all)], cam, T, no);
  let was: number[] | null = null;
  for (let t = 1.2; t < 1.04 + T1 + T2 + 2.2; t += 0.08) {
    const b = ballAt(play, t, () => null)!, want = all(t - 1.04);
    assert.ok(Math.hypot(b.at[0] - want[0], b.at[1] - want[1]) < 3, `${t.toFixed(2)} ${b.at} ${want}`);
    assert.ok(!was || Math.hypot(b.at[0] - was[0], b.at[1] - was[1]) < 0.08 * 38, `${t.toFixed(2)} 跳了`);
    was = b.at;
  }
});
