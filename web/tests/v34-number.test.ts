// 執行：在 web/ 裡 npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { PathReader } from "../lib/livemap.ts";
import { readNumber } from "../lib/shirt-number.ts";
import type { VideoTrack } from "../lib/video.ts";

const T = [3, 4].map((track_no) => ({ track_no, split_from: null, split_at: null })) as unknown as VideoTrack[];
const read = (nums: string[], head = ",num") => {
  const r = new PathReader();
  r.push(`t,track,kind,x,y,w,h${head}\n` + nums.map((n, i) => `${i},3,player,0.5,0.5,0.01,0.1${head && `,${n}`}\n`).join(""));
  return r.done();
};

test("背號：好幾格都很有把握、大多是同一個號碼才猜；不在名單上的不算；舊檔沒有號碼就不猜", () => {
  const paths = read(["25:97 23:2", "25:95", "", "25:99", "78:99", "25:92", "10:93", "18:60"]);
  assert.deepEqual(readNumber(3, paths, T, [10, 18, 25]), { n: 25, times: 4 });
  assert.equal(readNumber(4, paths, T, [10, 18, 25]), null);
  assert.equal(readNumber(3, paths, T, [10, 18]), null);
  assert.equal(readNumber(3, read(["25:97", "25:97", "10:97", "25:97", "10:97", "25:97"]), T, [10, 25]), null);
  assert.equal(readNumber(3, read(["", "", "", "", ""], ""), T, [25]), null);
});
