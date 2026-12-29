// v3.0 比賽影片分析：狀態文字、品質原因的白話翻譯（純計算，跟 domain/video.py 的原因代碼一致，tests/test_v30.py 會檢查）。

export type VideoStatus = "queued" | "processing" | "done" | "failed" | "cancelled";
export type VideoGrade = "ok" | "low" | "reject";
export type MatchVideo = {
  id: string; team_id: string; match_id: string; file_name: string; status: VideoStatus; progress: number;
  grade: VideoGrade | null; reasons: string[]; width: number | null; height: number | null;
  fps: number | null; seconds: number | null; error: string; created_at: string; updated_at: string;
  /** v3.1.2：A、B 哪一隊是我們（球隊管理員選的）；unsure = 分不出來，null = 還沒選 */
  our_side: OurSide | null;
  /** v3.3：誰跑的。cloud = 雲端（算額度），colab = 球隊管理員自己的 Colab */
  runner: "colab" | "cloud";
};
export type OurSide = "A" | "B" | "unsure";

/** v3.1 一個追蹤編號（YOLO＋ByteTrack），球隊管理員對應到球員。 */
export type VideoTrack = {
  id: string; video_id: string; team_id: string; track_no: number; team_side: "A" | "B" | null; color: string | null;
  first_s: number; last_s: number; seen_s: number; x: number; y: number; player_id: string | null; assigned_at: string | null;
  /** v3.1.2：Colab 猜的角色（player 球員、keeper 可能是守門員、other 裁判或場邊的人）；切出來的編號記從哪個號碼的第幾秒 */
  role: TrackRole; split_from: number | null; split_at: number | null;
};
export type TrackRole = "player" | "keeper" | "other";

/** v3.1.1 片段合併沒把握的地方：「編號 b 可能是編號 a」（same）或「a 跟別人在 t 秒擦身而過，之後可能是 b」（crossing）。 */
export type VideoHint = {
  id: string; video_id: string; team_id: string; a_no: number; b_no: number; kind: "same" | "crossing";
  t: number; score: number; answer: "yes" | "no" | null; answered_by: string | null; answered_at: string | null;
};

/** v3.1.2 追蹤編號的小圖（64×106 JPEG，base64）。只有球隊管理員讀得到，30 天後刪掉。 */
export type VideoThumb = { video_id: string; track_no: number; idx: number; t: number; jpeg: string };

export const REASON_TEXT: Record<string, string> = {
  resolution: "解析度不到 1080p",
  fps: "幀率要在每秒 25–60 格",
  too_long: "影片超過 120 分鐘",
  too_short: "影片不到 1 分鐘",
  unreadable: "讀不到影片畫面（檔案壞掉或格式不支援）",
  blurry: "畫面太糊",
  dark: "畫面太暗",
  bright: "畫面太亮（過曝）",
  shaky: "鏡頭晃動或移動太多",
  no_lines: "看不太到場地線",
};

export const GRADE_TEXT: Record<VideoGrade, string> = { ok: "品質合格", low: "可以分析，但可信度低", reject: "影片不合格" };

export const reasonText = (code: string) => REASON_TEXT[code] ?? code;

/** 這場比賽最新的一次分析（取消的不算）。 */
export function latestVideo(videos: MatchVideo[], matchId: string): MatchVideo | null {
  let best: MatchVideo | null = null;
  for (const v of videos) {
    if (v.match_id !== matchId || v.status === "cancelled") continue;
    if (!best || v.created_at > best.created_at) best = v;
  }
  return best;
}

export const STALL_MINUTES = 10;

/** 處理中、但超過 10 分鐘沒有收到進度：Colab 可能斷線或分頁被關掉了。 */
export function isStalled(v: MatchVideo | null, now: number = Date.now()): boolean {
  if (!v || v.status !== "processing" || !v.updated_at) return false;
  return now - Date.parse(v.updated_at) > STALL_MINUTES * 60_000;
}

/** 雲端先跟網站說「完成」，才把結果檔放進 Drive（慢幾秒到一分鐘）。剛完成的話要等一下，不是找不到。 */
export const maySaveStill = (v: Pick<MatchVideo, "runner" | "updated_at">, now: number = Date.now()): boolean =>
  v.runner === "cloud" && now - Date.parse(v.updated_at) < 10 * 60_000;
