// 自動找場地線的成績：圖（RGBA 原始檔）→ 找到的點，跟手動點的比差幾公尺。
//   node web/scripts/pitch_check.ts 128057.rgba 2048 540 128057.points.json 128057.lines.json
// .rgba 用 Python 做：cv2.resize 成 2048 寬 → cv2.cvtColor(…, COLOR_BGR2RGBA).tofile(…)。lines.json = 找到的線在畫面上的位置（畫圖檢查用）。
import fs from "node:fs";
import { findPitch } from "../lib/find-pitch.ts";
import { calibrate, FULL_SIZE, LANDMARKS, pitchLines, toFrame, toPitch } from "../lib/pitch.ts";

const [raw, w, h, points, out] = process.argv.slice(2), width = Number(w), height = Number(h);
const data = new Uint8ClampedArray(fs.readFileSync(raw)), truth = points && points !== "-" ? calibrate(JSON.parse(fs.readFileSync(points, "utf8")), width / height) : null;
for (const seed of [1, 2]) {
  const began = Date.now(), r = findPitch({ data, width, height }, FULL_SIZE, 30000, 200, seed);
  if (!r) { console.log(`第 ${seed} 次　找不到`); continue; }
  const off = truth ? r.clicks.map((c) => { const p = toPitch(truth.camera, c.u, c.v), q = LANDMARKS.find((l) => l.id === c.id)!.at(FULL_SIZE); return p ? Math.hypot(p[0] - q[0], p[1] - q[1]) : 99; }) : [];
  console.log(`第 ${seed} 次　${r.camera.kind}　壓到白線 ${r.share.toFixed(3)}　分數 ${r.score.toFixed(0)}　${Date.now() - began} 毫秒` + (truth ? `　差 ${(off.reduce((a, b) => a + b, 0) / off.length).toFixed(1)} 公尺（最多 ${Math.max(...off).toFixed(1)}；手動點的自己差 ${truth.mean.toFixed(1)}）` : ""));
  if (out && seed === 1) fs.writeFileSync(out, JSON.stringify(pitchLines(FULL_SIZE).map((l) => l.map((p) => toFrame(r.camera, ...p)))));
}
