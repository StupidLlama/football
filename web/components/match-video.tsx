"use client";
// v3.0 「影片分析」（v3.3 起放在自己的一頁 /analyse，比賽頁只剩 MatchVideoLink）：狀態和進度（自動更新）、結果和白話原因；球隊管理員建立／取消分析。
// 影片本身不經過網站：管理員在 Colab 筆記本貼上這裡給的連線碼，筆記本從自己的 Google Drive 讀影片。
// v3.0.1：不用填檔名（Colab 回報真檔名）；連線碼只剩 pv_ 權杖；重新整理後可以「產生新連線碼」；三步驟說明。
import { IconButton } from "./icon-button";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { cancelVideoJob, cloudReady, createVideoJob, getCloudQuota, renewVideoToken, subscribeVideos } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTeamView } from "@/lib/team";
import { NOTEBOOK_URL, isActive, isStalled, latestVideo, reasonText, videoInfo, videoLabel, type HintQuestion, type Look, type OurSide, type VideoTrack } from "@/lib/video";
import { analyseState } from "@/lib/analyse";
import { waitText, type CloudQuota } from "@/lib/cloud";
import { driveReady } from "@/lib/drive-client";
import { CloudCheckBox } from "./cloud-check";
import { ConsentTick } from "./consent-tick";
import { ConfirmButton } from "./confirm-button";
import { DriveUpload } from "./drive-upload";
import type { Shirts } from "@/lib/team-color";
import { MatchMap } from "./match-map";
import { VideoTracks } from "./video-tracks";
import { useToast } from "./ui";
import { Icon } from "./icons";

/** 比賽頁上的一行：現在到哪一步，按了去「影片分析」頁。 */
export function MatchVideoLink({ matchId, ended }: { matchId: string; ended: boolean }) {
  const v = useTeamView(), video = latestVideo(v.data.videos, matchId), manage = v.isCoach && !v.archived;
  if (!ended || (!video && !manage)) return null;
  const s = analyseState(video, false, manage);
  return (
    <Link className="rowb" href={`/t/${v.data.team.id}/analyse?match=${matchId}`}>
      <Icon name="video" /><span className="grow"><b>影片分析</b><span className="faint" style={{ fontSize: 14 }}>{video ? videoLabel(video) : "還沒有影片"}</span></span>
      <span className="muted" style={{ fontSize: 15 }}>{s.tone === "ready" ? "看結果" : s.tone === "busy" ? "看進度" : "去分析"}</span><Icon name="next" size={18} />
    </Link>
  );
}

