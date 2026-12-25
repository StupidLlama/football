// v3.1.2 追加：可能不是場上球員分開列、把一個編號從某一秒切成兩個。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clock, fixesLeft, groupTracks, hintQuestions, isOpponent, notPlayer, parseClock, splitGuess, splitProblem, teamSides, trackLine,
  type TrackRole, type VideoHint, type VideoThumb, type VideoTrack,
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

const side = (no: number, team: "A" | "B" | null, player: string | null = null, color: string | null = null): VideoTrack =>
  ({ ...tr(no, "player", player), team_side: team, color });

test("選了哪隊是我們：對手收起來、不算還沒對應；對應過的和沒分隊的不收", () => {
  const ts = [side(1, "A"), side(2, "B"), side(3, "B", "p1"), side(4, null), tr(5, "other")];
  const g = groupTracks(ts, ["p1"], "A");
  assert.deepEqual(g.unmatched.map((t) => t.track_no).sort(), [1, 4]);
  assert.deepEqual(g.opponents.map((t) => t.track_no), [2]);
  assert.deepEqual(g.groups[0].tracks.map((t) => t.track_no), [3]);
  assert.deepEqual(g.others.map((t) => t.track_no), [5]);
  assert.equal(fixesLeft(ts, [], "A").unassigned, 2);
  assert.match(trackLine(ts[1], "A"), /對手/);
  assert.doesNotMatch(trackLine(ts[0], "A"), /A 隊|對手/);
  for (const our of [null, "unsure"] as const) {       // 還沒選、分不出來：跟以前一樣全部列出來
    assert.equal(groupTracks(ts, ["p1"], our).opponents.length, 0);
    assert.equal(fixesLeft(ts, [], our).unassigned, 3);
    assert.match(trackLine(ts[1], our), /B 隊/);
  }
  assert.ok(isOpponent(ts[1], "A") && !isOpponent(ts[1], "B"));
});

test("AI 沒把握的問題：兩個都是對手就不問，有一個可能是我們就還是問", () => {
  const hint = (id: string, a: number, b: number): VideoHint => ({
    id, video_id: "v", team_id: "x", a_no: a, b_no: b, kind: "same", t: 5, score: 0.5, answer: null, answered_by: null, answered_at: null,
  });
  const ts = [side(1, "A"), side(2, "B"), side(3, "B")];
  const hints = [hint("h1", 2, 3), hint("h2", 1, 2)];
  assert.equal(hintQuestions(hints, ts).length, 2);
  assert.deepEqual(hintQuestions(hints, ts, "A").map((q) => q.kind === "same" && q.hint.id), ["h2"]);
  assert.equal(hintQuestions(hints, ts, "B").length, 2);
});

test("問哪隊是我們：每隊的平均顏色、例子只挑有小圖的；只有一隊就不問", () => {
  const ts = [side(1, "A", null, "#c80000"), side(2, "A", null, "#640000"), side(3, "B", null, "#0000ff"), tr(4, "other")];
  const s = teamSides(ts, (no) => no !== 1)!;
  assert.deepEqual(s.map((x) => [x.side, x.count, x.color]), [["A", 2, "#960000"], ["B", 1, "#0000ff"]]);
  assert.deepEqual(s.map((x) => x.examples), [[2], [3]]);
  assert.equal(teamSides([side(1, "A"), tr(4, "other")], () => true), null);
});
