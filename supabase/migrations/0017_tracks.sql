-- ============================================================
-- v3.1 球員追蹤（YOLO＋ByteTrack，在 Colab 跑）：追蹤編號摘要、球隊管理員對應「編號 = 哪位球員」
--   1. video_tracks：一次影片分析裡的一個追蹤編號（什麼時候出現、看得到多久、平常在畫面哪裡、球衣顏色、A/B 隊）
--      和球隊管理員對應的球員。每一格的位置不進資料庫（一場幾十萬筆），存在使用者 Drive 的 .tracks.csv。
--      本隊看得到；掛 season_guard；寫入只能經過函式。
--   2. report_video_job 多一個 p_tracks（完成時一起回報，最多 100 個）；先刪掉 0016 的版本再建。
--      還是只能改權杖對到的那一筆分析，理由見 docs/SECURITY_REVIEW.md。
--   3. assign_video_track：球隊管理員把追蹤編號對應到本隊球員（或清掉）。
--
-- 規則：已經執行過的檔案不要改；要改就新增 0018_xxx.sql。
-- 上線順序：先在 Supabase 執行這個檔案（再跑 rls_test.sql），再部署網站、再用新的筆記本。
-- ============================================================

-- ---------- 1. 追蹤編號 ----------
create table public.video_tracks (
    id          uuid primary key default gen_random_uuid(),
    video_id    uuid not null references public.match_videos(id) on delete cascade,
    team_id     uuid not null references public.teams(id) on delete cascade,
    track_no    int  not null check (track_no between 0 and 1000000),
    team_side   text check (team_side in ('A', 'B')),
    color       text check (color ~ '^#[0-9a-f]{6}$'),
    first_s     numeric(8, 1) not null check (first_s between 0 and 86400),
    last_s      numeric(8, 1) not null check (last_s between 0 and 86400),
    seen_s      numeric(8, 1) not null check (seen_s between 0 and 86400),
    x           numeric(4, 3) not null check (x between 0 and 1),
    y           numeric(4, 3) not null check (y between 0 and 1),
    player_id   uuid references public.players(id) on delete set null,
    assigned_by uuid references auth.users(id) on delete set null,
    assigned_at timestamptz,
    unique (video_id, track_no)
);
create index video_tracks_team_idx on public.video_tracks(team_id);

alter table public.video_tracks enable row level security;
revoke all on public.video_tracks from anon, authenticated;
grant select on public.video_tracks to authenticated;      -- 寫入只能透過函式

create policy video_tracks_select on public.video_tracks
    for select to authenticated using (public.is_member(team_id));

create trigger video_tracks_season_guard before insert or update or delete on public.video_tracks
    for each row execute function public.season_guard();

-- ---------- 2. 完成時一起回報追蹤編號 ----------
drop function if exists public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text);

