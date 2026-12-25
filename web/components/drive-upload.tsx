"use client";
// v3.3 比賽頁：選影片 → 允許 Google Drive → 直接上傳到自己的 Drive（不經過我們的網站）→ cloud = true 就接著請雲端開始分析。
import { useEffect, useRef, useState } from "react";
import { startCloudJob } from "@/lib/api";
import { DRIVE_FOLDER, enoughTime, fileProblem, progressText, sizeText, type DriveGrant } from "@/lib/drive";
import { DriveError, askDrive, sendFile, startUpload, uploadedBefore, type DriveFile } from "@/lib/drive-client";
import { message } from "@/lib/status";
import { useLeaveGuard } from "./back-button";

/** ready = 影片已經在 Drive，等使用者按「開始分析」（上傳太久、Google 的允許快過期，或雲端剛剛沒回應）。 */
type Step = "pick" | "asking" | "sending" | "stopped" | "ready" | "starting" | "done";

export function DriveUpload({ matchId, cloud, active, onStarted }: {
  matchId: string; cloud: boolean; active: boolean; onStarted: () => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<Step>("pick");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(0);
  const [label, setLabel] = useState("");
  const session = useRef<string | null>(null);
  const control = useRef<AbortController | null>(null);
  const grant = useRef<DriveGrant | null>(null);
  const stored = useRef<DriveFile | null>(null);
  const guard = useLeaveGuard(step === "sending" || step === "starting");
  useEffect(() => () => control.current?.abort(), []);

  const pick = async (f: File | undefined) => {
    session.current = null;
    stored.current = null;
    setSent(0); setFile(null); setStep("pick");
    if (!f) return;
    const problem = fileProblem(f.name, f.size, new Uint8Array(await f.slice(0, 12).arrayBuffer()));
    setNote(problem ?? "");
    if (!problem) setFile(f);
  };

  /** 影片在 Drive 了 → 請雲端開始。失敗就留在 ready，可以再按，不用重新上傳。 */
  const begin = async (video: DriveFile, g: DriveGrant) => {
    setStep("starting");
    const r = await startCloudJob(matchId, video.id, g.token);
    if (r.status === "ok") { setStep("done"); await onStarted(); }
    else { setNote(message(r)); setStep("ready"); }
  };

  const start = async () => {
    const video = stored.current;
    if (!video) return;
    setNote("");
    try {
      if (!enoughTime(grant.current)) {
        const c = new AbortController();
        control.current = c;
        setStep("asking");
        grant.current = await askDrive(c.signal);
      }
      await begin(video, grant.current);
    } catch (e) {
      setNote(e instanceof DriveError ? e.message : "沒有成功，請再試一次。");
      setStep("ready");
    }
  };

  const run = async () => {
    if (!file) return;
    const c = new AbortController();
    control.current = c;
    setNote("");
    let lock: WakeLockSentinel | null = null;
    try {
      let done: DriveFile | null = null;
      if (!session.current) {
        setStep("asking");
        grant.current = await askDrive(c.signal);        // 一定要在按下按鈕後馬上開視窗
        const { token } = grant.current;
        done = await uploadedBefore(token, matchId, file);
        if (!done) session.current = await startUpload(token, matchId, file);
      }
      if (!done && session.current) {
        setStep("sending");
        lock = await navigator.wakeLock?.request("screen").catch(() => null) ?? null;   // 上傳時螢幕不要睡著
        const start = Date.now();
        let first = -1;
        done = await sendFile(session.current, file, c.signal, (n) => {
          if (first < 0) first = n;
          setSent(n);
          setLabel(progressText(n, file.size, n - first, Date.now() - start));
        });
      }
      if (done) {
        stored.current = done;
        session.current = null;
        if (!cloud) setStep("done");
        else if (enoughTime(grant.current)) await begin(done, grant.current);
        else setStep("ready");
      }
    } catch (e) {
      setNote(e instanceof DriveError ? e.message : stored.current ? "沒有成功，請再試一次。" : "上傳失敗，請再試一次。");
      setStep(stored.current ? "ready" : session.current ? "stopped" : "pick");      // 已經在 Drive 就不用重傳
      if (e instanceof DriveError && /過期|大小不對|停止了/.test(e.message)) { session.current = null; setStep("pick"); }
    } finally { void lock?.release().catch(() => undefined); }
  };

  if (active && (step === "pick" || step === "ready" || step === "done")) return note ? <p role="alert" style={{ margin: 0, color: "var(--orange)" }}>{note}</p> : null;

  const percent = file ? Math.floor((sent / file.size) * 100) : 0;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {guard}
      {(step === "pick" || step === "stopped") && (
        <label className="stack" style={{ gap: 4 }}>
          <span style={{ fontWeight: 600 }}>選電腦或手機上的比賽影片</span>
          <input type="file" accept="video/*,.mkv" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      )}
      {file && step === "pick" && (
        <div className="stack" style={{ gap: 6 }}>
          <button type="button" className="btn btn-main" onClick={() => void run()}>{cloud ? "上傳並開始分析" : "上傳到我的 Google Drive"}（{sizeText(file.size)}）</button>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>
            {cloud && "影片會先放到你自己的 Google Drive，再由雲端分析。"}會跳出 Google 視窗請你允許。我們只看得到這個網站放進去的檔案，看不到你 Drive 裡的其他東西。
          </p>
        </div>
      )}
      {step === "asking" && (
        <div className="chips" style={{ alignItems: "center" }}>
          <span>請在 Google 的視窗按「允許」…</span>
          <button type="button" className="btn btn-line btn-sm" onClick={() => control.current?.abort()}>取消</button>
        </div>
      )}
      {file && (step === "sending" || step === "stopped") && (
        <>
          <div className="progress" role="progressbar" aria-label="上傳進度" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="chips" style={{ alignItems: "center" }}>
            <span className="num">{step === "sending" ? `上傳中 ${label || "0%"}` : `停在 ${percent}%`}</span>
            {step === "sending"
              ? <button type="button" className="btn btn-line btn-sm" onClick={() => control.current?.abort()}>暫停</button>
              : <button type="button" className="btn btn-sm" onClick={() => void run()}>接著上傳</button>}
          </div>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>{cloud ? "上傳完、看到「雲端分析已經排隊」之後，就可以關掉這一頁。" : "上傳完之前不要關掉這一頁。"}</p>
        </>
      )}
      {step === "starting" && <p style={{ margin: 0 }}>影片上傳好了，正在請雲端開始…</p>}
      {step === "ready" && (
        <div className="stack" style={{ gap: 6 }}>
          <p style={{ margin: 0 }}>✓ 影片上傳好了，再按一下就開始分析。</p>
          <button type="button" className="btn btn-main" onClick={() => void start()}>開始分析</button>
        </div>
      )}
      {step === "done" && file && (
        <p style={{ margin: 0 }}>✓ 影片已經在你的 Google Drive 的「{DRIVE_FOLDER}」資料夾：{file.name}</p>
      )}
      {note && <p role="alert" style={{ margin: 0, color: "var(--orange)" }}>{note}</p>}
    </div>
  );
}
