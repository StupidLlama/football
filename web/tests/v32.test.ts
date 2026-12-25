// v3.2 影片＋即時球場圖：場地校正（lib/pitch.ts）和「這一秒每個人在哪」（lib/livemap.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { dotsAt, footAt, lowerBound, matchRate, PathReader, pathTeams, sideRoles, splitNumber } from "../lib/livemap.ts";
import { calibrate, FULL_SIZE, LANDMARKS, toFrame, toPitch, type Click, type XY } from "../lib/pitch.ts";
import type { VideoTrack } from "../lib/video.ts";

// SoccerTrack v2 的 118577 全景畫面（4096×1080），人工量的白線交點（像素）
const PANO: Record<string, XY> = {
  nl: [108.5, 598], lpn0: [435, 474], lpn: [712.5, 453.5], lpf: [1294, 224], lpf0: [1042, 255], lgn: [729, 385.5], lgf: [992.5, 288],
  fl: [1156.5, 216.5], fr: [2895, 196.5], rpf: [2767.5, 206.5], rpf0: [3017.5, 232], rgf: [3066.5, 263.5], rgn: [3336, 354],
  rpn: [3363.5, 421], rpn0: [3620, 435], nr: [3936, 550], hf: [2034, 154], cf: [2044, 209], cn: [2058.5, 295.5], hn: [2130, 714],
};
const TEN = ["nl", "fl", "hf", "fr", "nr", "hn", "lpn", "lpf", "rpf", "rpn"];
const ASPECT = 4096 / 1080;
const click = (id: string, from = id): Click => ({ id, u: PANO[from][0] / 4096, v: PANO[from][1] / 1080 });
const real = (id: string) => LANDMARKS.find((l) => l.id === id)!.at(FULL_SIZE);
const gap = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const camera = () => calibrate(TEN.map((id) => click(id)), ASPECT)!.camera;

test("真的全景畫面：點 10 個，沒點的交點平均差不到 0.6 公尺", () => {
  const cam = camera(), rest = Object.keys(PANO).filter((id) => !TEN.includes(id));
  const off = rest.map((id) => gap(toPitch(cam, PANO[id][0] / 4096, PANO[id][1] / 1080)!, real(id)));
  assert.ok(off.reduce((a, b) => a + b) / off.length < 0.6, `平均 ${off.reduce((a, b) => a + b) / off.length}`);
  assert.ok(Math.max(...off) < 1.5);
});

test("畫面 → 球場 → 畫面會回到原來的地方", () => {
  const cam = camera();
  for (const [x, y] of Object.values(PANO)) {
    const at = toPitch(cam, x / 4096, y / 1080)!, back = toFrame(cam, at[0], at[1])!;
    assert.ok(Math.hypot(back[0] * 4096 - x, back[1] * 1080 - y) < 0.5);
  }
});

test("點錯一個會被抓出來；點對的時候不會亂報", () => {
  const ids = [...TEN, "cf", "cn"];
  assert.equal(calibrate(ids.map((id) => click(id)), ASPECT)!.suspect, null);
  assert.equal(calibrate(ids.map((id) => click(id, id === "lpn" ? "lgn" : id)), ASPECT)!.suspect, "lpn");
});

test("一般手機拍的畫面（沒有彎）也算得準", () => {
  // 站在近邊線外 25 公尺、高 12 公尺，往球場中間看的針孔相機
  const pose = ([X, Y]: XY): XY => {
    const dx = X - 52.5, dy = Y + 25, a = Math.atan2(12, 59), depth = dy * Math.cos(a) + 12 * Math.sin(a), down = 12 * Math.cos(a) - dy * Math.sin(a);
    return [0.5 + (0.5 * dx) / depth, 0.5 + (0.5 * (16 / 9) * down) / depth];
  };
  const fit = calibrate(TEN.map((id) => { const [u, v] = pose(real(id)); return { id, u, v }; }), 16 / 9)!;
  assert.ok(fit);
  for (const at of [[30, 20], [70, 50], [52.5, 34]] as XY[]) { const [u, v] = pose(at); assert.ok(gap(toPitch(fit.camera, u, v)!, at) < 0.5); }
});

test("點太少、或全部在同一條線上：不算，不給假的答案", () => {
  assert.equal(calibrate(TEN.slice(0, 5).map((id) => click(id)), ASPECT), null);
  assert.equal(calibrate(["nl", "hn", "nr"].flatMap((id) => [click(id), click(id)]), ASPECT), null);
});

// ---------- 追蹤結果 ----------

const HEAD = "t,track,kind,x,y,w,h,conf,r,g,b,look,emb\n";
/** 站在球場 (X, Y) 的人在 CSV 裡的一行；ab = 上衣色調。 */
function row(t: number, no: number, at: XY, ab = "", kind = "player"): string {
  const [u, v] = toFrame(camera(), at[0], at[1])!;
  return `${t},${no},${kind},${u},${v - 0.02},0.01,0.04,0.9,1,2,3,${ab && `50 ${ab} 0 0 0 0 0 0`},\n`;
}
const read = (text: string) => { const r = new PathReader(); r.push(text); return r.done(); };
const track = (no: number, more: Partial<VideoTrack> = {}) => ({ track_no: no, team_side: "A", first_s: 0, player_id: null, role: "player", split_from: null, split_at: null, ...more }) as VideoTrack;

