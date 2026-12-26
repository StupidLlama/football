"use client";
// 出席／請假：手機用的大按鈕，一鍵完成。再點一次已選的那顆＝清掉（變回還沒回覆）。
// 按下去馬上變色、人數馬上變，背後才存；沒存成功會變回來並說明原因。
import { setAttendance, setPracticeAttendance, type AttendanceAnswer } from "@/lib/api";
import { answerMatch, answerPractice } from "@/lib/optimistic";
import { message } from "@/lib/status";
import { useTeam } from "@/lib/team";
import { useToast } from "./ui";

/** 登記出席：what = 比賽或練習；forOther = 球隊管理員幫別人改。 */
export function useAnswer(what: "match" | "practice") {
  const { optimistic } = useTeam();
  const say = useToast();
  return async (id: string, player: string, next: AttendanceAnswer | null, forOther = false) => {
    const target = forOther ? player : null;
    const [change, send] = what === "match"
      ? [answerMatch(id, player, next), () => setAttendance(id, next, "", target)]
      : [answerPractice(id, player, next), () => setPracticeAttendance(id, next, "", target)];
    const r = await optimistic(`${what}:${id}:${player}`, change, send);
    if (r.status === "ok") { if (!forOther) say(next === "in" ? "已登記出席" : next === "out" ? "已登記請假" : "已清掉登記"); }
    else say(`沒有存成功，已經改回來：${message(r)}`);
  };
}

export function AttendanceButtons({ answer, locked, onAnswer, what = "比賽" }: {
  answer: AttendanceAnswer | null; locked: boolean; onAnswer: (next: AttendanceAnswer | null) => Promise<void>;
  /** 鎖住時說明裡的名稱：比賽（預設）或練習 */
  what?: "比賽" | "練習";
}) {
  const archived = !!useTeam().view?.archived;   // 舊賽季：只能看

  const tap = (want: AttendanceAnswer) => {
    if (!locked && !archived) void onAnswer(answer === want ? null : want);
  };

  if (archived) {
    return (
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        {answer === "in" ? "出席" : answer === "out" ? "請假" : "沒有回覆"}（舊賽季，只能看）
      </p>
    );
  }

  if (locked) {
    return (
      <p className="faint" style={{ margin: 0, fontSize: 13 }}>
        {answer === "in" ? "已登記出席" : answer === "out" ? "已登記請假" : "還沒回覆"}（{what}已經開始，不能再改；需要更正請找球隊管理員）
      </p>
    );
  }

  return (
    <div className="chips" role="group" aria-label="出席登記">
      <button type="button" className="btn btn-lg" aria-pressed={answer === "in"} onClick={() => tap("in")}
        style={answer === "in" ? { background: "#3B82F6", color: "#FFFFFF", border: 0, fontWeight: 700 } : { border: "1px solid #60A5FA", background: "transparent", color: "#93C5FD" }}>
        出席
      </button>
      <button type="button" className="btn btn-lg" aria-pressed={answer === "out"} onClick={() => tap("out")}
        style={answer === "out" ? { background: "#F59E0B", color: "#1A1206", border: 0, fontWeight: 700 } : { border: "1px solid #F59E0B", background: "transparent", color: "#FBBF5A" }}>
        請假
      </button>
    </div>
  );
}

/** 球隊管理員幫一位球員改出席。 */
export function AnswerRow({ what, id, playerId, name, status }: {
  what: "match" | "practice"; id: string; playerId: string; name: string; status: AttendanceAnswer | null;
}) {
  const save = useAnswer(what);
  const tap = (want: AttendanceAnswer) => void save(id, playerId, status === want ? null : want, true);
  return (
    <div className="row" style={{ flexWrap: "wrap" }}>
      <span style={{ flex: 1, minWidth: 0 }}>{name}</span>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={status === "in"} onClick={() => tap("in")}>出席</button>
        <button type="button" className="chip" aria-pressed={status === "out"} onClick={() => tap("out")}>請假</button>
      </div>
    </div>
  );
}
