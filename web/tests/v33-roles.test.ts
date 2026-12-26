// v3.3 猜位置（lib/match-roles.ts）：看站在隊友的哪一邊，不是看站在球場哪裡；手動標的優先。
import assert from "node:assert/strict";
import { test } from "node:test";
import raw from "../lib/config.json" with { type: "json" };
import type { Spot } from "../lib/heatmap.ts";
import { findRoles, readMarks, shortCode, sidesFromKeepers } from "../lib/match-roles.ts";

const SIZE = { length: 105, width: 68 }, F = raw.formations, ME = (no: number) => `#${no}`;
/** A 隊照陣型站好（縮成真的比賽的大小），整隊前後跑來跑去；right = 往右攻。編號 = 陣型裡第幾個。 */
function team(name: string, right: boolean, seconds = 300, skip: number[] = []): Spot[] {
  const slots = F.find((f) => f.name === name)!.slots, out: Spot[] = [];
  for (let t = 0; t <= seconds; t += 0.5) slots.forEach((s, i) => {
    if (skip.includes(i)) return;
    const x = 30 + (s.x - 20) * 0.5 + 22 * Math.sin(t / 25) + 2 * Math.sin(t / 3 + i), y = 34 + (s.y - 34) * 0.7 + 2 * Math.cos(t / 4 + i * 2);
    out.push({ t, no: i, side: "A", at: right ? [x, y] : [105 - x, 68 - y], keeper: s.code === "GK" });
  });
  return out;
}
const codes = (name: string) => F.find((f) => f.name === name)!.slots.map((s) => shortCode(s.code));

test("整隊往前壓，後衛還是後衛；往左攻，左右不會反", () => {
  for (const name of ["4-3-3", "4-4-2", "3-5-2"]) for (const right of [true, false]) {
    const r = findRoles(team(name, right), SIZE, { swap: null, aRight: right }, F, ME);
    assert.equal(r.formation.A, name);
    codes(name).forEach((c, i) => { if (c !== "GK") assert.equal(r.at(ME(i), 150), c, `${name} ${i}`); });
    assert.equal(r.at(ME(0), 150), null);          // 守門員另外找
  }
});

test("少一個人，其他人的位置不會亂掉", () => {
  const r = findRoles(team("4-3-3", true, 300, [9]), SIZE, { swap: null, aRight: true }, F, ME, new Map(), { A: "4-3-3" });
  assert.deepEqual([1, 2, 3, 4, 8, 10].map((i) => r.at(ME(i), 150)), ["LB", "CB", "CB", "RB", "LW", "RW"]);
});

test("下半場換邊，位置還是一樣", () => {
  const spots = team("4-3-3", true, 600).map((s): Spot => (s.t < 300 ? s : { ...s, at: [105 - s.at[0], 68 - s.at[1]] }));
  const r = findRoles(spots, SIZE, { swap: 300, aRight: true }, F, ME);
  assert.deepEqual([1, 4, 8].map((i) => [r.at(ME(i), 100), r.at(ME(i), 500)]), [["LB", "LB"], ["RB", "RB"], ["LW", "LW"]]);
});

test("手動選過的先佔住位置，別人不會跟他搶；不知道方向就不猜", () => {
  const swap = new Map([[ME(8), "ST"]]), r = findRoles(team("4-3-3", true), SIZE, { swap: null, aRight: true }, F, ME, swap, { A: "4-3-3" });
  assert.equal(r.at(ME(8), 150), "ST");
  assert.notEqual(r.at(ME(9), 150), "ST");
  assert.equal(findRoles(team("4-3-3", true), SIZE, null, F, ME).at(ME(1), 150), null);
});

test("8 人制用 8 人制的陣型", () => {
  const r = findRoles(team("3-3-1", true), SIZE, { swap: null, aRight: true }, F, ME);
  assert.equal(F.find((f) => f.name === r.formation.A)!.size, 8);
});

test("存過的標記：壞掉的丟掉", () => {
  assert.deepEqual(readMarks(JSON.stringify({ marks: { 3: "ST", 4: "R", 5: "<b>", x: "GK", 6: 1 }, chosen: { A: "4-4-2", C: "x", B: 3 } })), { marks: { 3: "ST", 4: "R" }, chosen: { A: "4-4-2" } });
  for (const bad of [null, "", "{", "[]", "5"]) assert.deepEqual(readMarks(bad), { marks: {}, chosen: {} });
});

test("守門員守左邊的那隊往右攻；換過邊就不猜", () => {
  const k = (team: "A" | "B", side: "left" | "right", to: number) => ({ no: 1, team, side, from: 0, to });
  assert.deepEqual(sidesFromKeepers([k("A", "left", 60), k("B", "right", 50)]), { swap: null, aRight: true });
  assert.equal(sidesFromKeepers([k("A", "left", 60), k("A", "right", 50)]), null);
  assert.equal(sidesFromKeepers([]), null);
});
