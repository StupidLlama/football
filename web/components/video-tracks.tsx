"use client";
// v3.1 比賽頁的「追蹤編號」：YOLO＋ByteTrack 找到的每個編號（什麼時候出現、看得到多久、在畫面哪裡、球衣顏色），
// 球隊管理員對照自己的影片，把「編號 = 哪位球員」選好；隊友只看得到對應結果。
import { useEffect, useState } from "react";
import { assignVideoTrack, getVideoTracks } from "@/lib/api";
import { useTeamView } from "@/lib/team";
import { assignedCount, trackLine, type VideoTrack } from "@/lib/video";
import { useToast } from "./ui";

export function VideoTracks({ videoId }: { videoId: string }) {
  const v = useTeamView();
  const say = useToast();
  const [tracks, setTracks] = useState<VideoTrack[] | null>(null);
  const manage = v.isCoach && !v.archived;

  useEffect(() => {
    let alive = true;
    getVideoTracks(videoId).then((t) => { if (alive) setTracks(t); }).catch(() => { if (alive) setTracks([]); });
    return () => { alive = false; };
  }, [videoId]);

  if (!tracks || tracks.length === 0) return null;
  const players = v.data.players;
  const nameOf = (id: string | null) => {
    const p = players.find((x) => x.id === id);
    return p ? `${p.jersey_number ? `#${p.jersey_number} ` : ""}${p.name}` : "還沒對應";
  };
  const { done, total } = assignedCount(tracks);

  const assign = async (t: VideoTrack, player: string) => {
    const pid = player || null;
    const r = await assignVideoTrack(t.id, pid);
    if (r.status === "ok") setTracks((ts) => ts && ts.map((x) => (x.id === t.id ? { ...x, player_id: pid } : x)));
    else say(r.detail ?? "對應失敗");
  };

  return (
    <div className="stack" style={{ gap: 6 }}>
      <p style={{ margin: 0, fontWeight: 700 }}>
        追蹤編號 <span className="muted num" style={{ fontWeight: 400, fontSize: 14 }}>已對應 {done} / {total}</span>
      </p>
      {manage && (
        <p className="faint" style={{ margin: 0, fontSize: 13 }}>
          打開你的影片，跳到「出現」的時間、看畫面那個位置，選出是哪位球員。同一位球員可以對應好幾個編號（跟丟又找回來會換號）；裁判、對手不用選。
        </p>
      )}
      <ul className="track-list">
        {tracks.map((t) => (
          <li key={t.id}>
            <span className="swatch" style={{ background: t.color ?? "transparent" }} aria-hidden />
            <span className="num" style={{ fontWeight: 600, minWidth: 48 }}>編號 {t.track_no}</span>
            <span className="muted" style={{ fontSize: 13, flex: 1, minWidth: 0 }}>{trackLine(t)}</span>
            {manage ? (
              <select className="field" style={{ width: "auto", maxWidth: 180 }} value={t.player_id ?? ""}
                      aria-label={`編號 ${t.track_no} 是哪位球員`} onChange={(e) => { void assign(t, e.target.value); }}>
                <option value="">還沒對應</option>
                {players.map((p) => <option key={p.id} value={p.id}>{nameOf(p.id)}</option>)}
              </select>
            ) : (
              <span style={{ fontSize: 14 }}>{nameOf(t.player_id)}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
