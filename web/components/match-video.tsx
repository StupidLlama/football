"use client";
// v3.0 比賽頁的「影片分析」：狀態和進度（自動更新）、結果和白話原因；球隊管理員建立／取消分析。
// 影片本身不經過網站：管理員在 Colab 筆記本貼上這裡給的連線碼，筆記本從自己的 Google Drive 讀影片。
// v3.0.1：不用填檔名（Colab 回報真檔名）；連線碼只剩 pv_ 權杖；重新整理後可以「產生新連線碼」；三步驟說明。
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cancelVideoJob, cloudReady, createVideoJob, renewVideoToken, subscribeVideos } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTeamView } from "@/lib/team";
import { NOTEBOOK_URL, isActive, isStalled, latestVideo, reasonText, videoInfo, videoLabel, type OurSide, type VideoTrack } from "@/lib/video";
import { waitText } from "@/lib/cloud";
import { driveReady } from "@/lib/drive-client";
import { CloudCheckBox } from "./cloud-check";
import { ConfirmButton } from "./confirm-button";
import { DriveUpload } from "./drive-upload";
import { MatchMap } from "./match-map";
import { VideoTracks } from "./video-tracks";
import { useToast } from "./ui";

export function MatchVideo({ matchId, ended }: { matchId: string; ended: boolean }) {
  const v = useTeamView();
  const say = useToast();
  const { profile } = useAuth();
  const video = latestVideo(v.data.videos, matchId);
  const active = isActive(video);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ tracks: VideoTrack[]; our: OurSide | null } | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [moved, setMoved] = useState(0);   // 球場圖改了編號 → 下面的清單重讀
  const [cloud, setCloud] = useState(false);   // v3.3 雲端分析設定好了嗎
  useEffect(() => { if (driveReady()) void cloudReady().then(setCloud); }, []);
  const onState = useCallback((tracks: VideoTrack[], our: OurSide | null) => setFound({ tracks, our }), []);
  const { reload } = v;
  const teamId = v.data.team.id;

  // 有分析在跑才訂閱；Realtime 斷線時每 20 秒再讀一次當備援
  useEffect(() => {
    if (!active) return;
    const off = subscribeVideos(teamId, () => { void reload(); });
    const timer = setInterval(() => { void reload(); }, 20000);
    return () => { off(); clearInterval(timer); };
  }, [active, teamId, reload]);

  const manage = v.isCoach && !v.archived;
  if (!ended || (!video && !manage)) return null;

  const create = async () => {
    setBusy(true);
    try {
      const r = await createVideoJob(matchId);
      if (r.status === "ok" && r.token) { setToken(r.token); await reload(); }
      else say(r.detail ?? "建立失敗");
    } finally { setBusy(false); }
  };
  const renew = async () => {
    if (!video) return;
    setBusy(true);
    try {
      const r = await renewVideoToken(video.id);
      if (r.status === "ok" && r.token) { setToken(r.token); say("已產生新的連線碼，舊的不能用了"); }
      else say(r.detail ?? "產生失敗");
    } finally { setBusy(false); }
  };
  const copy = async () => {
    if (!token) return;
    try { await navigator.clipboard.writeText(token); say("已複製連線碼"); }
    catch { say("複製失敗，請手動選取"); }
  };
  const cancel = async () => {
    if (!video) return;
    const r = await cancelVideoJob(video.id);
    if (r.status === "ok") { setToken(null); say("已取消"); await reload(); } else say(r.detail ?? "取消失敗");
  };

  return (
    <div className="panel pad stack" style={{ gap: 10 }}>
      <p style={{ margin: 0, fontWeight: 700 }}>影片分析</p>

      {video && (
        <div className="stack" style={{ gap: 6 }}>
          <p style={{ margin: 0 }}>
            <span style={{ fontWeight: 600 }}>{videoLabel(video)}</span>
            <span className="faint" style={{ marginLeft: 8, fontSize: 13 }}>{video.file_name || "（Colab 開始後顯示檔名）"}</span>
          </p>
          {video.status === "processing" && (
            <div className="progress" role="progressbar" aria-valuenow={video.progress} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${video.progress}%` }} />
            </div>
          )}
          {isStalled(video) && (
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              {cloud
                ? "超過 10 分鐘沒有新的進度，雲端可能還在整理結果。等太久的話，按「取消分析」再開始一次，影片不用重新上傳。"
                : "超過 10 分鐘沒有收到進度，Colab 可能斷線或分頁被關掉了。在筆記本重新執行會從頭開始；也可以按「取消分析」再建立一次。"}
            </p>
          )}
          {video.status === "queued" && !cloud && !(manage && token) && <p className="faint" style={{ margin: 0, fontSize: 13 }}>等球隊管理員在 Colab 開始跑。</p>}
          {cloud && active && !token && <p style={{ margin: 0, fontSize: 14 }}>{video.status === "queued" ? "雲端分析已經排隊" : "雲端分析已經開始"}{waitText(video.seconds) && `，全部${waitText(video.seconds)}`}。可以關掉這一頁，好了再回來看。</p>}
          {videoInfo(video) && <p className="muted num" style={{ margin: 0, fontSize: 14 }}>{videoInfo(video)}</p>}
          {video.status === "done" && video.reasons.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {video.reasons.map((r) => <li key={r}>{reasonText(r)}</li>)}
            </ul>
          )}
          {video.status === "failed" && <p className="muted" style={{ margin: 0 }}>{video.error || "分析時出錯了，可以重新開始一次。"}</p>}
          {video.status === "done" && video.grade !== "reject" && found && found.tracks.length > 0 && (mapOpen
            ? <MatchMap key={video.id} videoId={video.id} fileName={video.file_name} tracks={found.tracks} our={found.our} onMoved={() => setMoved((n) => n + 1)} />
            : <p style={{ margin: "4px 0" }}><button type="button" className="btn btn-main" onClick={() => setMapOpen(true)}>看影片＋球場圖</button></p>)}
          {video.status === "done" && video.grade !== "reject" && <VideoTracks key={`t${video.id}`} videoId={video.id} ourSide={video.our_side ?? null} onState={onState} refresh={moved} />}
          {(video.grade === "low" || video.grade === "reject") && (
            <Link href="/video-guide" style={{ fontSize: 14 }}>怎麼拍才拍得好？</Link>
          )}
        </div>
      )}

      {manage && token && active && (
        <ol className="video-steps">
          <li>
            <span><b>複製連線碼</b>（只顯示這一次，7 天內有效；不要貼到聊天室）</span>
            <code style={{ wordBreak: "break-all", fontSize: 13 }}>{token}</code>
            <div className="chips"><button type="button" className="btn btn-sm" onClick={copy}>複製連線碼</button></div>
          </li>
          <li>
            <span><b>打開 Colab 筆記本</b>，按那一格左邊的 ▶（第一次要允許 Google Drive，每個勾都要勾）</span>
            <div className="chips">
              <a className="btn btn-line btn-sm" href={NOTEBOOK_URL} target="_blank" rel="noopener noreferrer">打開 Colab 筆記本</a>
            </div>
          </li>
          <li><span><b>貼上連線碼、從清單選影片</b>。這裡會自動顯示進度。</span></li>
        </ol>
      )}

      {manage && active && (
        <div className="chips">
          {!token && !cloud && <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={renew}>產生新連線碼</button>}
          <ConfirmButton label="取消分析" confirm="確定取消？" onConfirm={cancel} className="btn btn-line btn-sm" />
        </div>
      )}
      {manage && active && !token && !cloud && video?.status === "queued" && (
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>連線碼只會顯示一次。不見了就按「產生新連線碼」，舊的會失效。</p>
      )}

      {manage && driveReady() && (
        <DriveUpload key={matchId} matchId={matchId} cloud={cloud} active={active} onStarted={reload} />
      )}
      {manage && cloud && !active && profile?.is_admin && <CloudCheckBox matchId={matchId} />}

      {manage && !active && (
        <div className="stack" style={{ gap: 6 }}>
          {cloud && <p className="faint" style={{ margin: "6px 0 0", fontSize: 13 }}>也可以不用雲端，自己在 Google Colab 跑：</p>}
          <div className="chips">
            <button type="button" className={cloud ? "btn btn-line btn-sm" : "btn btn-sm"} disabled={busy} onClick={create}>
              {cloud ? "用 Colab 分析" : video ? "重新分析" : "建立影片分析"}
            </button>
            <Link className="btn btn-line btn-sm" href="/video-guide">怎麼拍比賽影片</Link>
          </div>
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>影片不用上傳到網站，放在你自己的 Google Drive 就好。</p>
        </div>
      )}
    </div>
  );
}
