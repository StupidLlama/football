-- v3.1.2 追蹤編號的小圖（使用者 2026-12-24 決定：顯示在網站上）
--   1. video_track_thumbs：每個列出來的編號最多 3 張小圖（64×106 的 JPEG，base64 文字，一張約 2–4 KB）。
--      不用 Supabase Storage：權限跟 video_tracks 一樣由 RLS 管，刪掉影片分析就跟著刪（cascade）。
--      **只有球隊管理員看得到**（分類用；一般球員不需要），而且**最多保存 30 天**（看不到 + 自動刪）。
--      不放進「下載我的資料」：一張小圖裡可能有別人（對手、裁判），而且是給管理員分類用的。
--   2. report_video_job 多 p_thumbs（只有完成時、一定要跟 p_tracks 一起送）；每次回報順便清掉超過 30 天的小圖。
--   3. purge_video_thumbs：清掉超過 30 天的小圖；只給 report_video_job 和 pg_cron（有開的話每天一次）用。
-- 寫入只能經過 report_video_job（權杖只能寫自己那一筆分析）；網站只能讀。

-- ---------- 1. 小圖 ----------
create table public.video_track_thumbs (
    id         uuid primary key default gen_random_uuid(),
    video_id   uuid not null references public.match_videos(id) on delete cascade,
    team_id    uuid not null references public.teams(id) on delete cascade,
    track_no   int  not null check (track_no between 0 and 1000000),
    idx        smallint not null check (idx between 0 and 2),
    t          numeric(8, 1) not null check (t between 0 and 86400),
    jpeg       text not null check (length(jpeg) between 100 and 8000 and jpeg ~ '^/9j/[A-Za-z0-9+/]+=*$'),
    created_at timestamptz not null default now(),
    unique (video_id, track_no, idx)
);
create index video_track_thumbs_created on public.video_track_thumbs (created_at);

alter table public.video_track_thumbs enable row level security;
revoke all on public.video_track_thumbs from anon, authenticated;
grant select on public.video_track_thumbs to authenticated;      -- 寫入只能透過函式

-- 只有球隊管理員（和網站管理員）看得到，而且只看得到 30 天內的
create policy video_track_thumbs_select on public.video_track_thumbs
    for select to authenticated using (public.can_manage(team_id) and created_at > now() - interval '30 days');

create trigger video_track_thumbs_season_guard before insert or update or delete on public.video_track_thumbs
    for each row execute function public.season_guard();

-- ---------- 2. 清掉超過 30 天的小圖 ----------
create or replace function public.purge_video_thumbs()
returns int
language plpgsql security definer
set search_path = public
as $$
declare n int;
begin
    perform set_config('app.allow_archived', 'on', true);   -- 舊賽季的小圖也要刪
    delete from public.video_track_thumbs where created_at < now() - interval '30 days';
    get diagnostics n = row_count;
    perform set_config('app.allow_archived', '', true);
    return n;
end $$;

-- 有開 pg_cron（Supabase → Database → Extensions）的話每天清一次；沒開也沒關係，每次回報都會清
do $$
begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
        perform cron.schedule('purge_video_thumbs', '17 3 * * *', 'select public.purge_video_thumbs()');
    end if;
end $$;

-- ---------- 3. 完成時一起回報小圖 ----------
drop function if exists public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb, jsonb);

