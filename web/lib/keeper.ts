// v3.3 找出守門員（Evan 2026-12-26 的點子：大部分時間都在球門附近的那個人）。純計算，不 import React。
//
// 白話：每一秒，在左右兩個球門前各點一次名：「離這個球門最近的是誰？」守門員幾乎每次都是他。
// 但追蹤編號會換人，角球時前鋒也會站得更裡面，所以再加一個線索：規則規定守門員的衣服要跟兩隊都不一樣。
// 1. 先看「離球門最近、又穿得跟兩隊都不一樣」的人平常穿什麼顏色 → 這一邊守門員的球衣。
// 2. 再一秒一秒看：離球門最近的幾個人裡，穿這個顏色的就是守門員。
// 兩隊的守門員如果穿得跟隊友一樣，就只看位置，條件嚴一點。
import { footAt, splitNumber, type Path } from "./livemap.ts";
import { toPitch, type Camera, type XY } from "./pitch.ts";
import { shirtsBySecond, teamKits, type Lab } from "./referee.ts";
import { notPlayer, type VideoTrack } from "./video.ts";

export type Side = "left" | "right";
/** 守門員在 no 號上，從 from 秒到 to 秒。team = 他守的是哪一隊的球門。 */
export type KeeperSpan = { no: number; side: Side; from: number; to: number; team: "A" | "B" | null };

const REACH = 38;       // 離球門中間幾公尺以內（現在的守門員會站到禁區外面）
const RANK = 3;         // 離球門最近的前幾個人
const ODD = 9;          // 上衣色調離兩隊都超過這麼多（Lab）→ 穿得不一樣
const SAME = 8;         // 跟守門員球衣差多少以內算同一件
const LEARN = 10;       // 至少看過幾秒，才知道守門員穿什麼
const SHORTEST = 4;     // 一段至少幾秒
const GAP = 3;          // 中間斷幾秒以內還算同一段
const ALONE = 15;       // 不知道球衣時：要連續幾秒都是離球門最近的
const AROUND = 60;      // 看前後幾秒兩隊平均站在哪，決定他守的是哪一隊的球門
const HOME = 20;        // 不知道球衣時：平常要離球門這麼近

const middle = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)];
const hue = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
type One = { no: number; d: number; x: number; hue: XY | null };

export function findKeepers(paths: Path[], cam: Camera, tracks: VideoTrack[], skip: (no: number, t: number) => boolean): KeeperSpan[] {
  const { length: L, width: W } = cam.size, kits = teamKits(paths, tracks), byNo = new Map(tracks.map((t) => [t.track_no, t]));
  let end = 0;
  for (const p of paths) if (!p.ball && p.t.length) end = Math.max(end, Math.floor(p.t[p.t.length - 1]));
  const secs: One[][] = Array.from({ length: end + 1 }, () => []), mid: Record<"A" | "B", number[][]> = { A: secs.map(() => []), B: secs.map(() => []) };
  for (const p of paths) {
    if (p.ball) continue;
    const shirts = new Map(shirtsBySecond(p).map((s) => [s.s, s.shirt]));
    for (let s = Math.ceil(p.t[0]); s <= p.t[p.t.length - 1]; s++) {
      const f = footAt(p, s), at = f && toPitch(cam, f.u, f.v), no = splitNumber(p.no, s, tracks);
      if (!at || skip(no, s) || at[0] < -1.5 || at[0] > L + 1.5 || at[1] < 0 || at[1] > W) continue;
      const shirt: Lab | undefined = shirts.get(s), tr = byNo.get(no);
      secs[s].push({ no, x: at[0], d: Math.hypot(Math.min(at[0], L - at[0]), at[1] - W / 2), hue: shirt ? [shirt[1], shirt[2]] : null });
      if (tr?.team_side && !notPlayer(tr)) mid[tr.team_side][s].push(at[0]);
    }
  }
  const out: KeeperSpan[] = [];
  for (const side of ["left", "right"] as const) {
    const near = secs.map((all) => all.filter((o) => (side === "left" ? o.x < L / 2 : o.x > L / 2) && o.d <= REACH).sort((a, b) => a.d - b.d).slice(0, RANK));
    const unlike = (h: XY) => kits !== null && Math.min(hue(h, [kits.A.mid[1], kits.A.mid[2]]), hue(h, [kits.B.mid[1], kits.B.mid[2]])) >= ODD;
    const worn = near.flatMap((all) => (all[0]?.hue && unlike(all[0].hue) ? [all[0].hue] : []));
    const shirt: XY | null = worn.length >= LEARN ? [middle(worn.map((h) => h[0])), middle(worn.map((h) => h[1]))] : null;
    const sure = near.map((all) => (shirt ? all.find((o) => o.hue && hue(o.hue, shirt) <= SAME && unlike(o.hue)) : all[0]) ?? null);
    // 陽光、陰影會讓顏色偏掉幾秒：這個編號離球門最近的時候，有四分之一以上顏色都對 → 其他幾秒也算他
    const often = (no: number) => { const all = near.flatMap((x, s) => (x[0]?.no === no ? [sure[s]?.no === no] : [])); const n = all.filter(Boolean).length; return n >= SHORTEST && n >= all.length / 4; };
    const steady = new Set([...new Set(near.flatMap((x) => (x[0] ? [x[0].no] : [])))].filter(often));
    // 守門員會跟著隊友往前站到中場附近（132831 站到 40 公尺外）：這一邊確定當過守門員的編號，衣服還是那件就還是他
    const wore = new Map<number, number>();
    for (const o of sure) if (shirt && o) wore.set(o.no, (wore.get(o.no) ?? 0) + 1);
    const forward = (s: number) => (shirt ? secs[s].find((o) => (wore.get(o.no) ?? 0) >= SHORTEST && o.hue && hue(o.hue, shirt) <= SAME && kits !== null && hue(o.hue, shirt) < Math.min(hue(o.hue, [kits.A.mid[1], kits.A.mid[2]]), hue(o.hue, [kits.B.mid[1], kits.B.mid[2]]))) : null) ?? null;
    const pick = near.map((all, s) => sure[s] ?? (all[0] && steady.has(all[0].no) ? all[0] : null) ?? forward(s));
    let now: { no: number; from: number; to: number; d: number[] } | null = null;
    const close = () => {
      if (now && (shirt ? now.to - now.from >= SHORTEST : now.to - now.from >= ALONE && middle(now.d) <= HOME)) {
        const where = (t: "A" | "B") => mid[t].slice(Math.max(0, now!.from - AROUND), now!.to + AROUND).flat(), a = where("A"), b = where("B");
        const first = a.length && b.length ? (middle(a) < middle(b) ? "A" : "B") : null;      // 平均站得比較左邊的那隊，守左邊的球門
        out.push({ no: now.no, side, from: now.from, to: now.to, team: first && (side === "left" ? first : first === "A" ? "B" : "A") });
      }
      now = null;
    };
    pick.forEach((o, s) => {
      if (!o) return;
      const cur = now as { no: number; from: number; to: number; d: number[] } | null;
      if (cur && cur.no === o.no && s - cur.to <= GAP) { cur.to = s; cur.d.push(o.d); return; }
      close();
      now = { no: o.no, from: s, to: s, d: [o.d] };
    });
    close();
  }
  return out;
}

/** 第 t 秒，no 號是不是守門員。 */
export const keeperAt = (spans: KeeperSpan[], no: number, t: number): KeeperSpan | null =>
  spans.find((s) => s.no === no && t >= s.from - 0.5 && t <= s.to + 0.5) ?? null;
