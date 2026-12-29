// v3.2 在球場圖上幫編號寫名字：下一個要問誰、跳到哪一刻看得最清楚、有沒有同一個人同時出現在兩個地方。
// 純計算，不 import React；位置都從使用者自己打開的 .stitched.csv 來，不上傳。
import { footAt, splitNumber, type Path } from "./livemap.ts";
import { toPitch, type Camera } from "./pitch.ts";
import { isOpponent, notPlayer, type OurSide, type VideoTrack } from "./video.ts";

const SAMPLES = 160;      // 每個編號最多看幾個時間點（整場也要很快）
const CLEAR = 3;          // 離最近的人幾個身高以上就算夠清楚，再遠也沒差
const APART = 3;          // 兩個編號隔幾公尺以上才算「兩個地方」（同一個人偶爾會被框兩次）
const TOGETHER = 1;       // 同時出現幾秒以上才算選錯

/** 還沒有名字的編號，照看得到的時間長到短（先問最值得的）。對手、不是球員的、場邊的不問。 */
export function toName(tracks: VideoTrack[], our: OurSide | null, aside: ReadonlySet<number>): VideoTrack[] {
  return tracks.filter((t) => !t.player_id && !notPlayer(t) && !isOpponent(t, our) && !aside.has(t.track_no))
    .sort((a, b) => Number(b.seen_s) - Number(a.seen_s));
}

/** 這個編號在 CSV 裡的哪些時間點（切過的編號只算切點之後的那一段）。 */
function momentsOf(no: number, paths: Path[], tracks: VideoTrack[]): { p: Path; t: number }[] {
  const all: { p: Path; t: number }[] = [];
  for (const p of paths) {
    if (p.ball) continue;
    if (p.no !== no && !tracks.some((s) => s.track_no === no && s.split_from !== null)) continue;
    for (const t of p.t) if (splitNumber(p.no, t, tracks) === no) all.push({ p, t });
  }
  const step = Math.max(1, Math.floor(all.length / SAMPLES));
  return all.filter((_, i) => i % step === 0);
}

/** 這個編號看得最清楚的那一刻：旁邊沒有別人、離鏡頭近。沒有畫面就 null。 */
export function clearMoment(no: number, paths: Path[], tracks: VideoTrack[], aspect: number): number | null {
  let best: { t: number; score: number } | null = null;
  for (const { p, t } of momentsOf(no, paths, tracks)) {
    const me = footAt(p, t);
    if (!me) continue;
    let room = CLEAR;
    for (const q of paths) {
      if (q === p || q.ball) continue;
      const o = footAt(q, t);
      if (o) room = Math.min(room, Math.hypot((o.u - me.u) * aspect, o.v - me.v) / Math.max(me.h, 1e-6));
    }
    const score = Math.min(1, room / CLEAR) * Math.sqrt(me.h);
    if (!best || score > best.score) best = { t, score };
  }
  return best?.t ?? null;
}

/** 離第 t 秒最近、這個編號看得到的那一刻（問「是不是同一個人」時，看他跟丟前、出現後的樣子）。沒有畫面就 null。 */
export function nearMoment(no: number, t: number, paths: Path[], tracks: VideoTrack[]): number | null {
  let best: number | null = null;
  for (const p of paths) if (!p.ball) for (const x of p.t) if ((best === null || Math.abs(x - t) < Math.abs(best - t)) && splitNumber(p.no, x, tracks) === no) best = x;
  return best;
}

export type Double = { player: string; a: number; b: number; t: number };

/** 同一位球員的兩個編號同時出現在不同地方 → 至少有一個選錯了。每一對只說一次，t = 第一次發生的時間。 */
export function doubles(paths: Path[], tracks: VideoTrack[], cam: Camera): Double[] {
  const by = new Map<string, Map<number, { t: number; x: number; y: number }[]>>();
  const player = new Map(tracks.filter((t) => t.player_id).map((t) => [t.track_no, t.player_id!]));
  if (player.size === 0) return [];
  for (const p of paths) {
    if (p.ball) continue;
    let last = -1;
    for (let i = 0; i < p.t.length; i++) {
      const tick = Math.floor(p.t[i] * 2);               // 每半秒看一次就夠
      if (tick === last) continue;
      last = tick;
      const no = splitNumber(p.no, p.t[i], tracks), who = player.get(no);
      const at = who ? toPitch(cam, p.u[i], p.v[i]) : null;
      if (!who || !at) continue;
      const mine = by.get(who) ?? new Map();
      by.set(who, mine);
      const list = mine.get(no) ?? [];
      mine.set(no, list);
      list.push({ t: tick / 2, x: at[0], y: at[1] });
    }
  }
  const out: Double[] = [];
  for (const [who, numbers] of by) {
    const nos = [...numbers.keys()].sort((a, b) => a - b);
    for (let i = 0; i < nos.length; i++) for (let j = i + 1; j < nos.length; j++) {
      const there = new Map(numbers.get(nos[i])!.map((m) => [m.t, m]));
      const both = numbers.get(nos[j])!.filter((m) => { const o = there.get(m.t); return o && Math.hypot(o.x - m.x, o.y - m.y) > APART; });
      if (both.length * 0.5 >= TOGETHER) out.push({ player: who, a: nos[i], b: nos[j], t: Math.min(...both.map((m) => m.t)) });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