/** 影片找到了、結果檔沒有：跟使用者說下一步。Colab 存的檔案，網站的 Drive 權限看不到，不用重新分析。 */
export const noResultText = (runner: MatchVideo["runner"]): string => runner === "cloud"
  ? "找到影片了，但是雲端的結果檔還沒進你的 Drive。過一兩分鐘再按一次，不用重新分析。還是沒有的話，請告訴網站管理員。"
  : "這次是用 Colab 分析的，網站看不到 Colab 存的檔案。請在下面選影片和旁邊的 .stitched.csv，不用重新分析。";

export const isActive = (v: MatchVideo | null) => !!v && (v.status === "queued" || v.status === "processing");

/** 比賽列表、比賽頁上的一句話，例如「分析中 35%」「影片不合格」。 */
export function videoLabel(v: MatchVideo | null): string {
  if (!v) return "";
  if (v.status === "queued") return "等待分析";
  if (v.status === "processing") return `分析中 ${v.progress}%`;
  if (v.status === "failed") return "分析失敗";
  if (v.status === "done" && v.grade) return GRADE_TEXT[v.grade];
  return "";
}

/** 影片資訊：「1920×1080 · 30 fps · 90 分鐘」 */
export function videoInfo(v: MatchVideo): string {
  const parts: string[] = [];
  if (v.width && v.height) parts.push(`${v.width}×${v.height}`);
  if (v.fps) parts.push(`${Math.round(Number(v.fps))} fps`);
  if (v.seconds) parts.push(`${Math.round(Number(v.seconds) / 60)} 分鐘`);
  return parts.join(" · ");
}

/** 在 Colab 打開筆記本的網址（筆記本在 repo 的 main 分支）。 */
export const NOTEBOOK_URL = "https://colab.research.google.com/github/StupidLlama/football/blob/main/analysis/potato_v3.ipynb";

// ---------- v3.1 追蹤編號 ----------

/** 影片裡的時間「12:34」或「1:02:03」。 */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number(seconds)));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(r).padStart(2, "0")}`;
}

/** 畫面位置的白話（跟 domain/tracking.py 的 screen_area 一樣）。 */
export function screenArea(x: number, y: number): string {
  const col = x < 1 / 3 ? "左" : x > 2 / 3 ? "右" : "中";
  const row = y < 1 / 3 ? "上" : y > 2 / 3 ? "下" : "";
  if (col === "中") return row ? `中${row}` : "中間";
  return col + (row || "邊");
}

/** 「A 隊 · 3:05 出現 · 看得到 18 分鐘 · 畫面左下」 */
export function trackLine(t: VideoTrack, our: OurSide | null = null): string {
  const parts: string[] = [];
  if (t.role === "keeper") parts.push("可能是守門員");
  else if (t.role === "other") parts.push("可能是裁判或場邊的人");
  else if (isOpponent(t, our)) parts.push("對手");
  else if (t.team_side && (our === null || our === "unsure")) parts.push(`${t.team_side} 隊`);
  if (t.split_from !== null && t.split_from !== undefined && t.split_at !== null) {
    parts.push(`從編號 ${t.split_from} 的 ${clock(Number(t.split_at))} 切出來`);
  }
  parts.push(`${clock(t.first_s)} 出現`);
  const min = Number(t.seen_s) / 60;
  parts.push(min >= 1 ? `看得到 ${Math.round(min)} 分鐘` : `看得到 ${Math.round(Number(t.seen_s))} 秒`);
  parts.push(`畫面${screenArea(Number(t.x), Number(t.y))}`);
  return parts.join(" · ");
}

/** 已對應幾個：「已對應 5 / 22」 */
export function assignedCount(tracks: VideoTrack[]): { done: number; total: number } {
  return { done: tracks.filter((t) => t.player_id).length, total: tracks.length };
}

// ---------- v3.1.1 修正工具 ----------

/** 這個編號是不是「可能不是場上球員」（v3.1.2 Colab 猜的；舊資料沒有 role 就當球員）。 */
export function notPlayer(t: VideoTrack): boolean {
  return t.role === "keeper" || t.role === "other";
}

/** 這個編號是不是對手（v3.1.2：選好哪一隊是我們之後）。對應過球員的、不確定隊伍的都不算對手，才不會被收起來找不到。 */
export function isOpponent(t: VideoTrack, our: OurSide | null): boolean {
  if (our !== "A" && our !== "B") return false;
  return !t.player_id && !notPlayer(t) && t.team_side !== null && t.team_side !== our;
}

/** 問「哪一隊是我們」用的：每一隊有哪些編號、平均球衣顏色（沒有小圖時才用，有小圖看 lib/shirt.ts）、
 *  挑幾個有小圖而且看得最久的編號給人看。只有一隊時回傳 null（不用問）。 */
export function teamSides(tracks: VideoTrack[], hasPic: (no: number) => boolean, show = 4):
  { side: "A" | "B"; count: number; color: string | null; numbers: number[]; examples: number[] }[] | null {
  const out = (["A", "B"] as const).map((side) => {
    const ts = tracks.filter((t) => t.team_side === side && !notPlayer(t)).sort((a, b) => Number(b.seen_s) - Number(a.seen_s));
    const rgb = [0, 0, 0];
    let w = 0;
    for (const t of ts) {
      if (!t.color) continue;
      const s = Number(t.seen_s);
      w += s;
      [1, 3, 5].forEach((i, k) => { rgb[k] += parseInt(t.color!.slice(i, i + 2), 16) * s; });
    }
    return {
      side, count: ts.length, numbers: ts.map((t) => t.track_no),
      color: w ? `#${rgb.map((v) => Math.round(v / w).toString(16).padStart(2, "0")).join("")}` : null,
      examples: ts.filter((t) => hasPic(t.track_no)).slice(0, show).map((t) => t.track_no),
    };
  });
  return out.every((s) => s.count > 0) ? out : null;
}

