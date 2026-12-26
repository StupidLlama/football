"use client";
// v3.3 影片分析頁：選影片 → 允許 Google Drive → 直接上傳到自己的 Drive（不經過我們的網站）→ cloud = true 就接著請雲端開始分析。
import { useEffect, useRef, useState } from "react";
import { pingCloud, startCloudJob } from "@/lib/api";
import { DRIVE_FOLDER, enoughTime, fileProblem, progressText, readStored, sizeText, type DriveGrant } from "@/lib/drive";
import { DriveError, askDrive, markConsent, sendFile, startUpload, stillThere, switchDrive, uploadedBefore, uploadedFor, type DriveFile } from "@/lib/drive-client";
import { driveAccount } from "@/lib/drive-account";
import { startsAlone } from "@/lib/analyse";
import { quotaProblem, quotaText, type CloudQuota } from "@/lib/cloud";
import { message } from "@/lib/status";
import type { MatchVideo } from "@/lib/video";
import { useLeaveGuard } from "./back-button";
import { ConsentTick } from "./consent-tick";
import { useToast } from "./ui";

/** 影片幾秒（瀏覽器只讀檔頭，不會把整支讀完）；這種格式瀏覽器讀不懂（mkv 之類）就是 null。 */
function lengthOf(file: File): Promise<number | null> {
  return new Promise((done) => {
    const el = document.createElement("video"), url = URL.createObjectURL(file);
    const end = (s: number | null) => { clearTimeout(timer); el.removeAttribute("src"); URL.revokeObjectURL(url); done(s); };
    const timer = setTimeout(() => end(null), 8000);
    el.preload = "metadata";
    el.onloadedmetadata = () => end(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null);
    el.onerror = () => end(null);
    el.src = url;
  });
}

/** ready = 影片已經在 Drive，等使用者按「開始分析」（上傳太久、Google 的允許快過期，或雲端剛剛沒回應）。 */
type Step = "pick" | "asking" | "sending" | "stopped" | "ready" | "starting" | "done";

