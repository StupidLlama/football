"use client";
// v3.2 影片＋即時球場圖：選自己電腦上的影片和 Colab 存的 .stitched.csv，影片播到哪，球場圖就顯示那一刻每個人在哪。
// 兩個檔案都只在這個瀏覽器裡打開（blob: 網址、File 物件），不上傳、不進資料庫；場地校正的點存在 localStorage。
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { dotsAt, matchRate, PathReader, pathTeams, type Dot, type Path } from "@/lib/livemap";
import { calibrate, FULL_SIZE, type Click, type Size } from "@/lib/pitch";
import { useTeamView } from "@/lib/team";
import { clock, type OurSide, type VideoTrack } from "@/lib/video";
import { LivePitch, TEAM_COLOR } from "./live-pitch";
import { PitchPoints } from "./pitch-points";

type Clip = { url: string; name: string; key: string };
const SPEEDS = [0.5, 1, 2, 4];

/** 記住這支影片點過的點（同一個檔名＋大小就是同一支）。 */
function loadPoints(key: string): { clicks: Click[]; size: Size } | null {
  try {
    const d = JSON.parse(localStorage.getItem(`fap.pitch.${key}`) ?? "null");
    const ok = Array.isArray(d?.clicks) && d.clicks.every((c: Click) => typeof c.id === "string" && Number.isFinite(c.u) && Number.isFinite(c.v));
    return ok && Number.isFinite(d.size?.length) && Number.isFinite(d.size?.width) ? d : null;
  } catch { return null; }
}