create or replace function public.report_video_job(p_token text, p_status text, p_progress int default null,
                                                   p_grade text default null, p_reasons text[] default null,
                                                   p_width int default null, p_height int default null,
                                                   p_fps numeric default null, p_seconds numeric default null,
                                                   p_error text default null, p_file_name text default null,
                                                   p_tracks jsonb default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    tk public.video_tokens;
    v public.match_videos;
    fname text := left(btrim(coalesce(p_file_name, '')), 200);
    bad int;
    allowed constant text[] := array['resolution', 'fps', 'too_long', 'too_short', 'blurry', 'dark', 'bright',
                                     'shaky', 'no_lines', 'unreadable'];
begin
    select * into tk from public.video_tokens t
     where t.token_hash = public.video_token_hash(p_token) and t.expires_at > now();
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    if tk.reports >= 5000 then return jsonb_build_object('status', 'too_many'); end if;
    update public.video_tokens set reports = reports + 1 where video_id = tk.video_id;
    select * into v from public.match_videos x where x.id = tk.video_id;
    if v.status not in ('queued', 'processing') then return jsonb_build_object('status', 'closed'); end if;

    if p_status is null or p_status not in ('processing', 'done', 'failed') then
        return jsonb_build_object('status', 'invalid', 'detail', 'status 只能是 processing、done、failed');
    end if;
    if p_width is not null and p_width not between 1 and 10000 or p_height is not null and p_height not between 1 and 10000
       or p_fps is not null and p_fps not between 0 and 1000 or p_seconds is not null and p_seconds not between 0 and 86400 then
        return jsonb_build_object('status', 'invalid', 'detail', '影片資訊超出範圍');
    end if;
    if fname <> '' then
        update public.match_videos set file_name = fname where id = v.id;
    end if;

    if p_status = 'processing' then
        if p_progress is null or p_progress not between 0 and 99 then
            return jsonb_build_object('status', 'invalid', 'detail', '處理中的進度要在 0–99');
        end if;
        update public.match_videos
           set status = 'processing', progress = p_progress,
               width = coalesce(p_width, width), height = coalesce(p_height, height),
               fps = coalesce(p_fps, fps), seconds = coalesce(p_seconds, seconds), updated_at = now()
         where id = v.id;
    elsif p_status = 'done' then
        if p_grade is null or p_grade not in ('ok', 'low', 'reject') then
            return jsonb_build_object('status', 'invalid', 'detail', '品質等級只能是 ok、low、reject');
        end if;
        if cardinality(coalesce(p_reasons, '{}')) > 10 or not coalesce(p_reasons, '{}') <@ allowed then
            return jsonb_build_object('status', 'invalid', 'detail', '原因代碼不認得');
        end if;
        -- v3.1 追蹤編號摘要：最多 100 個，每個值都檢查範圍
        if p_tracks is not null then
            if jsonb_typeof(p_tracks) <> 'array' or jsonb_array_length(p_tracks) > 100 then
                return jsonb_build_object('status', 'invalid', 'detail', '追蹤編號最多 100 個');
            end if;
            select count(*) filter (where not (
                       r.track_no between 0 and 1000000 and (r.team is null or r.team in ('A', 'B'))
                       and (r.color is null or r.color ~ '^#[0-9a-f]{6}$')
                       and r.first_s between 0 and 86400 and r.last_s between r.first_s and 86400
                       and r.seen_s between 0 and 86400 and r.x between 0 and 1 and r.y between 0 and 1))
                   + count(*) - count(distinct r.track_no)
              into bad
              from jsonb_to_recordset(p_tracks) as r(track_no int, team text, color text, first_s numeric,
                                                     last_s numeric, seen_s numeric, x numeric, y numeric);
            if bad > 0 then
                return jsonb_build_object('status', 'invalid', 'detail', '追蹤編號的資料超出範圍');
            end if;
            delete from public.video_tracks where video_id = v.id;
            insert into public.video_tracks (video_id, team_id, track_no, team_side, color, first_s, last_s, seen_s, x, y)
            select v.id, v.team_id, r.track_no, r.team, r.color, r.first_s, r.last_s, r.seen_s, r.x, r.y
              from jsonb_to_recordset(p_tracks) as r(track_no int, team text, color text, first_s numeric,
                                                     last_s numeric, seen_s numeric, x numeric, y numeric);
        end if;
        update public.match_videos
           set status = 'done', progress = 100, grade = p_grade, reasons = coalesce(p_reasons, '{}'),
               width = coalesce(p_width, width), height = coalesce(p_height, height),
               fps = coalesce(p_fps, fps), seconds = coalesce(p_seconds, seconds), updated_at = now()
         where id = v.id;
        delete from public.video_tokens where video_id = v.id;
    else
        update public.match_videos
           set status = 'failed', error = left(btrim(coalesce(p_error, '')), 200), updated_at = now()
         where id = v.id;
        delete from public.video_tokens where video_id = v.id;
    end if;
    return jsonb_build_object('status', 'ok');
end $$;


-- ---------- 3. 對應「追蹤編號 = 哪位球員」（球隊管理員）----------
create or replace function public.assign_video_track(track uuid, player uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare tr public.video_tracks;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    select * into tr from public.video_tracks x where x.id = assign_video_track.track;
    if not found or not public.is_member(tr.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(tr.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    if player is not null and not exists (select 1 from public.players p where p.id = player and p.team_id = tr.team_id) then
        return jsonb_build_object('status', 'invalid', 'detail', '只能對應到本隊的球員');
    end if;
    update public.video_tracks
       set player_id = player,
           assigned_by = case when player is null then null else auth.uid() end,
           assigned_at = case when player is null then null else now() end
     where id = tr.id;
    return jsonb_build_object('status', 'ok');
end $$;

-- ---------- 權限 ----------
revoke all on function
    public.assign_video_track(uuid, uuid),
    public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb)
from public, anon;

grant execute on function public.assign_video_track(uuid, uuid) to authenticated;
-- Colab 不用登入：一樣只開這一個（理由見 0015 和 docs/SECURITY_REVIEW.md）
grant execute on function public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb)
to anon, authenticated;