/** 依球員分組（照名單順序），沒對應的放最後（看得最久的在前面）；對手、可能不是球員的另外放。 */
export function groupTracks(tracks: VideoTrack[], playerOrder: string[], our: OurSide | null = null):
  { groups: { player_id: string; tracks: VideoTrack[]; seen_s: number }[]; unmatched: VideoTrack[]; others: VideoTrack[]; opponents: VideoTrack[] } {
  const by = new Map<string, VideoTrack[]>();
  for (const t of tracks) if (t.player_id) by.set(t.player_id, [...(by.get(t.player_id) ?? []), t]);
  const rank = (id: string) => { const i = playerOrder.indexOf(id); return i < 0 ? playerOrder.length : i; };
  const groups = [...by.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([player_id, ts]) => ({
      player_id, tracks: [...ts].sort((a, b) => Number(a.first_s) - Number(b.first_s)),
      seen_s: ts.reduce((n, t) => n + Number(t.seen_s), 0),
    }));
  const open = tracks.filter((t) => !t.player_id).sort((a, b) => Number(b.seen_s) - Number(a.seen_s));
  return {
    groups, unmatched: open.filter((t) => !notPlayer(t) && !isOpponent(t, our)),
    others: open.filter(notPlayer), opponents: open.filter((t) => isOpponent(t, our)),
  };
}

export type SameQuestion = { kind: "same"; hint: VideoHint; a: VideoTrack; b: VideoTrack };
export type CrossQuestion = { kind: "crossing"; hints: [VideoHint, VideoHint]; a1: VideoTrack; a2: VideoTrack; b1: VideoTrack; b2: VideoTrack; t: number };
export type HintQuestion = SameQuestion | CrossQuestion;
export const questionId = (q: HintQuestion) => (q.kind === "same" ? q.hint.id : q.hints[0].id);
/** 到影片上看這個編號：t = 那一秒附近，沒給就挑最清楚的一刻；name = 順便問他是誰。 */
export type Look = { no: number; t?: number; name?: boolean };
/** 一題要看的人：跟丟、擦身而過之前是誰，之後是誰。第一個 = 問的時候先看的。 */
export const questionLooks = (q: HintQuestion): (Look & { say: string })[] => (q.kind === "same"
  ? [{ no: q.b.track_no, t: Number(q.hint.t) + 0.5, say: "之後" }, { no: q.a.track_no, t: Number(q.hint.t) - 0.5, say: "之前" }]
  : [...[q.b1, q.b2].map((x) => ({ no: x.track_no, t: q.t + 1, say: "之後" })), ...[q.a1, q.a2].map((x) => ({ no: x.track_no, t: q.t - 1, say: "之前" }))]);