export function MatchMap({ fileName, tracks, our }: { fileName: string; tracks: VideoTrack[]; our: OurSide | null }) {
  const { data } = useTeamView();
  const [clip, setClip] = useState<Clip | null>(null);
  const [paths, setPaths] = useState<Path[] | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [aspect, setAspect] = useState(0);
  const [clicks, setClicksRaw] = useState<Click[]>([]);
  const [size, setSizeRaw] = useState<Size>(FULL_SIZE);
  const [marking, setMarking] = useState(true);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [tags, setTags] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  const save = (c: Click[], s: Size) => {
    if (clip) try { localStorage.setItem(`fap.pitch.${clip.key}`, JSON.stringify({ clicks: c, size: s })); } catch { /* 無痕模式：這次用得到，下次要重點 */ }
  };
  const setClicks = (c: Click[]) => { setClicksRaw(c); save(c, size); };
  const setSize = (s: Size) => { setSizeRaw(s); save(clicks, s); };

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    setProblem("");
    const csv = files.find((f) => /\.csv$/i.test(f.name)), film = files.find((f) => !/\.csv$/i.test(f.name));
    if (film) {
      const key = `${film.name}.${film.size}`, old = loadPoints(key);
      setClip({ url: URL.createObjectURL(film), name: film.name, key });
      setAspect(0); setTime(0); setPlaying(false); setSelected(null);
      setClicksRaw(old?.clicks ?? []); setSizeRaw(old?.size ?? FULL_SIZE); setMarking(!old || old.clicks.length < 6);
    }
    if (csv) {
      setPaths(null); setReading(csv.name);
      try {
        const reader = new PathReader(), stream = csv.stream().pipeThrough(new TextDecoderStream()).getReader();
        for (;;) { const { done, value } = await stream.read(); if (done) break; reader.push(value); }
        const got = reader.done();
        if (got.length === 0) throw new Error("not-tracks");
        setPaths(got);
      } catch { setProblem(`「${csv.name}」不是追蹤結果。要選 Colab 存在影片旁邊、檔名結尾是 .stitched.csv 的檔`); }
      setReading(null);
    }
  };

  // 影片每換一格就更新時間（requestVideoFrameCallback = 畫面真的換了才叫；沒有的瀏覽器用 rAF）
  useEffect(() => {
    const el = video.current;
    if (!el || !playing) return;
    let id = 0, on = true;
    const rvfc = "requestVideoFrameCallback" in el;
    const tick = (_: number, meta?: { mediaTime: number }) => {
      if (!on) return;
      setTime(meta?.mediaTime ?? el.currentTime);
      id = rvfc ? el.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    };
    id = rvfc ? el.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
    return () => { on = false; if (rvfc) el.cancelVideoFrameCallback(id); else cancelAnimationFrame(id); };
  }, [playing, clip]);

  const fit = useMemo(() => (aspect ? calibrate(clicks, aspect, size) : null), [clicks, aspect, size]);
  const teamOf = useMemo(() => (paths ? pathTeams(paths, tracks, our) : null), [paths, tracks, our]);
  const rate = useMemo(() => (paths ? matchRate(paths, tracks) : 1), [paths, tracks]);
  const live = Boolean(clip && paths && aspect && fit && !marking);
  const dots = useMemo(() => (live && paths && fit && teamOf ? dotsAt(paths, time, fit.camera, tracks, teamOf) : []), [live, paths, fit, teamOf, tracks, time]);

  const playerOf = useCallback((no: number) => {
    const id = tracks.find((t) => t.track_no === no)?.player_id;
    return id ? data.players.find((p) => p.id === id) ?? null : null;
  }, [tracks, data.players]);
  const labelOf = useCallback((d: Dot) => { const p = playerOf(d.no); return p ? String(p.jersey_number ?? p.name.slice(0, 1)) : String(d.no); }, [playerOf]);

  const seek = (t: number) => { const el = video.current; if (!el) return; el.currentTime = t; setTime(t); };
  const toggle = () => { const el = video.current; if (!el) return; if (el.paused) void el.play().catch(() => setProblem("這個瀏覽器播不了這支影片")); else el.pause(); };
  const known = our === "A" || our === "B";
  const csvName = fileName ? `${fileName.replace(/\.[^.]+$/, "")}.stitched.csv` : "影片檔名.stitched.csv";

  const frame = (overlay: ReactNode, cover: ReactNode) => (
    <div className="frame">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video ref={video} src={clip?.url} playsInline muted preload="auto"
             onLoadedMetadata={(e) => {
               const el = e.currentTarget;
               setLength(el.duration || 0);
               if (el.videoWidth && el.videoHeight) setAspect(el.videoWidth / el.videoHeight); else setProblem("讀不到影片畫面，可能是這個瀏覽器不支援的格式（請用 H.264 的 mp4）");
               if (el.currentTime !== time) el.currentTime = time;   // 校正和看圖切換時 <video> 會重建，回到剛剛的時間和速度
               el.playbackRate = speed;
             }}
             onError={() => setProblem("這個瀏覽器播不了這支影片，請用 H.264 的 mp4")}
             onPlay={() => setPlaying(true)} onPause={(e) => { setPlaying(false); setTime(e.currentTarget.currentTime); }}
             onSeeked={(e) => setTime(e.currentTarget.currentTime)} onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)} />
      {overlay}{cover}
    </div>
  );
  const controls = (
    <div className="play-row">
      <button type="button" className="btn btn-main btn-sm" onClick={toggle}>{playing ? "暫停" : "播放"}</button>
      <input type="range" min={0} max={length || 1} step={0.1} value={Math.min(time, length || 1)} aria-label="影片時間" aria-valuetext={clock(time)}
             onChange={(e) => seek(Number(e.target.value))} />
      <span className="num" style={{ fontSize: 14 }}>{clock(time)} / {clock(length)}</span>
      <select className="field" style={{ width: 84 }} aria-label="播放速度" value={speed}
              onChange={(e) => { if (video.current) video.current.playbackRate = Number(e.target.value); }}>
        {SPEEDS.map((s) => <option key={s} value={s}>{s} 倍</option>)}
      </select>
    </div>
  );

  const sel = selected === null ? null : dots.find((d) => d.no === selected) ?? null;
  const selPlayer = selected === null ? null : playerOf(selected);
  const teamName = (d: Dot) => (d.team === "other" ? "不確定或不是球員" : d.team === "ours" ? "我們" : d.team === "theirs" ? "對手" : `${d.team} 隊`);
  const H = aspect ? 1000 / aspect : 1;

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="stack" style={{ gap: 6 }}>
        <p style={{ margin: 0, fontWeight: 700 }}>影片＋球場圖</p>
        {!(clip && paths) && (
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            先從你的 Google Drive 下載兩個檔案（在同一個資料夾）：影片 <b>{fileName || "比賽影片"}</b> 和追蹤結果 <b style={{ overflowWrap: "anywhere" }}>{csvName}</b>，再一起選。
          </p>
        )}
        <div className="chips" style={{ alignItems: "center" }}>
          <label className={`btn btn-sm ${clip && paths ? "btn-line" : "btn-main"} file-btn`}>
            {clip && paths ? "換檔案" : clip ? "選追蹤結果（.stitched.csv）" : paths ? "選影片" : "選影片和追蹤結果"}
            <input type="file" multiple accept="video/*,.csv,text/csv" className="sr-only" onChange={(e) => { void choose(e); }} />
          </label>
          <span className="faint" style={{ fontSize: 13 }}>檔案只在你的瀏覽器裡打開，不會上傳。</span>
        </div>
        {(clip || paths || reading) && !(clip && paths) && (
          <p className="faint" style={{ margin: 0, fontSize: 13 }}>影片：{clip ? `✓ ${clip.name}` : "還沒選"}　追蹤結果：{paths ? "✓" : reading ? `讀取 ${reading}…` : "還沒選"}</p>
        )}
        {problem && <p role="alert" style={{ margin: 0, color: "var(--red)" }}>{problem}</p>}
        {paths && tracks.length > 0 && rate < 0.5 && (
          <p style={{ margin: 0, color: "var(--orange)" }}>這個追蹤結果好像不是這次分析的（編號對不起來），隊伍和名字可能是錯的。請選最新的 .stitched.csv。</p>
        )}
      </div>

      {clip && marking && (
        <>
          <PitchPoints video={video} aspect={aspect || 16 / 9} clicks={clicks} setClicks={setClicks} size={size} setSize={setSize} fit={fit}
                       onDone={() => setMarking(false)} frame={(overlay, cover) => <>{frame(overlay, cover)}{controls}</>} />
          {fit && !paths && <p className="muted" style={{ margin: 0 }}>還差追蹤結果（.stitched.csv）才看得到球員。</p>}
        </>
      )}

      {clip && !marking && (
        <div className={`live-view${aspect && aspect < 2.2 ? " side" : ""}`}>
          <div className="stack" style={{ gap: 8 }}>
            {frame(
              <svg viewBox={`0 0 1000 ${H}`} className="frame-svg" aria-hidden>
                {tags && dots.filter((d) => !d.ball).map((d) => (
                  <g key={d.no} transform={`translate(${d.u * 1000} ${d.v * H})`}>
                    <ellipse rx={d.h * H * 0.32} ry={d.h * H * 0.12} fill="none" stroke={d.no === selected ? "#FFFFFF" : TEAM_COLOR[d.team]}
                             strokeWidth={d.no === selected ? 2.5 : 1.5} vectorEffect="non-scaling-stroke" />
                    {d.no === selected && <text className="num" y={-d.h * H - 4} textAnchor="middle" fontSize="16" fill="#FFFFFF" stroke="#0B1220" strokeWidth="3" paintOrder="stroke">{labelOf(d)}</text>}
                  </g>
                ))}
              </svg>,
              <button type="button" className="frame-pad" style={{ cursor: "pointer" }} onClick={toggle} aria-label={playing ? "暫停" : "播放"} />,
            )}
            {controls}
          </div>
          <div className="live-map">
            {fit && <LivePitch size={size} dots={dots} labelOf={labelOf} isNamed={(no) => playerOf(no) !== null} selected={selected} onSelect={setSelected} />}
            <div className="stack" style={{ gap: 8 }}>
            <div className="legend-row">
              <span><i style={{ background: TEAM_COLOR.ours }} />{known ? "我們" : "A 隊"}</span>
              <span><i style={{ background: TEAM_COLOR.theirs }} />{known ? "對手" : "B 隊"}</span>
              <span><i style={{ background: TEAM_COLOR.other }} />不確定、裁判、門將</span>
              <span><i style={{ background: "#FFFFFF" }} />球</span>
            </div>
            <p style={{ margin: 0, minHeight: 26 }} role="status">
              {selected === null ? <span className="faint" style={{ fontSize: 13 }}>點一個人看是誰。白框＝對應好的球員，寫背號；沒有白框的寫追蹤編號。</span>
                : <>編號 <span className="num">{selected}</span> · {selPlayer ? `${selPlayer.jersey_number ? `#${selPlayer.jersey_number} ` : ""}${selPlayer.name}` : "還沒對應"} · {sel ? teamName(sel) : "這一刻看不到"}</>}
            </p>
            <div className="chips" style={{ alignItems: "center" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14 }}>
                <input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} style={{ width: 18, height: 18 }} />影片上也圈出來
              </label>
              <button type="button" className="btn btn-line btn-sm" onClick={() => { video.current?.pause(); setMarking(true); }}>調整場地的點</button>
            </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
