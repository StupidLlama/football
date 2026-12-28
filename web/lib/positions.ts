// 位置的分線與球場座標（畫面用的設定，跟評分規則無關）。
// 三線顏色：進攻紅、中場綠、防守黃（門將算防守），跟 v2.1.1 設計稿一樣。

export type Line = { name: string; color: string; positions: string[] };

export const LINES: Line[] = [
  { name: "進攻", color: "#F87171", positions: ["LW/RW", "ST"] },
  { name: "中場", color: "#4ADE80", positions: ["CDM", "CM", "CAM", "LM/RM"] },
  { name: "防守", color: "#FACC15", positions: ["GK", "CB", "LB/RB", "LWB/RWB"] },
];

/** 這個位置屬於哪一線；不認得的位置（例如設定檔新增的）算中場。 */
export function lineOf(pos: string): Line {
  return LINES.find((l) => l.positions.includes(pos))
    ?? LINES.find((l) => l.positions.some((p) => p.split("/").includes(pos.split("/")[0])))
    ?? LINES[1];
}

/** 把位置清單依三線分組（保留每線裡的順序；不在三線裡的放中場最後）。 */
export function groupByLine(positions: string[]): { line: Line; positions: string[] }[] {
  return LINES.map((line) => ({ line, positions: positions.filter((p) => lineOf(p) === line) }))
    .filter((g) => g.positions.length > 0);
}

// v2.11 位置小球場（components/position-map.tsx）的點：公尺（105 × 68），y 小 = 左邊路；左右邊路兩邊各一個；中路拉開，標籤才不會互相擋到
export const MAP_SPOTS: Record<string, [number, number][]> = {
  "GK": [[7, 34]], "CB": [[19, 24], [19, 44]], "LB/RB": [[24, 11], [24, 57]], "LWB/RWB": [[42, 7], [42, 61]],
  "CDM": [[36, 34]], "CM": [[52, 34]], "CAM": [[69, 34]], "LM/RM": [[62, 12], [62, 56]], "LW/RW": [[83, 15], [83, 53]], "ST": [[94, 34]],
};
