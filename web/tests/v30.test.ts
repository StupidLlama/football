// v3.0 影片分析：狀態文字、最新一次分析、影片資訊。
import { test } from "node:test";
import assert from "node:assert/strict";
import { isActive, isStalled, latestVideo, reasonText, videoInfo, videoLabel, type MatchVideo } from "../lib/video.ts";

const base: MatchVideo = {
  id: "v1", team_id: "t", match_id: "m1", file_name: "a.mp4", status: "queued", progress: 0, grade: null, reasons: [],
  width: null, height: null, fps: null, seconds: null, error: "", our_side: null, runner: "colab", created_at: "2026-11-01T10:00:00Z", updated_at: "",
};

test("狀態文字", () => {
  assert.equal(videoLabel(null), "");
  assert.equal(videoLabel(base), "等待分析");
  assert.equal(videoLabel({ ...base, status: "processing", progress: 35 }), "分析中 35%");
  assert.equal(videoLabel({ ...base, status: "done", progress: 100, grade: "low" }), "可以分析，但可信度低");
  assert.equal(videoLabel({ ...base, status: "failed" }), "分析失敗");
});

test("最新一次分析：取消的不算、別場的不算", () => {
  const old = { ...base, id: "old", status: "done" as const, grade: "ok" as const };
  const newer = { ...base, id: "new", status: "cancelled" as const, created_at: "2026-11-02T00:00:00Z" };
  const other = { ...base, id: "x", match_id: "m2", created_at: "2026-11-03T00:00:00Z" };
  assert.equal(latestVideo([old, newer, other], "m1")?.id, "old");
  assert.equal(latestVideo([], "m1"), null);
  assert.equal(isActive(base), true);
  assert.equal(isActive(old), false);
});

test("原因白話、影片資訊", () => {
  assert.equal(reasonText("dark"), "畫面太暗");
  assert.equal(reasonText("???"), "???");
  assert.equal(videoInfo({ ...base, width: 1920, height: 1080, fps: 29.97, seconds: 5400 }), "1920×1080 · 30 fps · 90 分鐘");
});

test("處理中超過 10 分鐘沒回報 = 可能斷線", () => {
  const now = Date.parse("2026-11-01T12:00:00Z");
  const p = { ...base, status: "processing" as const, updated_at: "2026-11-01T11:55:00Z" };
  assert.equal(isStalled(p, now), false);
  assert.equal(isStalled({ ...p, updated_at: "2026-11-01T11:49:00Z" }, now), true);
  assert.equal(isStalled({ ...p, status: "queued", updated_at: "2026-11-01T08:00:00Z" }, now), false);
  assert.equal(isStalled({ ...p, status: "done", grade: "ok", updated_at: "2026-11-01T08:00:00Z" }, now), false);
  assert.equal(isStalled(null, now), false);
});

// ---------- v3.1 追蹤編號 ----------
import { assignedCount, clock, screenArea, trackLine, type VideoTrack } from "../lib/video.ts";

const tk: VideoTrack = {
  id: "t1", video_id: "v1", team_id: "t", track_no: 7, team_side: "A", color: "#ff0000", first_s: 185, last_s: 900,
  seen_s: 1080, x: 0.2, y: 0.8, player_id: null, assigned_at: null, role: "player", split_from: null, split_at: null,
};

test("影片時間", () => {
  assert.equal(clock(0), "0:00");
  assert.equal(clock(185.7), "3:05");
  assert.equal(clock(3723), "1:02:03");
});

test("畫面位置和 Python 一樣", () => {
  assert.equal(screenArea(0.1, 0.1), "左上");
  assert.equal(screenArea(0.5, 0.5), "中間");
  assert.equal(screenArea(0.9, 0.5), "右邊");
  assert.equal(screenArea(0.5, 0.9), "中下");
});

test("追蹤編號一行字、已對應數", () => {
  assert.equal(trackLine(tk), "A 隊 · 3:05 出現 · 看得到 18 分鐘 · 畫面左下");
  assert.equal(trackLine({ ...tk, team_side: null, seen_s: 40 }), "3:05 出現 · 看得到 40 秒 · 畫面左下");
  assert.deepEqual(assignedCount([tk, { ...tk, id: "t2", player_id: "p" }]), { done: 1, total: 2 });
});
