// v3.3 球場圖的圓圈用球衣顏色：看得清楚、分得出來。
import assert from "node:assert/strict";
import { test } from "node:test";
import { apart, contrast, teamPaints } from "../lib/team-color.ts";

test("圓圈是球衣的顏色；選了哪一隊是我們也跟著對", () => {
  const p = teamPaints({ A: "#c02030", B: "#2040c0" }, "B");
  assert.deepEqual([p.A.fill, p.B.fill, p.ours.fill, p.theirs.fill], ["#c02030", "#2040c0", "#2040c0", "#c02030"]);
});

test("看不到球衣，或兩隊太像：兩隊一起用原本的藍和橘", () => {
  for (const s of [{}, { A: "#c02030", B: null }, { A: "#c02030", B: "#c42838" }, { A: "red", B: "#2040c0" }]) {
    const p = teamPaints(s, "B");
    assert.deepEqual([p.ours.fill, p.theirs.fill, p.A.fill], ["#60A5FA", "#F59E0B", "#F59E0B"]);
  }
});

test("深藍、黑、白、綠的球衣：字、線都看得到，主審不會跟哪一隊一樣", () => {
  const kits = ["#10142c", "#101010", "#f4f2ea", "#1f6b3a", "#facc15", "#c02030", "#60a5fa"];
  for (const A of kits) for (const B of kits) {
    if (A === B) continue;
    const p = teamPaints({ A, B }, "A");
    for (const [who, x] of Object.entries(p)) {
      if (who === "unsure") continue;      // 故意很暗
      assert.ok(contrast(x.fill, x.ink) >= 4.4, `字 ${x.fill}`);
      assert.ok(contrast(x.line, "#0F2A1E") >= 4.5 && contrast(x.line, "#0B1220") >= 4.5, `線 ${x.fill}`);
      assert.ok(Math.max(contrast(x.fill, "#0F2A1E"), contrast(x.edge, "#0F2A1E")) >= 3, `邊 ${x.fill}`);
    }
    assert.ok(apart(p.referee.fill, p.A.fill) >= 25 && apart(p.referee.fill, p.B.fill) >= 25, `主審 ${A} ${B}`);
  }
});

test("不確定的灰圈不會跟灰色、米色的球衣搞混（118577 的真實顏色）", () => {
  const p = teamPaints({ A: "#9b937e", B: "#ae2433" }, "A");
  assert.ok(apart(p.unsure.fill, p.A.fill) >= 25 && apart(p.unsure.fill, p.other.fill) >= 25);
  assert.ok(contrast(p.unsure.fill, p.unsure.ink) >= 4.5);
});
