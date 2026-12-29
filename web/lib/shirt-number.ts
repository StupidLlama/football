// v3.4 猜「背號看起來是幾號」（Evan 2026-12-29）：分析時每一格讀到的號碼（infra/video/numbers.py）合起來看。純計算。
// 一格常常讀錯，所以要好幾格都很有把握、而且大多是同一個號碼；不在名單上的號碼不算。只是建議，球隊管理員按了才算數。
import { splitNumber, type Path } from "./livemap.ts";
import type { VideoTrack } from "./video.ts";

const SURE = 90;       // 一格至少多有把握（%）
const TIMES = 4;       // 至少幾格
const SHARE = 0.7;     // 這些格裡至少幾成是同一個號碼

export function readNumber(no: number, paths: Path[], tracks: VideoTrack[], roster: number[]): { n: number; times: number } | null {
  const seen = new Map<number, number>();
  let all = 0;
  for (const p of paths) p.num?.forEach((text, i) => {
    if (!text || splitNumber(p.no, p.t[i], tracks) !== no) return;
    for (const pair of text.split(" ")) {
      const [n, sure] = pair.split(":").map(Number);
      if (sure >= SURE && roster.includes(n)) { seen.set(n, (seen.get(n) ?? 0) + 1); all++; }
    }
  });
  const [n, times] = [...seen].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  return times >= TIMES && times / all >= SHARE ? { n, times } : null;
}