/** auto = 使用者剛剛親手選了這場：影片已經在 Drive 的話就直接開始。 */
export function MatchVideo({ matchId, ended, auto = false }: { matchId: string; ended: boolean; auto?: boolean }) {
  const v = useTeamView();
  const say = useToast();
  const { profile } = useAuth();
  const video = latestVideo(v.data.videos, matchId);
  const active = isActive(video);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);     // Colab 也要先勾「球員都同意」
  const [found, setFound] = useState<{ tracks: VideoTrack[]; our: OurSide | null; shirts: Shirts; questions: HintQuestion[] } | null>(null);
  const [ask, setAsk] = useState<string | null>(null), [look, setLook] = useState<Look | null>(null), [slot, setSlot] = useState<HTMLElement | null>(null);      // 正在影片旁邊問哪一題、要看誰、問題放在哪裡
  const [noAsk, setNoAsk] = useState<Set<number>>(new Set());
  const [backs, setBacks] = useState<Map<number, number>>(new Map());   // 讀得到背號的編號（影片打開後才有）
  const [moved, setMoved] = useState(0);   // 球場圖改了編號 → 下面的清單重讀
  const [cloud, setCloud] = useState(false);   // v3.3 雲端分析設定好了嗎
  useEffect(() => { if (driveReady()) void cloudReady().then(setCloud); }, []);
  const onState = useCallback((tracks: VideoTrack[], our: OurSide | null, shirts: Shirts, questions: HintQuestion[]) => setFound({ tracks, our, shirts, questions }), []);
  const { reload } = v;
  const teamId = v.data.team.id;
  const manage = v.isCoach && !v.archived;
  const inCloud = video?.runner === "cloud";     // 這一次是雲端在跑，還是自己的 Colab
  const [quota, setQuota] = useState<CloudQuota | null>(null);
  useEffect(() => { if (cloud && manage && !active) void getCloudQuota(teamId).then(setQuota); }, [cloud, manage, active, teamId]);

  // 有分析在跑才訂閱；Realtime 斷線時每分鐘再讀一次當備援（一次要讀整隊的資料，不用太常）
  useEffect(() => {
    if (!active) return;
    const off = subscribeVideos(teamId, () => { void reload(); });
    const timer = setInterval(() => { void reload(); }, 60_000);
    return () => { off(); clearInterval(timer); };
  }, [active, teamId, reload]);

  if (!ended || (!video && !manage)) return null;
  // 已經有結果了：重新分析收起來，不會不小心按到、用掉一次雲端
  const again = video?.status === "done" && video.grade !== "reject";
  const upload = <DriveUpload key={matchId} matchId={matchId} cloud={cloud} active={active} onStarted={reload} video={video} auto={auto} quota={quota} />;

  const create = async () => {
    if (!agree) return;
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
    <div className="stack" style={{ gap: 12 }}>
      {video && (
        <div className="stack" style={{ gap: 6 }}>
          <p style={{ margin: 0 }}>
            <span style={{ fontWeight: 600 }}>{videoLabel(video)}</span>
            <span className="faint" style={{ marginLeft: 8, fontSize: 13 }}>{video.file_name || (inCloud ? "" : "（Colab 開始後顯示檔名）")}</span>
          </p>
          {video.status === "processing" && (
            <div className="progress" role="progressbar" aria-valuenow={video.progress} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ transform: `scaleX(${video.progress / 100})` }} />
            </div>
          )}
          {isStalled(video) && (
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              {inCloud
                ? "超過 10 分鐘沒有新的進度，雲端可能還在整理結果。等太久的話，按「取消分析」再開始一次，影片不用重新上傳。"
                : "超過 10 分鐘沒有收到進度，Colab 可能斷線或分頁被關掉了。在筆記本重新執行會從頭開始；也可以按「取消分析」再建立一次。"}
            </p>
          )}
          {video.status === "queued" && !inCloud && !(manage && token) && <p className="faint" style={{ margin: 0, fontSize: 13 }}>等球隊管理員在 Colab 開始跑。</p>}
          {inCloud && active && <p style={{ margin: 0, fontSize: 14 }}>{video.status === "queued" ? "雲端分析已經排隊" : "雲端分析已經開始"}{waitText(video.seconds) && `，全部${waitText(video.seconds)}`}。可以關掉這一頁，好了再回來看。</p>}
          {videoInfo(video) && <p className="muted num" style={{ margin: 0, fontSize: 14 }}>{videoInfo(video)}</p>}
          {video.status === "done" && video.reasons.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {video.reasons.map((r) => <li key={r}>{reasonText(r)}</li>)}
            </ul>
          )}
          {video.status === "failed" && <p className="muted" style={{ margin: 0 }}>{video.error || "分析時出錯了，可以重新開始一次。"}</p>}
          {video.status === "done" && video.grade !== "reject" && found && found.tracks.length > 0 && (
            <MatchMap key={video.id} matchId={matchId} run={video} tracks={found.tracks} our={found.our} shirts={found.shirts} questions={found.questions} ask={ask} onAsk={setAsk} look={look} setSlot={setSlot} onNumbers={setBacks} onNoAsk={setNoAsk} onMoved={() => setMoved((n) => n + 1)} />
          )}
          {video.status === "done" && video.grade !== "reject" && <VideoTracks key={`t${video.id}`} videoId={video.id} ourSide={video.our_side ?? null} onState={onState} refresh={moved} ask={ask} onAsk={setAsk} onLook={setLook} slot={slot} backs={backs} noAsk={noAsk} />}
          {(video.grade === "low" || video.grade === "reject") && (
            <Link href="/video-guide" style={{ fontSize: 14 }}>怎麼拍才拍得好？</Link>
          )}
        </div>
      )}

      {manage && token && active && (
        <ol className="video-steps">
          <li>
            <span><b>複製連線碼</b>（只顯示這一次，7 天內有效；不要貼到聊天室）</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}><code style={{ wordBreak: "break-all", fontSize: 13 }}>{token}</code>
              <IconButton icon="copy" say="複製連線碼" onClick={copy} /></div>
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
          {!token && !inCloud && <button type="button" className="btn btn-line btn-sm" disabled={busy} onClick={renew}>產生新連線碼</button>}
          <ConfirmButton label="取消分析" title="取消這次分析？" confirm="取消分析" detail="影片還在你的 Google Drive，之後可以再分析一次。" onConfirm={cancel} className="btn btn-line btn-sm" />
        </div>
      )}
      {manage && active && cloud && !inCloud && video?.status === "queued" && (
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>這一次選的是自己用 Colab 分析。想改用雲端：先按「取消分析」，再選影片。</p>
      )}
      {manage && active && !token && !inCloud && video?.status === "queued" && (
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>連線碼只會顯示一次。不見了就按「產生新連線碼」，舊的會失效。</p>
      )}

      {manage && driveReady() && (again
        ? <details><summary className="faint" style={{ cursor: "pointer", fontSize: 14 }}>重新分析，或換一支影片</summary><div style={{ marginTop: 8 }}>{upload}</div></details>
        : upload)}
      {manage && cloud && !active && profile?.is_admin && <CloudCheckBox matchId={matchId} />}

      {manage && !active && (
        <details open={!cloud}>
          <summary className="faint" style={{ cursor: "pointer", fontSize: 14 }}>{cloud ? "不用雲端，自己在 Google Colab 分析" : "用 Google Colab 分析"}</summary>
          <div style={{ marginTop: 8 }}><ConsentTick checked={agree} onChange={setAgree} /></div>
          <div className="chips" style={{ marginTop: 8 }}>
            <button type="button" className={cloud ? "btn btn-line btn-sm" : "btn btn-sm"} disabled={busy || !agree} onClick={create}>
              {cloud ? "用 Colab 分析" : video ? "重新分析" : "建立影片分析"}
            </button>
            <Link className="btn btn-line btn-sm" href="/video-guide">怎麼拍比賽影片</Link>
          </div>
          <p className="faint" style={{ margin: "6px 0 0", fontSize: 13 }}>影片不用上傳到網站，放在你自己的 Google Drive 就好。</p>
        </details>
      )}
    </div>
  );
}
