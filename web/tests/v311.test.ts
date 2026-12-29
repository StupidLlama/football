// v3.1.1 修正工具：依球員分組、提示問題、擦身而過照猜或反過來、還要修幾次。
import { test } from "node:test";
import assert from "node:assert/strict";
import { thumbSrc, thumbsByTrack, type VideoThumb, confidenceText, crossingPlan, fixesLeft, groupTracks, hintQuestions, type VideoHint, type VideoTrack } from "../lib/video.ts";

const tr = (no: number, player: string | null = null, first = 0, seen = 10): VideoTrack => ({
  id: `t${no}`, video_id: "v", team_id: "x", track_no: no, team_side: null, color: null,
  first_s: first, last_s: first + seen, seen_s: seen, x: 0.5, y: 0.5, player_id: player, assigned_at: null,
  role: "player", split_from: null, split_at: null,
});
const hint = (id: string, a: number, b: number, kind: "same" | "crossing", t = 12, score = 0.5, answer: "yes" | "no" | null = null): VideoHint => ({
  id, video_id: "v", team_id: "x", a_no: a, b_no: b, kind, t, score, answer, answered_by: null, answered_at: null,
});

test("依球員分組：照名單順序、沒對應的在最後", () => {
  const g = groupTracks([tr(1, "p2", 30), tr(2, "p1"), tr(3, "p2", 0), tr(4, null, 0, 5), tr(5, null, 0, 50)], ["p1", "p2"]);
  assert.deepEqual(g.groups.map((x) => x.player_id), ["p1", "p2"]);
  assert.deepEqual(g.groups[1].tracks.map((t) => t.track_no), [3, 1]);
  assert.equal(g.groups[1].seen_s, 20);
  assert.deepEqual(g.unmatched.map((t) => t.track_no), [4, 5]);       // v3.5 起照編號（Evan 2026-12-29）
});

test("提示問題：回答過的、不在名單、兩邊都對應好的不問", () => {
  const tracks = [tr(1, "p1"), tr(2), tr(3, "p1"), tr(4, "p2")];
  const qs = hintQuestions([hint("a", 1, 2, "same"), hint("b", 1, 9, "same"), hint("c", 3, 4, "same"),
                            hint("d", 1, 2, "same", 12, 0.5, "no")], tracks);
  assert.deepEqual(qs.map((q) => q.kind === "same" && q.hint.id), ["a"]);
});

test("擦身而過：兩條合成一題，照猜的或反過來", () => {
  const tracks = [tr(1, "p1"), tr(2, "p2"), tr(3), tr(4)];
  const qs = hintQuestions([hint("x", 1, 3, "crossing", 20), hint("y", 2, 4, "crossing", 20)], tracks);
  assert.equal(qs.length, 1);
  const q = qs[0];
  assert.ok(q.kind === "crossing");
  if (q.kind !== "crossing") return;
  assert.deepEqual(crossingPlan(q, false), [{ track: "t3", player: "p1" }, { track: "t4", player: "p2" }]);
  assert.deepEqual(crossingPlan(q, true), [{ track: "t3", player: "p2" }, { track: "t4", player: "p1" }]);
  assert.deepEqual(fixesLeft(tracks, qs), { unassigned: 2, questions: 1 });
  // 前面的編號還沒對應：沒辦法給
  const q2 = hintQuestions([hint("x", 1, 3, "crossing", 20), hint("y", 2, 4, "crossing", 20)], [tr(1), tr(2), tr(3), tr(4)])[0];
  assert.ok(q2.kind === "crossing" && crossingPlan(q2, false).length === 0);
});

test("把握度白話", () => {
  assert.equal(confidenceText(0.8), "很像");
  assert.equal(confidenceText(0.5), "有點像");
  assert.equal(confidenceText(0.2), "不太確定");
});

test("擦身而過只剩一半（另一個編號太短沒列出來）：當成是不是同一人來問", () => {
  const qs = hintQuestions([hint("x", 1, 3, "crossing", 20)], [tr(1), tr(3)]);
  assert.deepEqual(qs.map((q) => q.kind), ["same"]);
  // 兩條的秒數差一點點也合成一題
  const q2 = hintQuestions([hint("x", 1, 3, "crossing", 118), hint("y", 2, 4, "crossing", 119.4)], [tr(1), tr(2), tr(3), tr(4)]);
  assert.deepEqual(q2.map((q) => q.kind), ["crossing"]);
});

test("v3.1.2 小圖：依編號分組、照時間排；只接受 JPEG base64", () => {
  const th = (no: number, idx: number): VideoThumb => ({ video_id: "v", track_no: no, idx, t: idx, jpeg: "/9j/AAAA" });
  const m = thumbsByTrack([th(3, 2), th(3, 0), th(5, 1)]);
  assert.deepEqual(m.get(3)?.map((x) => x.idx), [0, 2]);
  assert.equal(m.get(5)?.length, 1);
  assert.equal(thumbSrc("/9j/AAAA"), "data:image/jpeg;base64,/9j/AAAA");
  assert.equal(thumbSrc("<svg onload=x>"), null);
  assert.equal(thumbSrc("/9j/AA\"><script>"), null);
});
