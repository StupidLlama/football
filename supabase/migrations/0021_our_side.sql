-- v3.1.2 追加：這支影片裡哪一隊是我們（Evan 2026-12-25：網站只有我們的球員，對手永遠對應不到）
-- 0020 已經在正式資料庫跑過，所以另開 0021（v3.2 的 migration 順延成 0022）。

-- 1. 影片分析多一欄：A／B = 我們是哪一隊（A、B 是 Colab 用球衣顏色分的，每次分析各自編），unsure = 分不出來，null = 還沒選
--    跟著這一次分析走；重新分析是新的一筆，要重選（A、B 可能對調）
alter table public.match_videos
    add column our_side text check (our_side in ('A', 'B', 'unsure'));

-- 2. 球隊管理員選哪一隊是我們（null = 收回，重新選）
create or replace function public.set_video_side(video uuid, side text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare v public.match_videos;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    select * into v from public.match_videos x where x.id = set_video_side.video;
    if not found or not public.is_member(v.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(v.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    if side is not null and side not in ('A', 'B', 'unsure') then
        return jsonb_build_object('status', 'invalid', 'detail', '只能選 A、B 或分不出來');
    end if;
    update public.match_videos set our_side = side where id = v.id;
    return jsonb_build_object('status', 'ok');
end $$;

-- 3. AI 分錯隊：把幾個編號移到 A 隊、B 隊，或「不是場上球員」（other）
--    移到對手或不是球員時，原本對應的球員一起清掉
create or replace function public.move_video_tracks(tracks uuid[], side text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    vid uuid;
    v public.match_videos;
    n int;
    videos int;
    keep boolean;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    if tracks is null or cardinality(tracks) = 0 or cardinality(tracks) > 100 then
        return jsonb_build_object('status', 'invalid', 'detail', '一次 1–100 個編號');
    end if;
    -- 每個編號都要找得到、而且都在同一支影片（A、B 只在同一次分析裡有意義）
    select count(*), count(distinct x.video_id), min(x.video_id::text)::uuid into n, videos, vid
      from public.video_tracks x where x.id = any(tracks);
    if videos <> 1 or n <> (select count(distinct u) from unnest(tracks) u) then
        return jsonb_build_object('status', 'not_found');
    end if;
    select * into v from public.match_videos x where x.id = vid;
    if not public.is_member(v.team_id) and not public.is_admin() then return jsonb_build_object('status', 'not_found'); end if;
    if not public.can_manage(v.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    if side is null or side not in ('A', 'B', 'other') then
        return jsonb_build_object('status', 'invalid', 'detail', '只能移到 A 隊、B 隊或不是場上球員');
    end if;
    keep := side <> 'other' and (v.our_side is null or v.our_side = 'unsure' or v.our_side = side);
    update public.video_tracks
       set team_side = case when side = 'other' then null else side end,
           role = case side when 'A' then 'player' when 'B' then 'player' else side end,
           player_id = case when keep then player_id end,
           assigned_by = case when keep then assigned_by end,
           assigned_at = case when keep then assigned_at end
     where id = any(tracks);
    return jsonb_build_object('status', 'ok');
end $$;

revoke all on function public.set_video_side(uuid, text), public.move_video_tracks(uuid[], text) from public, anon;
grant execute on function public.set_video_side(uuid, text), public.move_video_tracks(uuid[], text) to authenticated;
