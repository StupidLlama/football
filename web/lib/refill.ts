// 能力表：哪些項目、哪一步「這次」填完了（純計算）。
// 重新填的時候會先帶入上次的分數，那些還不算填完：動過滑桿，或在那一步按了「下一步」才算。第一次填沒有上次的分數，選了就算。
import type { Scores } from "./rating.ts";

export type FillState = { scores: Scores; touched: string[]; passed: number[] };

/** 這一項這次填好了嗎。refill = 有帶入上次的分數；step = 它在第幾步。 */
export const itemReady = (d: FillState, key: string, step: number, refill: boolean): boolean =>
  typeof d.scores[key] === "number" && (!refill || d.touched.includes(key) || d.passed.includes(step));

/** 每一步填完了嗎（steps = 每一步有哪些能力）。 */
export const stepsReady = (d: FillState, steps: string[][], refill: boolean): boolean[] =>
  steps.map((keys, i) => keys.every((k) => itemReady(d, k, i, refill)));

export const addOnce = <T,>(list: T[], x: T): T[] => (list.includes(x) ? list : [...list, x]);