/** 還要問的問題：回答過的、編號不在名單裡的、兩邊都已經對應好的、全部都是對手的都不問；擦身而過的兩條提示合成一題。 */
export function hintQuestions(hints: VideoHint[], tracks: VideoTrack[], our: OurSide | null = null): HintQuestion[] {
  const no = new Map(tracks.map((t) => [t.track_no, t]));
  const open = hints.filter((h) => !h.answer && no.has(h.a_no) && no.has(h.b_no));
  const out: HintQuestion[] = [];
  const crossing = open.filter((h) => h.kind === "crossing");
  const used = new Set<string>();
  const lone: VideoHint[] = [];
  for (const h of crossing) {
    if (used.has(h.id)) continue;
    const mate = crossing.find((x) => !used.has(x.id) && x.id !== h.id && Math.abs(Number(x.t) - Number(h.t)) <= 2
      && x.a_no !== h.a_no && x.b_no !== h.b_no);
    if (!mate) { lone.push(h); continue; }       // 另一半沒列出來：當成「是不是同一人」來問
    used.add(h.id); used.add(mate.id);
    const [b1, b2] = [no.get(h.b_no)!, no.get(mate.b_no)!];
    if (b1.player_id && b2.player_id) continue;
    if ([b1, b2, no.get(h.a_no)!, no.get(mate.a_no)!].every((t) => isOpponent(t, our))) continue;
    out.push({ kind: "crossing", hints: [h, mate], a1: no.get(h.a_no)!, a2: no.get(mate.a_no)!, b1, b2, t: Number(h.t) });
  }
  for (const h of [...open.filter((x) => x.kind === "same"), ...lone]) {
    const a = no.get(h.a_no)!, b = no.get(h.b_no)!;
    if (a.player_id && b.player_id || isOpponent(a, our) && isOpponent(b, our)) continue;
    if (a.team_side && b.team_side && a.team_side !== b.team_side) continue;      // 分在兩隊的一定不是同一個人
    out.push({ kind: "same", hint: h, a, b });
  }
  return out;
}

/** 擦身而過：照猜的（swapped = false）或反過來，之後的編號給誰。前面的編號還沒對應就沒辦法給。 */
export function crossingPlan(q: CrossQuestion, swapped: boolean): { track: string; player: string }[] {
  const [p1, p2] = swapped ? [q.a2.player_id, q.a1.player_id] : [q.a1.player_id, q.a2.player_id];
  const out: { track: string; player: string }[] = [];
  if (p1 && !q.b1.player_id) out.push({ track: q.b1.id, player: p1 });
  if (p2 && !q.b2.player_id) out.push({ track: q.b2.id, player: p2 });
  return out;
}

/** 「還要修幾次」：沒對應的編號＋還沒回答的問題（對手和可能不是球員的不算）。 */
export function fixesLeft(tracks: VideoTrack[], questions: HintQuestion[], our: OurSide | null = null): { unassigned: number; questions: number } {
  return { unassigned: tracks.filter((t) => !t.player_id && !notPlayer(t) && !isOpponent(t, our)).length, questions: questions.length };
}

/** 把握度白話：0.8 →「很像」、0.5 →「有點像」、更低 →「不太確定」。 */
export function confidenceText(score: number): string {
  return score >= 0.7 ? "很像" : score >= 0.45 ? "有點像" : "不太確定";
}

// ---------- v3.1.2 小圖 ----------

/** 依編號分組，每組照時間先後（idx）。 */
export function thumbsByTrack(thumbs: VideoThumb[]): Map<number, VideoThumb[]> {
  const out = new Map<number, VideoThumb[]>();
  for (const t of thumbs) out.set(t.track_no, [...(out.get(t.track_no) ?? []), t]);
  for (const list of out.values()) list.sort((a, b) => a.idx - b.idx);
  return out;
}

/** 小圖的網址：只接受 JPEG 的 base64（資料庫也檢查過），其他一律不顯示。 */
export function thumbSrc(jpeg: string): string | null {
  return /^\/9j\/[A-Za-z0-9+/]+=*$/.test(jpeg) ? `data:image/jpeg;base64,${jpeg}` : null;
}

// ---------- v3.1.2 把一個編號切成兩個 ----------

/** 「1:23」「83」「1:02:03」「1:23.5」→ 秒數；看不懂就 null（跟 clock 的寫法對得起來）。 */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d{1,5}(\.\d)?$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.slice(1).some((n) => n >= 60) || nums.slice(0, -1).some((n) => !Number.isInteger(n))) return null;
  return nums.reduce((acc, n) => acc * 60 + n, 0);
}

/** 預設切在哪：第 k 張小圖和前一張的中間（「從這張開始是別人」）。 */
export function splitGuess(list: VideoThumb[], k: number): number | null {
  if (k <= 0 || k >= list.length) return null;
  return Math.round(((Number(list[k - 1].t) + Number(list[k].t)) / 2) * 10) / 10;
}

/** 切的時間對不對：要在這個編號出現和消失之間（跟資料庫 split_video_track 一樣的規則）。 */
export function splitProblem(t: VideoTrack, at: number | null): string | null {
  if (at === null) return "時間看不懂，請寫成 分:秒，例如 1:23";
  if (at <= Number(t.first_s) || at >= Number(t.last_s)) {
    return `要在 ${clock(Number(t.first_s))} 和 ${clock(Number(t.last_s))} 之間`;
  }
  return null;
}