test("CSV 切成任意大小的塊，讀出來都一樣；不是追蹤結果就說不是", () => {
  const text = HEAD + row(0, 1, [10, 10], "40 20") + row(0.1, 1, [11, 10], "40 20") + row(0, 2, [50, 30]) + "壞掉的一行\n" + row(0.2, 1, [12, 10], "40 20").trimEnd();
  const whole = read(text), r = new PathReader();
  for (let i = 0; i < text.length; i += 7) r.push(text.slice(i, i + 7));
  assert.deepEqual(r.done(), whole);
  assert.equal(whole.find((p) => p.no === 1)!.t.length, 3);
  assert.deepEqual(whole.find((p) => p.no === 1)!.ab, [40, 20]);
  assert.throws(() => read("姓名,分數\n甲,3\n"), /not-tracks/);
  assert.throws(() => read(""), /not-tracks/);
});

test("腳的位置：前後平均不抖；超過 0.25 秒沒看到就不畫", () => {
  const [p] = read(HEAD + [0, 0.1, 0.2, 2].map((t) => row(t, 1, [10 + t, 10])).join(""));
  assert.equal(lowerBound(p.t, 0.15), 2);
  assert.ok(footAt(p, 0.1));
  assert.equal(footAt(p, 1), null);
  assert.ok(footAt(p, 2));
});

test("這一刻每個人在球場上哪裡；場外遠處的人和不動的備用球不畫", () => {
  const t = [0, 0.5, 1, 1.5, 2], cam = camera();
  const paths = read(HEAD + t.map((s) => row(s, 1, [30, 20]) + row(s, 2, [52, -3]) + row(s, 3, [52, -9]) + row(s, 8, [80, 5], "", "ball") + row(s, 9, [40 + 5 * s, 34], "", "ball")).join(""));
  const dots = dotsAt(paths, 1, cam, [], () => "other");
  assert.deepEqual(dots.filter((d) => !d.ball).map((d) => d.no).sort(), [1, 2]);
  assert.ok(gap(dots.find((d) => d.no === 1)!.at, [30, 20]) < 0.1);
  assert.deepEqual(dots.filter((d) => d.ball).map((d) => d.no), [9]);
});

test("切過的編號：切點以後換成新編號，切兩次也對", () => {
  const tr = [track(3), track(101, { split_from: 3, split_at: 10 }), track(102, { split_from: 101, split_at: 20 }), track(103, { split_from: 3, split_at: 5 })];
  assert.deepEqual([4, 7, 12, 25].map((t) => splitNumber(3, t, tr)), [3, 103, 101, 102]);
  assert.equal(splitNumber(7, 99, tr), 7);
});

test("隊伍：照網站的分隊；沒列在網站上的碎片看上衣顏色，不像就不猜", () => {
  const line = (no: number, ab: string) => row(0, no, [30, 20], ab) + row(0.1, no, [30, 20], ab);
  const paths = read(HEAD + line(1, "40 20") + line(2, "0 0") + line(3, "38 19") + line(4, "20 10") + line(5, "0 1"));
  const tr = [track(1), track(2, { team_side: "B" }), track(5, { team_side: "B", role: "other" })];
  const of = (our: "A" | "B" | null) => { const f = pathTeams(paths, tr, our); return paths.map((p) => f(p, 0)); };
  assert.deepEqual(of("A"), ["ours", "theirs", "ours", "other", "other"]);
  assert.deepEqual(of("B"), ["theirs", "ours", "theirs", "other", "other"]);
  assert.deepEqual(of(null), ["A", "B", "A", "other", "other"]);
});

test("選到別次分析的檔案看得出來", () => {
  const paths = read(HEAD + row(5, 1, [30, 20]) + row(9, 2, [30, 20]));
  assert.equal(matchRate(paths, [track(1, { first_s: 5 }), track(2, { first_s: 9 }), track(101, { split_from: 1, split_at: 6 })]), 1);
  assert.equal(matchRate(paths, [track(1, { first_s: 60 }), track(2, { first_s: 80 })]), 0);
});

test("一直在邊線或場外的人：邊審、替補挑得出來，球員不會被誤認", () => {
  const cam = camera(), secs = Array.from({ length: 41 }, (_, i) => i * 0.4);   // 16 秒
  const walk = (no: number, at: (s: number) => XY) => secs.map((s) => row(s, no, at(s))).join("");
  const paths = read(HEAD
    + walk(1, (s) => [60 + s, -0.5])                           // 邊審：貼著近邊線、在半場裡跑
    + walk(2, () => [52, 70])                                  // 替補：場外不動
    + walk(3, (s) => [30 + s, s < 6 ? 1 : 20])                 // 邊鋒：貼邊線一陣子又進場
    + walk(4, () => [0.5, 34])                                 // 守門員站在球門線上
    + walk(5, (s) => [20 + 4 * s, 67.5])                       // 沿著邊線跑過半場：不是邊審
    + secs.filter((s) => s < 3).map((s) => row(s, 6, [40, 0])).join(""));   // 丟球：時間太短不猜
  assert.deepEqual([...sideRoles(paths, cam, [])], [[1, "assistant"], [2, "outside"], [5, "outside"]]);
});

test("切開的編號分開看：前半是球員、後半是場邊的人", () => {
  const cam = camera(), secs = Array.from({ length: 101 }, (_, i) => i * 0.2);
  const paths = read(HEAD + secs.map((s) => row(s, 1, s < 10 ? [40 + s, 30] : [40, 70])).join(""));
  assert.deepEqual([...sideRoles(paths, cam, [track(1), track(101, { split_from: 1, split_at: 10 })])], [[101, "outside"]]);
});
