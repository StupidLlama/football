// 球場圖的成績（不用打開網站）：一隊超過 11 個人的時間、看得到球的時間，v3.4 的規則用之前和之後。
//   node web/scripts/squad_check.ts 128057.stitched.csv 128057.web.json 128057.points.json 4096 1080
// points.json = 第一格上點的場地位置 [{"id":"nl","u":0.02,"v":0.55}, …]，u、v = 畫面比例，id 看 lib/pitch.ts 的 LANDMARKS（至少 6 點）。
import fs from "node:fs";
import { readBall } from "../lib/ball.ts";
import { findKeepers, keeperAt } from "../lib/keeper.ts";
import { footAt, PathReader, pathTeams, sideRoles, splitNumber, type Path } from "../lib/livemap.ts";
import { calibrate, toPitch } from "../lib/pitch.ts";
import { findReferee, refereeAt } from "../lib/referee.ts";
import { findExtras, findFlips } from "../lib/squads.ts";
import type { VideoTrack } from "../lib/video.ts";

const [csv, web, points, width, height] = process.argv.slice(2);
const reader = new PathReader();
reader.push(fs.readFileSync(csv, "utf8"));
const paths = reader.done(), tracks: VideoTrack[] = JSON.parse(fs.readFileSync(web, "utf8"));
const fit = calibrate(JSON.parse(fs.readFileSync(points, "utf8")), Number(width) / Number(height));
if (!fit) throw new Error("場地點不夠或對不起來");
console.log("場地誤差（公尺）", fit.mean.toFixed(2), fit.errors.map((e) => `${e.id} ${e.metres.toFixed(1)}`).join("、"));

const cam = fit.camera, sides = sideRoles(paths, cam, tracks), refs = findReferee(paths, cam, tracks, sides);
const skip = (no: number, t: number) => refereeAt(refs, t) === no || sides.has(no);
const keepers = findKeepers(paths, cam, tracks, skip), team = pathTeams(paths, tracks, null);
const before = (p: Path, no: number, t: number) => {
  if (skip(no, t)) return null;
  const s = keeperAt(keepers, no, t)?.team ?? team(p, t);
  return s === "A" || s === "B" ? s : null;
};
const flips = findFlips(paths, tracks, (p, no, t) => (keeperAt(keepers, no, t) ? null : before(p, no, t)));
const after = (p: Path, no: number, t: number) => {
  const s = before(p, no, t);
  return s && flips.get(p)?.has(Math.round(t)) ? (s === "A" ? "B" : "A") : s;
};
const extras = findExtras(paths, cam, tracks, { side: after, keeper: (no, t) => !!keeperAt(keepers, no, t), sure: () => false });

let end = 0;
for (const p of paths) if (!p.ball) end = Math.max(end, p.t.at(-1)!);
const over = [0, 0], all: number[][] = [[], []];
let n = 0, grey = 0;
for (let t = 1; t < end; t++, n++) {
  const count = [{ A: 0, B: 0 }, { A: 0, B: 0 }];
  for (const p of paths) {
    const f = p.ball ? null : footAt(p, t), at = f && toPitch(cam, f.u, f.v);
    if (!at || at[0] < -4 || at[0] > 109 || at[1] < -4 || at[1] > 72) continue;
    const no = splitNumber(p.no, t, tracks), a = before(p, no, t), b = after(p, no, t);
    if (a) count[0][a]++;
    if (b && extras.drop(p, t)) grey++;
    else if (b) count[1][b]++;
  }
  count.forEach((c, i) => { if (c.A > 11 || c.B > 11) over[i]++; all[i].push(c.A, c.B); });
}
const mean = (v: number[]) => (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1);
console.log(`一隊超過 11 人的時間　之前 ${(over[0] / n * 100).toFixed(1)}%　之後 ${(over[1] / n * 100).toFixed(1)}%　平均每隊 ${mean(all[0])} → ${mean(all[1])} 人　變灰 ${grey} 點`);
console.log(`看得到球 ${(readBall(paths, cam, tracks, skip).seen / end * 100).toFixed(1)}%`);
console.log("換隊", [...flips].map(([p, s]) => `${p.no}（${Math.min(...s)}–${Math.max(...s)} 秒，${s.size} 秒）`).join("、") || "沒有");
for (const q of extras.ask) {
  const p = paths.find((x) => !x.ball && splitNumber(x.no, q.t, tracks) === q.no && footAt(x, q.t)), f = p && footAt(p, q.t);
  console.log(`問：${q.no} 號 ${q.side} 隊，${q.t} 秒，${q.secs} 秒`, f ? `腳在 u ${f.u.toFixed(4)} v ${f.v.toFixed(4)} 高 ${f.h.toFixed(4)}` : "");
}
