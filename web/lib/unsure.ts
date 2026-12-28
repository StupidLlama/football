// v3.3 看影片時提醒「這裡 AI 沒把握」：把三種不確定的地方照時間排好，播到的時候跳一次。純計算，node --test 可以直接測。
import type { RefPlan } from "./referee.ts";
import { clock, type HintQuestion } from "./video.ts";

/** anchor = 在頁面哪裡回答；no = 先選起來的編號。 */
export type Unsure = { id: string; t: number; no: number; text: string; anchor: string };

const EARLY = 1;       // 早 1 秒出現，看得到發生什麼事
const STAY = 6;        // 影片過了 6 秒就收起來
const JUMP = 3;        // 一次前進超過 3 秒 = 使用者自己跳的，中間的不要一次全部跳出來

export function unsureSpots(questions: HintQuestion[], twice: { player: string; a: number; b: number; t: number }[], cuts: RefPlan["cuts"], extra: { no: number; side: "A" | "B"; t: number }[] = [], name = (side: "A" | "B") => `${side} 隊`): Unsure[] {
  const asked = questions.map((q): Unsure => (q.kind === "crossing"
    ? { id: q.hints[0].id, t: q.t, no: q.b1.track_no, text: `編號 ${q.a1.track_no} 和 ${q.a2.track_no} 擦身而過，可能換人了`, anchor: `ask-${q.hints[0].id}` }
    : { id: q.hint.id, t: Number(q.hint.t), no: q.b.track_no, text: `編號 ${q.a.track_no} 跟丟了，${q.b.track_no} 可能是同一個人`, anchor: `ask-${q.hint.id}` }));
  const two = twice.map((d): Unsure => ({ id: `two-${d.a}-${d.b}`, t: d.t, no: d.b, text: `編號 ${d.a} 和 ${d.b} 寫成同一位球員，但是在兩個地方`, anchor: "ask-two" }));
  const cut = cuts.map((c): Unsure => ({ id: `cut-${c.track.id}`, t: c.at, no: c.track.track_no, text: `編號 ${c.track.track_no} 一段是球員、一段是主審`, anchor: "ask-cut" }));
  const many = extra.map((x): Unsure => ({ id: `extra-${x.no}`, t: x.t, no: x.no, text: `${name(x.side)}超過 11 個人，編號 ${x.no} 可能不是場上球員`, anchor: "ask-extra" }));
  return [...asked, ...two, ...cut, ...many].filter((x) => Number.isFinite(x.t)).sort((a, b) => a.t - b.t);
}

/** 影片從 from 播到 to：剛好播到的那一個（同時好幾個就拿最近的）；跳著看的時候不跳。 */
export function justReached(list: Unsure[], from: number, to: number): Unsure | null {
  if (to <= from || to - from > JUMP) return null;
  return list.filter((x) => x.t - EARLY > from && x.t - EARLY <= to).at(-1) ?? null;
}
/** 還在那一刻附近嗎（離開就收起來）。 */
export const stillNear = (x: Unsure, time: number) => time >= x.t - EARLY - 1 && time <= x.t + STAY;
/** 下一個不確定的地方；後面沒有了就從頭。 */
export const nextUnsure = (list: Unsure[], time: number): Unsure | null => list.find((x) => x.t > time + 0.5) ?? list[0] ?? null;
export const unsureLabel = (x: Unsure) => `${clock(x.t)} ${x.text}`;