export function DriveUpload({ matchId, cloud, active, onStarted, video = null, auto = false, quota = null }: {
  matchId: string; cloud: boolean; active: boolean; onStarted: () => Promise<void>;
  /** 這場最近一次分析；auto = 剛剛親手選了這場 */
  video?: MatchVideo | null; auto?: boolean;
  /** 這一隊剩下的雲端額度；null = 還不知道 */
  quota?: CloudQuota | null;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<Step>("pick");
  const [note, setNote] = useState("");
  const [seconds, setSeconds] = useState<number | null>(null);
  const short = cloud ? quotaProblem(quota, seconds) : null;      // 額度不夠：不要讓人白白上傳好幾 GB
  const [sent, setSent] = useState(0);
  const [label, setLabel] = useState("");
  const session = useRef<string | null>(null);
  const control = useRef<AbortController | null>(null);
  const grant = useRef<DriveGrant | null>(null);
  const stored = useRef<DriveFile | null>(null);
  const [kept, setKept] = useState<DriveFile | null>(null);      // 之前就在 Drive 的那支：不用再選檔案、不用再上傳
  const [agree, setAgree] = useState(false);                     // 這一次勾了「球員都同意」
  const memory = `fap.drive.${matchId}`;
  const [account, setAccount] = useState("");
  useEffect(() => { if (step === "pick" || step === "ready") setAccount(driveAccount()); }, [step]);
  const say = useToast();
  const guard = useLeaveGuard(step === "sending" || step === "starting");
  useEffect(() => { if (cloud) try { setKept(readStored(localStorage.getItem(memory))); } catch { /* 無痕模式 */ } }, [cloud, memory]);
  const remember = (f: DriveFile | null) => {
    setKept(f);
    try {
      if (f) localStorage.setItem(memory, JSON.stringify({ id: f.id, name: f.name, size: String(f.size), ...(f.consented ? { consented: f.consented } : {}) })); else localStorage.removeItem(memory);
    } catch { /* 無痕模式：這次用得到，下次要重選 */ }
  };
  useEffect(() => () => control.current?.abort(), []);

  const pick = async (f: File | undefined) => {
    session.current = null;
    stored.current = null;
    setSent(0); setFile(null); setSeconds(null); setStep("pick"); setAgree(false);
    if (!f) return;
    const problem = fileProblem(f.name, f.size, new Uint8Array(await f.slice(0, 12).arrayBuffer()));
    setNote(problem ?? "");
    if (problem) return;
    if (cloud) setSeconds(await lengthOf(f));
    setFile(f);
  };

  /** 影片在 Drive 了 → 請雲端開始。失敗就留在 ready，可以再按，不用重新上傳。 */
  const began = useRef(false);      // 這一頁開始過了：下面的「自己開始」不要再來一次
  const begin = async (video: DriveFile, g: DriveGrant) => {
    began.current = true;
    setStep("starting");
    const r = await startCloudJob(matchId, video.id, g.token);
    if (r.status === "ok") { setStep("done"); await onStarted(); }
    else { setNote(message(r)); setStep("ready"); }
  };

  const start = async () => {
    let video = stored.current ?? kept;
    if (!video || (!video.consented && !agree)) return;
    const back: Step = stored.current ? "ready" : "pick";
    setNote("");
    try {
      if (!enoughTime(grant.current)) {
        const c = new AbortController();
        control.current = c;
        setStep("asking");
        grant.current = await askDrive(c.signal);
      }
      if (!(await stillThere(grant.current.token, video.id))) {
        stored.current = null;
        remember(null);
        setNote("你的 Google Drive 裡找不到這支影片了，請重新選影片上傳。");
        setStep("pick");
        return;
      }
      if (!video.consented) video = { ...video, consented: await markConsent(grant.current.token, video.id) };
      stored.current = video;
      if (cloud) remember(video);
      await begin(video, grant.current);
    } catch (e) {
      setNote(e instanceof DriveError ? e.message : "沒有成功，請再試一次。");
      setStep(stored.current ? "ready" : back);
    }
  };

  // 選了比賽、影片已經在 Drive → 不用再按一次。只試一次；Google 的視窗被擋掉的話，下面還有按鈕
  useEffect(() => {
    if (began.current || !startsAlone(auto, cloud, kept !== null && !!kept.consented, video)) return;   // 還沒勾過同意的影片不會自己開始
    began.current = true;
    void start();
  });

  /** 在別台電腦上傳過：這台不知道，問 Drive。找到就直接開始。 */
  const look = async () => {
    setNote("");
    const c = new AbortController();
    control.current = c;
    setStep("asking");
    try {
      grant.current = await askDrive(c.signal);
      const found = await uploadedFor(grant.current.token, matchId);
      if (!found) { setNote("你的 Google Drive 裡沒有這場的影片，請選影片上傳。"); setStep("pick"); return; }
      remember(found);
      stored.current = found;
      if (!found.consented) { setStep("ready"); return; }       // 舊的影片沒勾過同意：先勾再按開始
      await begin(found, grant.current);
    } catch (e) {
      setNote(e instanceof DriveError ? e.message : "沒有成功，請再試一次。");
      setStep("pick");
    }
  };

  const run = async () => {
    if (!file || !agree) return;
    began.current = true;
    const consented = new Date().toISOString();
    const c = new AbortController();
    control.current = c;
    setNote("");
    let lock: WakeLockSentinel | null = null;
    try {
      let done: DriveFile | null = null;
      if (!session.current) {
        setStep("asking");
        const alive = cloud ? pingCloud(matchId) : null;   // 跟 Google 視窗同時問：雲端不能用的話，不要讓人白白上傳好幾 GB
        grant.current = await askDrive(c.signal);        // 一定要在按下按鈕後馬上開視窗
        const { token } = grant.current, answer = await alive;
        if (answer && answer.status !== "ok") { setNote(`${message(answer)}影片還沒上傳。`); setStep("pick"); return; }
        done = await uploadedBefore(token, matchId, file);
        if (done && !done.consented) done = { ...done, consented: await markConsent(token, done.id) };
        if (!done) session.current = await startUpload(token, matchId, file, consented);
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
        done = { ...done, consented };
      }
      if (done) {
        stored.current = done;
        if (cloud) remember(done);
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
      {kept && !file && step === "pick" && (
        <div className="stack" style={{ gap: 6 }}>
          <p style={{ margin: 0, overflowWrap: "anywhere" }}>✓ <b>{kept.name}</b>（{sizeText(Number(kept.size))}）已經在你的 Google Drive，不用再上傳。</p>
          {!kept.consented && <ConsentTick checked={agree} onChange={setAgree} />}
          <div><button type="button" className="btn btn-main" disabled={short !== null || (!kept.consented && !agree)} onClick={() => void start()}>{video?.status === "done" ? "重新分析這一支" : "開始分析這一支"}</button></div>
        </div>
      )}
      {(step === "pick" || step === "stopped") && (
        <div className="chips" style={{ alignItems: "center" }}>
          <label className={`btn file-btn ${file || kept || video?.status === "done" ? "btn-line btn-sm" : "btn-main"}`}>
            {file || kept || video?.status === "done" ? "換一支影片" : "選這場的影片"}
            <input type="file" accept="video/*,.mkv" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
          </label>
          {cloud && !file && !kept && video?.status !== "done" && <button type="button" className="btn btn-text btn-sm" onClick={() => void look()}>在別台電腦上傳過了？從我的 Google Drive 找</button>}
          {file && <span style={{ overflowWrap: "anywhere" }}>{file.name}</span>}
        </div>
      )}
      {cloud && !file && !kept && step === "pick" && video?.status !== "done" && (
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>選好之後會先上傳到你自己的 Google Drive，上傳完就自己開始分析。</p>
      )}
      {file && step === "pick" && (
        <div className="stack" style={{ gap: 6 }}>
          <ConsentTick checked={agree} onChange={setAgree} />
          <button type="button" className="btn btn-main" disabled={short !== null || !agree} onClick={() => void run()}>{cloud ? "上傳並開始分析" : "上傳到我的 Google Drive"}（{sizeText(file.size)}）</button>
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
      {cloud && quota && (step === "pick" || step === "ready") && (short
        ? <p role="alert" style={{ margin: 0, color: "var(--orange)" }}>{short}急的話可以用下面的 Google Colab 自己分析。</p>
        : <p className="faint num" style={{ margin: 0, fontSize: 13 }}>{quotaText(quota)}</p>)}
      {account && (step === "pick" || step === "ready") && (
        <p className="faint" style={{ margin: 0, fontSize: 13, overflowWrap: "anywhere" }}>Google 帳號：{account}{" "}
          <button type="button" className="btn btn-text btn-sm" onClick={() => { switchDrive(); grant.current = null; setAccount(""); say("下次會讓你重新選 Google 帳號"); }}>換一個</button>
        </p>
      )}
      {step === "starting" && <p style={{ margin: 0 }}>影片在你的 Drive 了，正在請雲端開始…</p>}
      {step === "ready" && (
        <div className="stack" style={{ gap: 6 }}>
          <p style={{ margin: 0 }}>✓ 影片在你的 Google Drive 了，再按一下就開始分析。</p>
          {!(stored.current ?? kept)?.consented && <ConsentTick checked={agree} onChange={setAgree} />}
          <button type="button" className="btn btn-main" disabled={short !== null || (!(stored.current ?? kept)?.consented && !agree)} onClick={() => void start()}>開始分析</button>
        </div>
      )}
      {step === "done" && file && (
        <p style={{ margin: 0 }}>✓ 影片已經在你的 Google Drive 的「{DRIVE_FOLDER}」資料夾：{file.name}</p>
      )}
      {note && <p role="alert" style={{ margin: 0, color: "var(--orange)" }}>{note}</p>}
    </div>
  );
}
