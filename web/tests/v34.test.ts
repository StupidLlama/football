// v3.4：影片開頭的空白、淡草地上的球衣顏色、一隊最多 11 個人、看不到球時不先跑、格線。
import assert from "node:assert/strict";
import { test } from "node:test";
import { ballAt, type BallPlay } from "../lib/ball.ts";
import { gapOf, toPlayed, toResult } from "../lib/film-time.ts";
import { findKeepers, keeperAt } from "../lib/keeper.ts";
import { recent, smoothLine, type Path } from "../lib/livemap.ts";
import { PLAYER, readMarks } from "../lib/match-roles.ts";
import { calibrate, FULL_SIZE, gridLines, gridMarks, LANDMARKS, toFrame, type XY } from "../lib/pitch.ts";
import { paleGround, teamShirt, type Pixels, type RGB } from "../lib/shirt.ts";
import { findExtras, findFlips } from "../lib/squads.ts";
import { unsureSpots } from "../lib/unsure.ts";
import type { VideoTrack } from "../lib/video.ts";

test("影片開頭的空白：換算來回一樣，沒有空白或量錯就不動", () => {
  assert.equal(gapOf(0.981), 0.981);
  for (const v of [0, 0.01, 40, NaN, -1]) assert.equal(gapOf(v), 0);
  assert.equal(toResult(toPlayed(10, 0.981), 0.981), 10);
  assert.equal(toResult(0.5, 0.981), 0);      // 還在播空白：分析時間停在 0
});

const picture = (shirt: RGB, ground: RGB): Pixels => {
  const width = 64, height = 106, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) (x >= 25 && x < 39 && y >= 28 && y < 80 ? shirt : ground).forEach((v, k) => { data[(y * width + x) * 4 + k] = v; });
  return { data, width, height };
};
test("淡草地（132831）：藍球衣還是藍的、黃的還是黃的；平常的草地照原本的方法", () => {
  const pale: RGB = [134, 152, 139], hex = (c: RGB) => { const p = picture(c, pale), h = teamShirt([p, p, p])!; return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); };
  assert.deepEqual(hex([60, 120, 215]), [60, 120, 215]);
  assert.deepEqual(hex([225, 205, 90]), [225, 205, 90]);
  assert.equal(paleGround(picture([60, 120, 215], [89, 120, 65])), null);
  assert.equal(paleGround(picture([60, 120, 215], [120, 118, 122])), null);      // 跑道
});

// ---------- 一隊最多 11 個人 ----------

const at0 = (id: string) => LANDMARKS.find((l) => l.id === id)!.at(FULL_SIZE);
const PANO: Record<string, XY> = { nl: [108.5, 598], fl: [1156.5, 216.5], hf: [2034, 154], fr: [2895, 196.5], nr: [3936, 550], hn: [2130, 714], lpn: [712.5, 453.5], lpf: [1294, 224], rpf: [2767.5, 206.5], rpn: [3363.5, 421] };
const cam = calibrate(Object.entries(PANO).map(([id, [x, y]]) => ({ id, u: x / 4096, v: y / 1080 })), 4096 / 1080)!.camera;
const RED: XY = [156, 140], BLUE: XY = [128, 110], GREEN: XY = [118, 135];
const person = (no: number, where: (t: number) => XY, shirt: (t: number) => XY, from = 0, to = 60): Path => {
  const p: Path = { no, ball: false, t: [], u: [], v: [], h: [], ab: shirt(from), shirt: [] };
  for (let i = Math.round(from * 5); i <= to * 5; i++) {
    const t = i / 5, f = toFrame(cam, ...where(t))!;
    p.t.push(t); p.u.push(f[0]); p.v.push(f[1]); p.h.push(0.05); p.shirt.push([120, ...shirt(t)]);
  }
  return p;
};
const track = (track_no: number, team_side: "A" | "B"): VideoTrack => ({ id: `t${track_no}`, track_no, team_side, role: "player", player_id: null, split_from: null, split_at: null, first_s: 0, seen_s: 60 }) as unknown as VideoTrack;
const run = (x: number, y: number) => (t: number): XY => [x + 6 * Math.sin(t / 4 + x), y + 5 * Math.cos(t / 5 + y)];
const eleven = (first: number, x: number, c: XY) => Array.from({ length: 11 }, (_, i) => person(first + i, run(x + 9 * (i % 4), 14 + 5 * (i % 9)), () => c));
const A = eleven(1, 20, RED), B = eleven(21, 50, BLUE), listed = [...A.map((p) => track(p.no, "A")), ...B.map((p) => track(p.no, "B"))];
const who = (sure: number[] = []) => ({ side: (p: Path) => (p.no < 20 || p.no >= 40 ? "A" as const : "B" as const), keeper: () => false, sure: (no: number) => sure.includes(no) });

test("剛好 11 個人不動；第 12 個是在角落熱身的人 → 只有他變成不確定，也只問他", () => {
  assert.deepEqual(findExtras([...A, ...B], cam, listed, who()).ask, []);
  const sub = person(41, (t) => [3 + Math.sin(t), 64], () => RED), paths = [...A, ...B, sub], tracks = [...listed, track(41, "A")];
  const x = findExtras(paths, cam, tracks, who());
  assert.deepEqual(x.ask.map((q) => [q.no, q.side]), [[41, "A"]]);
  assert.ok(x.drop(sub, 30) && !paths.some((p) => p !== sub && x.drop(p, 30)));
  assert.deepEqual(findExtras(paths, cam, tracks, who([41])).ask, []);      // 球隊管理員說他是球員
  const note = unsureSpots([], [], [], x.ask, () => "我們這隊");
  assert.ok(note[0].text.includes("我們這隊超過 11 個人") && note[0].anchor === "ask-extra");
});

