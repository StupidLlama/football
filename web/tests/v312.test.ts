// v3.1.2 追加：可能不是場上球員分開列、把一個編號從某一秒切成兩個。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clock, fixesLeft, groupTracks, notPlayer, parseClock, splitGuess, splitProblem, trackLine,
  type TrackRole, type VideoThumb, type VideoTrack,
} from "../lib/video.ts";

const tr = (no: number, role: TrackRole = "player", player: string | null = null): VideoTrack => ({
  id: `t${no}`, video_id: "v", team_id: "x", track_no: no, team_side: "A", color: null,
  first_s: 10, last_s: 100, seen_s: 60, x: 0.5, y: 0.5, player_id: player, assigned_at: null,
  role, split_from: null, split_at: null,
});

test("可能不是場上球員：分開列、不算在「還沒對應」裡；對應了就照球員分組", () => {
  const ts = [tr(1), tr(2, "other"), tr(3, "keeper"), tr(4, "keeper", "p1")];
  const g = groupTracks(ts, ["p1"]);
  assert.deepEqual(g.unmatched.map((t) => t.track_no), [1]);
  assert.deepEqual(g.others.map((t) => t.track_no).sort(), [2, 3]);
  assert.deepEqual(g.groups.map((x) => x.tracks.map((t) => t.track_no)), [[4]]);
  assert.equal(fixesLeft(ts, []).unassigned, 1);
  assert.ok(notPlayer(tr(2, "other")) && !notPlayer(tr(1)));
});

test("一行說明：角色取代隊伍、切出來的編號寫從哪裡切", () => {
  assert.match(trackLine(tr(2, "other")), /可能是裁判或場邊的人/);
  assert.match(trackLine(tr(3, "keeper")), /可能是守門員/);
  assert.doesNotMatch(trackLine(tr(3, "keeper")), /A 隊/);
  assert.match(trackLine({ ...tr(9), split_from: 4, split_at: 83 }), /從編號 4 的 1:23 切出來/);
});

test("時間：分:秒、秒、時:分:秒都看得懂，跟 clock 互相轉得回來", () => {
  assert.equal(parseClock("1:23"), 83);
  assert.equal(parseClock(" 83 "), 83);
  assert.equal(parseClock("1:02:03"), 3723);
  assert.equal(parseClock("1:23.5"), 83.5);
  for (const bad of ["", "1:75", "abc", "1:2:3:4", "-5", "1.5:00"]) assert.equal(parseClock(bad), null, bad);
  for (const s of [0, 59, 83, 3723]) assert.equal(parseClock(clock(s)), s);
});

test("預設切在兩張小圖中間；時間要在編號出現和消失之間", () => {
  const pics: VideoThumb[] = [0, 1, 2].map((idx) => ({ video_id: "v", track_no: 1, idx, t: [20, 50, 81][idx], jpeg: "/9j/x" }));
  assert.equal(splitGuess(pics, 1), 35);
  assert.equal(splitGuess(pics, 2), 65.5);
  assert.equal(splitGuess(pics, 0), null);
  assert.equal(splitProblem(tr(1), 35), null);
  assert.match(splitProblem(tr(1), 10) ?? "", /之間/);
  assert.match(splitProblem(tr(1), 100) ?? "", /之間/);
  assert.match(splitProblem(tr(1), null) ?? "", /分:秒/);
});
