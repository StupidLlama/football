"use client";
// v3.3 比賽頁：選影片 → 允許 Google Drive → 直接上傳到自己的 Drive（不經過我們的網站）。
import { useEffect, useRef, useState } from "react";
import { DRIVE_FOLDER, fileProblem, progressText, sizeText } from "@/lib/drive";
import { DriveError, askDrive, sendFile, startUpload, uploadedBefore, type DriveFile } from "@/lib/drive-client";
import { useLeaveGuard } from "./back-button";

type Step = "pick" | "asking" | "sending" | "stopped" | "done";

export function DriveUpload({ matchId, onDone }: { matchId: string; onDone?: (file: DriveFile) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<Step>("pick");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(0);
  const [label, setLabel] = useState("");
  const session = useRef<string | null>(null);
  const control = useRef<AbortController | null>(null);
  const guard = useLeaveGuard(step === "sending");
  useEffect(() => () => control.current?.abort(), []);

  const pick = async (f: File | undefined) => {
    session.current = null;
    setSent(0); setFile(null); setStep("pick");
    if (!f) return;
    const problem = fileProblem(f.name, f.size, new Uint8Array(await f.slice(0, 12).arrayBuffer()));
    setNote(problem ?? "");
    if (!problem) setFile(f);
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
        const token = await askDrive(c.signal);          // 一定要在按下按鈕後馬上開視窗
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
      if (done) { setStep("done"); onDone?.(done); }
    } catch (e) {
      setNote(e instanceof DriveError ? e.message : "上傳失敗，請再試一次。");
      setStep(session.current ? "stopped" : "pick");
      if (e instanceof DriveError && /過期|大小不對|停止了/.test(e.message)) { session.current = null; setStep("pick"); }
    } finally { void lock?.release().catch(() => undefined); }
  };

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
          <button type="button" className="btn btn-main" onClick={() => void run()}>上傳到我的 Google Drive（{sizeText(file.size)}）</button>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>
            會跳出 Google 視窗請你允許。我們只看得到這個網站放進去的檔案，看不到你 Drive 裡的其他東西。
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
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>上傳完之前不要關掉這一頁。</p>
        </>
      )}
      {step === "done" && file && (
        <p style={{ margin: 0 }}>✓ 影片已經在你的 Google Drive 的「{DRIVE_FOLDER}」資料夾：{file.name}</p>
      )}
      {note && <p role="alert" style={{ margin: 0, color: "var(--orange)" }}>{note}</p>}
    </div>
  );
}