test("第 12 個人每個地方都像球員 → 不硬猜，誰都不改", () => {
  const twelfth = person(42, run(40, 30), () => RED);
  const x = findExtras([...A, ...B, twelfth], cam, [...listed, track(42, "A")], who());
  assert.deepEqual(x.ask, []);
});

test("編號中途跳到對手身上：那幾秒照衣服換隊；整個編號都像另一隊（球隊管理員移的）就聽他的", () => {
  const mixed = person(1, run(30, 30), (t) => (t < 40 ? RED : BLUE)), moved = person(2, run(35, 35), () => BLUE), paths = [mixed, moved, ...A.slice(2), ...B];
  const flips = findFlips(paths, listed, who().side);
  assert.ok(flips.get(mixed)?.has(50) && !flips.get(mixed)?.has(20) && !flips.has(moved));
});

test("守門員往前站到中場附近，衣服一樣就還是守門員", () => {
  const gk = person(41, (t) => (t < 30 ? [6, 34] : [44, 34]), () => GREEN), keepers = findKeepers([...A, ...B, gk], cam, [...listed, track(41, "A")], () => false);
  assert.ok(keeperAt(keepers, 41, 10) && keeperAt(keepers, 41, 45));
});

test("「是球員」存得起來；不認得的還是丟掉", () => {
  assert.deepEqual(readMarks(JSON.stringify({ marks: { 7: PLAYER, 8: "XX" } })).marks, { 7: PLAYER });
});

// ---------- 球、格線 ----------

test("看不到球的那一秒：先留在最後碰到的人腳下，來得及的時候才出發，不會慢慢滑過去", () => {
  const seg = (from: number, to: number, at: XY, start: number | null, end: number | null) => ({ from, to, spots: [], start: start ? { no: start, at } : null, end: end ? { no: end, at } : null, pos: () => [...at, 0.11], top: 0 });
  const play = { flights: [seg(0, 1, [30, 30], null, 1), seg(2.2, 3, [37, 30], 2, null)], touches: [], seen: 1.8 } as unknown as BallPlay, feet = (no: number): XY => (no === 1 ? [30, 30] : [37, 30]);
  const early = ballAt(play, 1.5, feet)!, late = ballAt(play, 2, feet)!;
  assert.deepEqual([early.how, early.no, early.at], ["near", 1, [30, 30]]);
  assert.ok(late.how === "guess" && late.at[0] > 31 && late.at[0] < 37);
  assert.ok(Math.abs(ballAt(play, 2.199, feet)!.at[0] - 37) < 0.1);
});

test("球在同一個地方再出現 → 中間一直停在那裡；離太遠或不見太久就說看不到", () => {
  const seg = (from: number, to: number, at: XY) => ({ from, to, spots: [], start: null, end: { no: 9, at }, pos: () => [...at, 0.11], top: 0 });
  const play = (gap: number, x: number) => ({ flights: [seg(0, 1, [30, 30]), seg(1 + gap, 40 + gap, [x, 30])], touches: [], seen: 1 }) as unknown as BallPlay, walks = (): XY => [44, 30];
  for (const t of [1.5, 5, 8.9]) assert.deepEqual([ballAt(play(8, 31), t, walks)?.how, ballAt(play(8, 31), t, walks)?.at], ["stay", [30, 30]]);
  assert.equal(ballAt(play(8, 36), 5, walks), null);
  assert.equal(ballAt(play(50, 31), 20, walks), null);
});

test("格線對齊場上原本的線：禁區、球門區的角都在格線上，左右、上下對稱", () => {
  const { x, y } = gridMarks(FULL_SIZE), on = (list: number[], v: number) => list.some((w) => Math.abs(w - v) < 1e-9);
  for (const id of ["lpn", "lpf", "rpn", "rpf"]) assert.ok(on(x, at0(id)[0]) && on(y, at0(id)[1]), id);
  for (const id of ["lgn", "rgf"]) assert.ok(on(y, at0(id)[1]), id);
  assert.ok(x.every((v) => on(x, 105 - v)) && y.every((v) => on(y, 68 - v)));
  assert.equal(gridLines(FULL_SIZE).length, x.length + y.length);
});

test("跑動的線：頭尾不動、抖動變小、看不到的地方斷開", () => {
  const zig: XY[] = Array.from({ length: 21 }, (_, i) => [i, i % 2 ? 1 : -1]);
  const out = smoothLine(zig, 4);
  assert.deepEqual([out[0], out[20]], [zig[0], zig[20]]);
  assert.ok(out.slice(4, 17).every(([x, y], i) => Math.abs(x - (i + 4)) < 1e-9 && Math.abs(y) < 0.3));
  const parts = recent(10, 5, 0.5, (t) => (t > 6.9 && t < 8.1 ? null : [t, 0]));
  assert.deepEqual(parts.map((l) => [l[0][0], l[l.length - 1][0]]), [[5, 6.5], [8.5, 10]]);
});
