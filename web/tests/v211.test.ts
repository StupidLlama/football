// v2.11：評分顏色分級。執行：npm test（在 web 資料夾）
import test from "node:test";
import assert from "node:assert/strict";
import { rateTier } from "../lib/rate-tier.ts";

test("評分分級：邊界值落在高的那一級、壞資料算最低", () => {
  assert.equal(rateTier(4), "great");
  assert.equal(rateTier(3.99), "good");
  assert.equal(rateTier(3.25), "good");
  assert.equal(rateTier(2.5), "mid");
  assert.equal(rateTier(2.49), "low");
  assert.equal(rateTier(NaN), "low");
  assert.equal(rateTier(8, 10), "great");
});

test("位置圖的圓圈：都在球場裡、互相不重疊、左右邊路上下對稱", async () => {
  const { MAP_SPOTS } = await import("../lib/positions.ts");
  const all = Object.entries(MAP_SPOTS).flatMap(([pos, spots]) => spots.map(([x, y]) => ({ pos, x, y })));
  for (const a of all) assert.ok(a.x >= 6 && a.x <= 99 && a.y >= 6 && a.y <= 62, a.pos);
  for (const a of all) for (const b of all) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 10, `${a.pos} 和 ${b.pos} 太近`);
  for (const [pos, spots] of Object.entries(MAP_SPOTS)) {
    assert.equal(spots.length === 2, pos === "CB" || pos.includes("/"), pos);
    if (spots.length === 2) assert.equal(spots[0][1] + spots[1][1], 68, pos);
  }
});

test("設定檔的每個位置在球場上都點得到", async () => {
  const { MAP_SPOTS } = await import("../lib/positions.ts");
  const { readFileSync } = await import("node:fs");
  const cfg = JSON.parse(readFileSync(new URL("../lib/config.json", import.meta.url), "utf8"));
  const names = Object.keys(cfg.rules?.positions ?? cfg.positions);
  assert.ok(names.length >= 10);
  for (const p of names) assert.ok(MAP_SPOTS[p], p);
});

test("左右分開選：存檔時兩邊都選才合成 LB/RB，舊資料讀進來是兩邊", async () => {
  const { joinSides, splitSides } = await import("../lib/positions.ts");
  const { playsSlot } = await import("../lib/rating.ts");
  const order = ["GK", "CB", "LB/RB", "LWB/RWB", "LW/RW"];
  assert.deepEqual(splitSides(["LB/RB", "CB", "LB"]), ["LB", "RB", "CB"]);
  assert.deepEqual(joinSides(["LB", "CB", "RB", "LW"], order), ["LB/RB", "CB", "LW"]);
  assert.deepEqual(joinSides(splitSides(order), order), order);   // 全選也不會超過 10 個
  assert.equal(playsSlot(["LB"], "LB", "LB/RB"), true);
  assert.equal(playsSlot(["LB"], "RB", "LB/RB"), false);
  assert.equal(playsSlot(["LB/RB"], "RB", "LB/RB"), true);
  assert.equal(playsSlot(["CB"], "LCB", "CB"), true);
});
