// v3.3 組隊用的 21 種陣型：人數對、位置不重複、每排平均分開，而且沒有混進影片分析用的設定檔。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crowded, roleOf, teamFormations } from "../lib/more-formations.ts";
import { carryOver, refit, type Formation, type LineupPlayer, type LineupRules } from "../lib/lineup.ts";

const rules: LineupRules & { formations: Formation[] } = JSON.parse(readFileSync(new URL("../lib/config.json", import.meta.url), "utf-8"));
const ALL = teamFormations(rules.formations);
const pick = (size: number, name: string) => ALL.find((f) => f.size === size && f.name === name)!;

test("11 人制 14 種、8 人制 7 種，設定檔還是 10 種", () => {
  assert.equal(ALL.filter((f) => f.size === 11).length, 14);
  assert.equal(ALL.filter((f) => f.size === 8).length, 7);
  assert.equal(rules.formations.length, 10);
});

test("每一種：人數對、名稱不重複、資料庫收得下、類型認得", () => {
  const roles = new Set(rules.formations.flatMap((f) => f.slots.map((s) => s.role)));
  for (const f of ALL) {
    assert.equal(f.slots.length, f.size, f.name);
    assert.equal(new Set(f.slots.map((s) => s.code)).size, f.size, f.name);
    assert.match(f.name, /^[0-9](-[0-9]){1,4}$/);
    assert.equal(f.name.split("-").reduce((a, b) => a + Number(b), 1), f.size, f.name);
    for (const s of f.slots) {
      assert.match(s.code, /^[A-Z]{1,4}$/);
      assert.ok(roles.has(s.role), `${f.name} ${s.code} ${s.role}`);
      assert.ok(s.x >= 6 && s.x <= 99 && s.y >= 6 && s.y <= 62, `${f.name} ${s.code}`);
    }
  }
});

test("設定檔有的陣型：位置和類型一樣，只有座標換掉", () => {
  for (const f of rules.formations) {
    assert.deepEqual(pick(f.size, f.name).slots.map((s) => [s.code, s.role]), f.slots.map((s) => [s.code, s.role]));
  }
});

test("左邊路在 y 大的那邊，兩個人的位置離得夠遠", () => {
  for (const f of ALL) {
    for (const s of f.slots) {
      if (/^L/.test(s.code)) assert.ok(s.y > 34, `${f.name} ${s.code}`);
      if (/^R/.test(s.code)) assert.ok(s.y < 34, `${f.name} ${s.code}`);
      for (const o of f.slots) if (o !== s) assert.ok(Math.hypot(o.x - s.x, o.y - s.y) > 11, `${f.name} ${s.code} ${o.code}`);
    }
  }
  assert.equal(roleOf("LAM"), "CAM"); assert.equal(roleOf("RDM"), "CDM"); assert.equal(roleOf("ST"), "ST"); assert.equal(roleOf("RWB"), "LWB/RWB");
  assert.equal(crowded(pick(11, "4-5-1"), false), true); assert.equal(crowded(pick(11, "4-4-2"), false), false);
});

test("換陣型：先發的人不變，只是重新找位置", () => {
  const ps: LineupPlayer[] = Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, name: `p${i}`, scores: null, good_positions: [], bad_positions: [] }));
  const from = pick(11, "4-4-2"), to = pick(11, "3-4-2-1");
  const before = Object.fromEntries(from.slots.map((s, i) => [s.code, ps[i].id]));
  const after = refit(before, ps, to, rules);
  assert.deepEqual(Object.values(after).sort(), Object.values(before).sort());
  for (const [code, id] of Object.entries(carryOver(before, to))) if (id) assert.equal(after[code], id);
  // 有空位就留著空位，不會偷偷把場邊的人換上來
  const holes = refit({ ...before, GK: null }, ps, to, rules);
  assert.equal(Object.values(holes).filter(Boolean).length, 10);
});
