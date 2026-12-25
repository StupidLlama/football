// v3.2 影片＋即時球場圖：場地校正（lib/pitch.ts）和「這一秒每個人在哪」（lib/livemap.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { dotsAt, footAt, lowerBound, matchRate, PathReader, pathTeams, sideRoles, splitNumber } from "../lib/livemap.ts";
import { calibrate, FULL_SIZE, LANDMARKS, toFrame, toPitch, type Click, type XY } from "../lib/pitch.ts";
import { clearMoment, doubles, toName } from "../lib/naming.ts";
import { findReferee, oddness, refereeAt, refereePlan, sideOf, teamKits } from "../lib/referee.ts";
import { isGrass, shirtLight, teamShirt, type Pixels, type RGB } from "../lib/shirt.ts";
import { teamSides, type VideoTrack } from "../lib/video.ts";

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
const CAMERA = calibrate(TEN.map((id) => click(id)), ASPECT)!.camera;      // 算一次就好：row() 每一行都要用
const camera = () => CAMERA;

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

test("這一刻每個人在球場上哪裡；場外遠處的人不畫，球另外算（lib/ball.ts）", () => {
  const t = [0, 0.5, 1, 1.5, 2], cam = camera();
  const paths = read(HEAD + t.map((s) => row(s, 1, [30, 20]) + row(s, 2, [52, -3]) + row(s, 3, [52, -9]) + row(s, 8, [80, 5], "", "ball") + row(s, 9, [40 + 5 * s, 34], "", "ball")).join(""));
  const dots = dotsAt(paths, 1, cam, [], () => "other");
  assert.deepEqual(dots.map((d) => d.no).sort(), [1, 2]);
  assert.ok(gap(dots.find((d) => d.no === 1)!.at, [30, 20]) < 0.1);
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

test("邊審站斜對角：站錯半場的不是，站著沒跑的也認得；同一條線同時只有一個", () => {
  const cam = camera(), secs = Array.from({ length: 101 }, (_, i) => i * 0.4);   // 40 秒
  const walk = (no: number, at: (s: number) => XY, from = 0, to = 40) => secs.filter((s) => s >= from && s <= to).map((s) => row(s, no, at(s))).join("");
  const paths = read(HEAD
    + walk(1, (s) => [60 + s, -0.5])                           // 近邊線、右半
    + walk(2, (s) => [10 + s, 67.5], 0, 15)                    // 遠邊線、左半
    + walk(3, () => [45, 67.2], 18, 40)                        // 同一個人換了編號，站著等
    + walk(4, () => [30, 68.5], 20, 38)                        // 同時站在旁邊的替補
    + walk(5, (s) => [60 + s, 67.5], 0, 20));                  // 遠邊線、右半熱身的人
  assert.deepEqual([...sideRoles(paths, cam, [])].sort((a, b) => a[0] - b[0]), [[1, "assistant"], [2, "assistant"], [3, "assistant"], [4, "outside"], [5, "outside"]]);
});

test("切開的編號分開看：前半是球員、後半是場邊的人", () => {
  const cam = camera(), secs = Array.from({ length: 101 }, (_, i) => i * 0.2);
  const paths = read(HEAD + secs.map((s) => row(s, 1, s < 10 ? [40 + s, 30] : [40, 70])).join(""));
  assert.deepEqual([...sideRoles(paths, cam, [track(1), track(101, { split_from: 1, split_at: 10 })])], [[101, "outside"]]);
});

// ---------- 主審 ----------

/** 一場小比賽：紅隊、米色隊各 3 人，一個黑衣主審。每 0.2 秒一格。shirt(t) 回傳那一刻上衣的 Lab。 */
const RED = "95 156 140", BEIGE = "126 125 132", BLACK = "55 125 125";
const shade = (lab: string, k: number) => { const [L, a, b] = lab.split(" ").map(Number); return `${L * k} ${a} ${b}`; };
function game(people: { no: number; from?: number; to?: number; at: (s: number) => XY; shirt: (s: number) => string }[], length = 60) {
  const cam = camera();
  let text = HEAD;
  for (const p of people) for (let i = 0; i <= length * 5; i++) {
    const t = i / 5;
    if (t < (p.from ?? 0) || t > (p.to ?? length)) continue;
    const at = p.at(t), [u, v] = toFrame(cam, at[0], at[1])!;
    text += `${t},${p.no},player,${u},${v - 0.02},0.01,0.04,0.9,1,2,3,${p.shirt(t)} 0 0 0 0 0 0,\n`;
  }
  return { cam, paths: read(text) };
}
// 球員跑進影子裡會暗三成（跟主審一樣暗的程度，但顏色還是紅的／米色的）
const squad = [1, 2, 3].map((no) => ({ no, at: (s: number): XY => [30 + 8 * no + 5 * Math.sin(s / 5 + no), 10 * no + 5], shirt: (s: number) => shade(RED, Math.sin(s / 4 + no) > 0.5 ? 0.7 : 1) }))
  .concat([4, 5, 6].map((no) => ({ no, at: (s: number): XY => [30 + 6 * no + 5 * Math.cos(s / 5 + no), 8 * no], shirt: (s: number) => shade(BEIGE, Math.sin(s / 4 + no) > 0.5 ? 0.75 : 1) })));
const listed = () => [1, 2, 3, 4, 5, 6].map((no) => track(no, { id: `t${no}`, team_side: no <= 3 ? "B" : "A" }));
const refAt = (s: number): XY => [40 + 10 * Math.sin(s / 8), 34];

test("主審：場內穿得跟兩隊都不一樣的那一個；球員跑進影子裡不會被當成主審", () => {
  const { cam, paths } = game([...squad, { no: 9, at: refAt, shirt: () => BLACK }]);
  const spans = findReferee(paths, cam, listed());
  assert.deepEqual(spans.map((s) => s.no), [9]);
  assert.ok(spans[0].from <= 1 && spans[0].to >= 58);
  assert.equal(refereeAt(spans, 30), 9);
  const kits = teamKits(paths, listed())!;
  assert.ok(oddness([55, 125, 125], kits) > 1.2 && oddness([95 * 0.7, 156, 140], kits) <= 1.01);
});

test("編號跳到主審身上：找得到接續的編號，建議從那一刻切開", () => {
  const { cam, paths } = game([...squad, { no: 9, to: 25, at: refAt, shirt: () => BLACK },
    { no: 8, at: (s) => (s < 25 ? [60, 50] : refAt(s)), shirt: (s) => (s < 25 ? RED : BLACK) }]);
  const tr = [...listed(), track(8, { id: "t8", team_side: "B" }), track(9, { id: "t9" })], spans = findReferee(paths, cam, tr);
  assert.deepEqual(spans.map((s) => s.no), [9, 8]);
  const plan = refereePlan(spans, paths, tr);
  assert.deepEqual(plan.whole.map((t) => t.track_no), [9]);
  assert.deepEqual(plan.cuts.map((c) => [c.track.track_no, c.refFirst]), [[8, false]]);
  assert.ok(Math.abs(plan.cuts[0].at - 25) <= 2);
  assert.equal(sideOf(8, paths, tr, 0, plan.cuts[0].at), "B");
});

test("守門員、跑進場的醫護、一群人圍在一起：都不當主審", () => {
  const keeper = { no: 10, at: (s: number): XY => [6 + 2 * Math.sin(s), 34], shirt: () => "80 95 140" };
  assert.deepEqual(findReferee(game([...squad, keeper]).paths, camera(), listed()), []);
  const medic = { no: 11, from: 20, at: (s: number): XY => [50, Math.min(30, (s - 20) * 4)], shirt: () => BLACK };
  assert.deepEqual(findReferee(game([...squad, medic]).paths, camera(), listed()), []);
  const staff = [21, 22, 23, 24].map((no) => ({ no, at: (): XY => [40 + no - 20, 30], shirt: () => "60 122 110" }));
  assert.deepEqual(findReferee(game([...squad, ...staff]).paths, camera(), listed()), []);
  assert.deepEqual(findReferee(game(squad).paths, camera(), []), []);   // 還不知道兩隊長怎樣：不猜
});

// ---------- 選隊伍時的球衣顏色（lib/shirt.ts） ----------

/** 假的小圖：草地上站一個人（上衣在中間），整張乘上光線（每個顏色照到多少，線性光）。 */
const picture = (shirt: RGB, light: RGB = [1, 1, 1], ground: RGB = [89, 120, 65]): Pixels => {
  const width = 64, height = 106, data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const c = x >= 25 && x < 39 && y >= 28 && y < 52 ? shirt : ground;
    c.forEach((v, k) => { data[(y * width + x) * 4 + k] = 255 * ((v / 255) ** 2.2 * light[k]) ** (1 / 2.2); });
    data[(y * width + x) * 4 + 3] = 255;
  }
  return { data, width, height };
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const three = (p: Pixels) => rgb(teamShirt([p, p, p])!);
const SHADE: RGB = [0.2, 0.25, 0.5];      // 陰影：暗，而且偏藍

test("球衣顏色：陰影裡變成藍灰色的米白，扣掉草地的光線之後回到米白", () => {
  const p = picture([205, 190, 160], SHADE), i = (40 * 64 + 32) * 4;
  assert.ok(p.data[i + 2] > p.data[i]);                   // 畫面上看起來偏藍
  const [r, g, b] = three(p);
  assert.ok(r > g && g > b, `${r},${g},${b}`);            // 修正後是暖色
  assert.ok(r > p.data[i] + 30);                          // 也比較亮
  const red = three(picture([200, 40, 50], SHADE));
  assert.ok(red[0] > 150 && red[1] < 80 && red[2] < 90, String(red));
});

test("球衣顏色：光線正常的白色、藍色不會被改掉", () => {
  three(picture([240, 242, 238])).forEach((v, k) => assert.ok(Math.abs(v - [240, 242, 238][k]) <= 6));
  three(picture([240, 242, 238], [1, 1, 1], [90, 140, 20])).forEach((v) => assert.ok(v > 220));      // 草皮本來就沒什麼藍色
  const [r, g, b] = three(picture([50, 70, 150]));
  assert.ok(b > g * 1.5 && b > r * 1.5);
});

test("球衣顏色：混進幾張裁判不影響；看不到草地或小圖太少就不猜", () => {
  const red = picture([200, 40, 50]), black = picture([25, 25, 28]);
  assert.equal(teamShirt([red, red, red, red, black]), teamShirt([red, red, red]));
  assert.equal(teamShirt([red, red]), null);
  assert.equal(shirtLight(picture([200, 40, 50], [1, 1, 1], [120, 118, 122])), null);      // 腳邊是跑道
  assert.equal(shirtLight(picture([89, 120, 65])), null);      // 上衣的位置只有草地（沒切到人）
  assert.ok(isGrass(60, 120, 50) && !isGrass(200, 190, 160) && !isGrass(40, 70, 160));
});

test("選隊伍：每一隊有哪些編號（不含可能不是球員的）", () => {
  const sides = teamSides([track(1, { id: "a", team_side: "A" }), track(2, { id: "b", team_side: "B" }),
    track(3, { id: "c", team_side: "B", role: "other" })], () => false)!;
  assert.deepEqual(sides.map((s) => s.numbers), [[1], [2]]);
});

// ---------- 在球場圖上寫名字（lib/naming.ts） ----------

test("寫名字：先問看得最久的；對手、不是球員、場邊、寫過的不問", () => {
  const tr = [track(1, { seen_s: 30 }), track(2, { seen_s: 90 }), track(3, { seen_s: 99, team_side: "B" }), track(4, { seen_s: 99, role: "other" }),
    track(5, { seen_s: 99, player_id: "p" }), track(6, { seen_s: 99 })];
  assert.deepEqual(toName(tr, "A", new Set([6])).map((t) => t.track_no), [2, 1]);
  assert.deepEqual(toName(tr, null, new Set()).map((t) => t.track_no), [3, 6, 2, 1]);      // 還不知道哪隊是我們：都問
});

test("寫名字：跳到旁邊沒有別人的那一刻；切過的編號只看自己那一段", () => {
  const t = Array.from({ length: 41 }, (_, i) => i * 0.25);
  const paths = read(HEAD + t.map((s) => row(s, 1, [50, 30]) + row(s, 2, [50 + Math.abs(s - 6) * 4 - 0.5, 30])).join(""));
  const at = clearMoment(1, paths, [track(1), track(2)], ASPECT)!;
  assert.ok(at < 3.5 || at > 8.5, String(at));                // 第 6 秒兩個人貼在一起
  const cut = [track(1), track(2), track(9, { split_from: 1, split_at: 5 })];
  assert.ok(clearMoment(9, paths, cut, ASPECT)! >= 5);
  assert.ok(clearMoment(1, paths, cut, ASPECT)! < 5);
  assert.equal(clearMoment(77, paths, cut, ASPECT), null);
});

test("同一位球員同時出現在兩個地方 = 選錯了；前後出現、或同一個人框兩次不算", () => {
  const span = (no: number, a: number, b: number, at: XY) => Array.from({ length: (b - a) * 4 + 1 }, (_, i) => row(a + i / 4, no, at)).join("");
  const paths = read(HEAD + span(1, 0, 10, [30, 30]) + span(2, 6, 15, [70, 30]) + span(3, 20, 25, [30, 30]) + span(4, 0, 10, [31, 30]));
  const mine = (...nos: number[]) => nos.map((no) => track(no, { player_id: "p" }));
  assert.deepEqual(doubles(paths, mine(1, 2), camera()), [{ player: "p", a: 1, b: 2, t: 6 }]);
  assert.deepEqual(doubles(paths, mine(1, 3), camera()), []);
  assert.deepEqual(doubles(paths, mine(1, 4), camera()), []);
  assert.deepEqual(doubles(paths, [track(1, { player_id: "p" }), track(2, { player_id: "q" })], camera()), []);
});