create or replace function public.report_video_job(p_token text, p_status text, p_progress int default null,
                                                   p_grade text default null, p_reasons text[] default null,
                                                   p_width int default null, p_height int default null,
                                                   p_fps numeric default null, p_seconds numeric default null,
                                                   p_error text default null, p_file_name text default null,
                                                   p_tracks jsonb default null,
                                                   p_hints jsonb default null,
                                                   p_thumbs jsonb default null)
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
    perform public.purge_video_thumbs();      -- 順便清掉超過 30 天的小圖（每一隊的）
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
            -- v3.1.1 提示：最多 200 題，兩個編號都要在這次的 p_tracks 裡
            if p_hints is not null then
                if jsonb_typeof(p_hints) <> 'array' or jsonb_array_length(p_hints) > 200 then
                    return jsonb_build_object('status', 'invalid', 'detail', '提示最多 200 題');
                end if;
                select count(*) filter (where not (
                           h.kind in ('same', 'crossing') and h.a_no is not null and h.b_no is not null and h.a_no <> h.b_no
                           and h.t between 0 and 86400 and h.score between 0 and 1
                           and exists (select 1 from jsonb_to_recordset(p_tracks) as r(track_no int) where r.track_no = h.a_no)
                           and exists (select 1 from jsonb_to_recordset(p_tracks) as r(track_no int) where r.track_no = h.b_no)))
                       + count(*) - count(distinct (h.a_no, h.b_no))
                  into bad
                  from jsonb_to_recordset(p_hints) as h(a_no int, b_no int, kind text, t numeric, score numeric);
                if bad > 0 then
                    return jsonb_build_object('status', 'invalid', 'detail', '提示的資料超出範圍');
                end if;
            end if;
            -- v3.1.2 小圖：最多 300 張（每個編號 3 張），編號要在這次的 p_tracks 裡，只收小小的 JPEG（base64）
            if p_thumbs is not null then
                if jsonb_typeof(p_thumbs) <> 'array' or jsonb_array_length(p_thumbs) > 300 then
                    return jsonb_build_object('status', 'invalid', 'detail', '小圖最多 300 張');
                end if;
                select count(*) filter (where not (
                           p.idx between 0 and 2 and p.t between 0 and 86400
                           and p.jpeg is not null and length(p.jpeg) between 100 and 8000 and p.jpeg ~ '^/9j/[A-Za-z0-9+/]+=*$'
                           and exists (select 1 from jsonb_to_recordset(p_tracks) as r(track_no int) where r.track_no = p.track_no)))
                       + count(*) - count(distinct (p.track_no, p.idx))
                  into bad
                  from jsonb_to_recordset(p_thumbs) as p(track_no int, idx int, t numeric, jpeg text);
                if bad > 0 then
                    return jsonb_build_object('status', 'invalid', 'detail', '小圖的資料不對');
                end if;
            end if;
            delete from public.video_track_thumbs where video_id = v.id;
            delete from public.video_track_hints where video_id = v.id;
            delete from public.video_tracks where video_id = v.id;
            insert into public.video_tracks (video_id, team_id, track_no, team_side, color, first_s, last_s, seen_s, x, y)
            select v.id, v.team_id, r.track_no, r.team, r.color, r.first_s, r.last_s, r.seen_s, r.x, r.y
              from jsonb_to_recordset(p_tracks) as r(track_no int, team text, color text, first_s numeric,
                                                     last_s numeric, seen_s numeric, x numeric, y numeric);
            if p_hints is not null then
                insert into public.video_track_hints (video_id, team_id, a_no, b_no, kind, t, score)
                select v.id, v.team_id, h.a_no, h.b_no, h.kind, h.t, h.score
                  from jsonb_to_recordset(p_hints) as h(a_no int, b_no int, kind text, t numeric, score numeric);
            end if;
            if p_thumbs is not null then
                insert into public.video_track_thumbs (video_id, team_id, track_no, idx, t, jpeg)
                select v.id, v.team_id, p.track_no, p.idx, p.t, p.jpeg
                  from jsonb_to_recordset(p_thumbs) as p(track_no int, idx int, t numeric, jpeg text);
            end if;
        elsif p_hints is not null or p_thumbs is not null then
            return jsonb_build_object('status', 'invalid', 'detail', '提示和小圖要跟追蹤編號一起送');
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

revoke all on function public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb, jsonb, jsonb),
                       public.purge_video_thumbs() from public, anon;
revoke all on function public.purge_video_thumbs() from authenticated;
-- Colab 不用登入：一樣只開這一個（理由見 0015 和 docs/SECURITY_REVIEW.md）
grant execute on function public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb, jsonb, jsonb)
to anon, authenticated;
