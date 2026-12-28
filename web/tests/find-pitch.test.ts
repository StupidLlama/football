// v3.4 自動找場地線：畫一張假的比賽畫面（草地條紋、白線、球員、場邊的字），找到的點要準。
import assert from "node:assert/strict";
import { test } from "node:test";
import { findPitch, poseCamera, type Picture } from "../lib/find-pitch.ts";
import { FULL_SIZE, LANDMARKS, pitchLines, toFrame } from "../lib/pitch.ts";

const W = 1400, H = 480;
function scene(lines: boolean): { pic: Picture; cam: ReturnType<typeof poseCamera> } {
  const cam = poseCamera("sweep", [54, -11, 7, 0.03, 0.2, 0.01, 1.2, 0], W / H, FULL_SIZE), data = new Uint8ClampedArray(W * H * 4), put = (x: number, y: number, c: number[]) => { if (x >= 0 && x < W && y >= 0 && y < H) c.forEach((v, k) => { data[(y * W + x) * 4 + k] = v; }); };
  for (let i = 0; i < W * H; i++) { data[i * 4] = 90; data[i * 4 + 1] = 80; data[i * 4 + 2] = 75; data[i * 4 + 3] = 255; }
  for (let X = -4; X < 109; X += 0.05) for (let Y = -6; Y < 71; Y += 0.05) { const f = toFrame(cam, X, Y); if (f) put(Math.floor(f[0] * W), Math.floor(f[1] * H), Math.floor(X / 6) % 2 ? [48, 118, 52] : [56, 132, 60]); }
  if (lines) for (const l of pitchLines(FULL_SIZE, 0.05)) for (const p of l) { const f = toFrame(cam, ...p); if (f) for (const d of f[1] > 0.5 ? [0, 1] : [0]) put(Math.floor(f[0] * W), Math.floor(f[1] * H) + d, [205, 222, 208]); }
  for (let n = 0; n < 22; n++) { const f = toFrame(cam, 8 + (n * 37) % 90, 5 + (n * 23) % 58)!; for (let y = -14; y < 0; y++) for (let x = -2; x < 3; x++) put(Math.floor(f[0] * W) + x, Math.floor(f[1] * H) + y, n % 2 ? [200, 40, 40] : [230, 230, 235]); }
  return { pic: { data, width: W, height: H }, cam };
}

test("假的比賽畫面：主要的點平均差不到 5 個像素", () => {
  const { pic, cam } = scene(true), found = findPitch(pic)!;
  const off = found.clicks.map((c) => { const f = toFrame(cam, ...LANDMARKS.find((l) => l.id === c.id)!.at(FULL_SIZE))!; return Math.hypot((f[0] - c.u) * W, (f[1] - c.v) * H); });
  assert.ok(off.length >= 12 && off.reduce((a, b) => a + b, 0) / off.length < 5, `${off.map((v) => v.toFixed(0))} share ${found.share}`);
});

test("沒有畫白線的草地：不能說很有把握", () => {
  const found = findPitch(scene(false).pic);
  assert.ok(!found || found.share < 0.5, String(found?.share));
});
