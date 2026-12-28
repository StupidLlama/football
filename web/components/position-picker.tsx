"use client";
// 選位置：在球場上點一下「擅長」，再點一下「不擅長」，第三下取消。
import { Glide } from "./glide";
import { PositionMap } from "./position-map";

export type PosChoice = Record<string, "good" | "bad">;

export function toChoice(good: string[], bad: string[]): PosChoice {
  const c: PosChoice = {};
  for (const p of good) c[p] = "good";
  for (const p of bad) if (!c[p]) c[p] = "bad";
  return c;
}

export function fromChoice(c: PosChoice): { good: string[]; bad: string[] } {
  const keys = Object.keys(c);
  return { good: keys.filter((k) => c[k] === "good"), bad: keys.filter((k) => c[k] === "bad") };
}

/** 點一下的下一步：沒選 → 擅長 → 不擅長 → 沒選。 */
export function nextChoice(c: PosChoice, pos: string): PosChoice {
  const next = { ...c };
  if (!c[pos]) next[pos] = "good"; else if (c[pos] === "good") next[pos] = "bad"; else delete next[pos];
  return next;
}

/** 兩份選擇一樣嗎（不管點的先後）。 */
export const sameChoice = (a: PosChoice, b: PosChoice) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

/** 在球場上選位置（我的、能力表最後一步共用）。 */
export function PositionPicker({ value, onChange }: { value: PosChoice; onChange: (v: PosChoice) => void }) {
  const { good, bad } = fromChoice(value);
  return <PositionMap good={good} bad={bad} onPick={(pos) => onChange(nextChoice(value, pos))} />;
}

export function WeakFootPicker({ value, onChange }: { value: "" | "left" | "right"; onChange: (v: "" | "left" | "right") => void }) {
  const opts: ["left" | "right" | "", string][] = [["left", "左腳"], ["right", "右腳"], ["", "不確定"]];
  return (
    <div role="radiogroup" aria-label="弱腳是哪一腳" className="seg">
      <Glide />
      {opts.map(([k, label]) => (
        <button key={label} type="button" role="radio" aria-checked={value === k} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  );
}
