// v3.3 影片分析頁（lib/analyse.ts）：列哪些比賽、寫什麼、什麼時候自己開始。
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyseState, isSmallScreen, rowsToAnalyse, startsAlone } from "../lib/analyse.ts";
import type { MatchVideo } from "../lib/video.ts";

const video = (match_id: string, status: string, more = {}) => ({ id: match_id, match_id, status, progress: 40, grade: null, created_at: "2026-12-20", ...more }) as unknown as MatchVideo;
const game = (id: string, day: number) => ({ id, kickoff: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`, our_score: null });

test("只列踢完的，最近的在前面；不是管理員只看得到分析過的", () => {
  const all = [game("a", 1), game("b", 10), game("c", 28)], now = new Date("2026-12-26T00:00:00Z");
  assert.deepEqual(rowsToAnalyse(all, [], now, true).map((m) => m.id), ["b", "a"]);
  assert.deepEqual(rowsToAnalyse(all, [video("a", "done"), video("b", "cancelled")], now, false).map((m) => m.id), ["a"]);
});

test("旁邊的字 = 按下去會發生什麼", () => {
  assert.equal(analyseState(null, false, true).text, "上傳影片");
  assert.match(analyseState(null, true, true).text, /按了就開始/);
  assert.equal(analyseState(video("a", "processing"), true, true).text, "分析中 40%");
  assert.match(analyseState(video("a", "done", { grade: "low" }), true, true).text, /看結果/);
  assert.equal(analyseState(video("a", "done", { grade: "reject" }), true, true).tone, "bad");
});

test("自己開始：一定要剛剛親手選、影片在 Drive、從來沒分析過", () => {
  assert.equal(startsAlone(true, true, true, null), true);
  for (const no of [[false, true, true, null], [true, false, true, null], [true, true, false, null], [true, true, true, video("a", "failed")], [true, true, true, video("a", "done")]] as [boolean, boolean, boolean, MatchVideo | null][])
    assert.equal(startsAlone(...no), false);
});

test("手機直放、橫放都算手機；iPad mini、縮小的電腦視窗不算", () => {
  assert.ok(isSmallScreen(390, 844) && isSmallScreen(932, 430));
  assert.ok(!isSmallScreen(744, 1133) && !isSmallScreen(1536, 864));
});
