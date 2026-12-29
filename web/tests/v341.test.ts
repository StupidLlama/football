// v3.4.1：兩個高球接不起來時丟掉一個，下一步不能再去讀它（整頁會打不開）。
// 資料：SoccerTrack v2（CC BY 4.0）118576 的 226～228.5 秒，只有球在畫面上的位置。
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { readBall } from "../lib/ball.ts";
import { calibrate } from "../lib/pitch.ts";

test("接不起來的高球不會讓整場讀不出來", () => {
  const { points, ball } = JSON.parse(fs.readFileSync(new URL("./fixtures/ball_drop_arc.json", import.meta.url), "utf8"));
  const play = readBall(ball, calibrate(points, 4096 / 1080)!.camera, [], () => false);
  assert.ok(play.flights.length > 0);
});
