-- ============================================================
-- v3.1.1 修正球員編號的工具（追蹤片段合併之後，球隊管理員點幾下修好）
--   1. video_track_hints：Colab 片段合併時「沒把握所以沒接」的地方，變成網站上的題目：
--      same = 「編號 b 是不是編號 a？」；crossing = 「a 和另一個人在第 t 秒交叉，交叉後誰是誰？」（同一個 t 兩題）。
--      只有編號、秒數、把握度，沒有畫面、沒有名字。本隊看得到；掛 season_guard；寫入只能經過函式。
--   2. report_video_job 多一個 p_hints（跟 p_tracks 一起送，最多 200 題、兩個編號都要在這次的編號裡）；
--      先刪掉 0017 的版本再建。還是只能改權杖對到的那一筆分析，理由見 docs/SECURITY_REVIEW.md。
--   3. assign_video_tracks：一次把好幾個編號對應到同一位球員（或一起清掉），球隊管理員才可以。
--   4. answer_video_hint：球隊管理員回答提示（yes／no；null = 改回還沒回答）。
--
-- 規則：已經執行過的檔案不要改；要改就新增 0019_xxx.sql。
-- 上線順序：先在 Supabase 執行這個檔案（再跑 rls_test.sql），再部署網站、再用新的筆記本。
-- ============================================================

-- ---------- 1. 提示 ----------
create table public.video_track_hints (
    id          uuid primary key default gen_random_uuid(),
    video_id    uuid not null references public.match_videos(id) on delete cascade,
    team_id     uuid not null references public.teams(id) on delete cascade,
    a_no        int  not null check (a_no between 0 and 1000000),
    b_no        int  not null check (b_no between 0 and 1000000),
    kind        text not null check (kind in ('same', 'crossing')),
    t           numeric(8, 1) not null check (t between 0 and 86400),
    score       numeric(4, 3) not null check (score between 0 and 1),
    answer      text check (answer in ('yes', 'no')),
    answered_by uuid references auth.users(id) on delete set null,
    answered_at timestamptz,
    unique (video_id, a_no, b_no)
);
create index video_track_hints_team_idx on public.video_track_hints(team_id);

alter table public.video_track_hints enable row level security;
revoke all on public.video_track_hints from anon, authenticated;
grant select on public.video_track_hints to authenticated;      -- 寫入只能透過函式

create policy video_track_hints_select on public.video_track_hints
    for select to authenticated using (public.is_member(team_id));

create trigger video_track_hints_season_guard before insert or update or delete on public.video_track_hints
    for each row execute function public.season_guard();

-- ---------- 2. 完成時一起回報提示 ----------
drop function if exists public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb);

create or replace function public.report_video_job(p_token text, p_status text, p_progress int default null,
                                                   p_grade text default null, p_reasons text[] default null,
                                                   p_width int default null, p_height int default null,
                                                   p_fps numeric default null, p_seconds numeric default null,
                                                   p_error text default null, p_file_name text default null,
                                                   p_tracks jsonb default null,
                                                   p_hints jsonb default null)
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
        elsif p_hints is not null then
            return jsonb_build_object('status', 'invalid', 'detail', '提示要跟追蹤編號一起送');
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


-- ---------- 3. 一次對應好幾個編號（球隊管理員）----------
create or replace function public.assign_video_tracks(tracks uuid[], player uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    team uuid;
    n int;
    teams int;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    if tracks is null or cardinality(tracks) = 0 or cardinality(tracks) > 100 then
        return jsonb_build_object('status', 'invalid', 'detail', '一次 1–100 個編號');
    end if;
    -- 每個編號都要找得到、而且都是同一隊的
    select count(*), count(distinct x.team_id), min(x.team_id::text)::uuid into n, teams, team
      from public.video_tracks x where x.id = any(tracks);
    if teams <> 1 or n <> (select count(distinct u) from unnest(tracks) u) then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.is_member(team) and not public.is_admin() then return jsonb_build_object('status', 'not_found'); end if;
    if not public.can_manage(team) then return jsonb_build_object('status', 'forbidden'); end if;
    if player is not null and not exists (select 1 from public.players p where p.id = player and p.team_id = team) then
        return jsonb_build_object('status', 'invalid', 'detail', '只能對應到本隊的球員');
    end if;
    update public.video_tracks
       set player_id = player,
           assigned_by = case when player is null then null else auth.uid() end,
           assigned_at = case when player is null then null else now() end
     where id = any(tracks);
    return jsonb_build_object('status', 'ok');
end $$;

-- ---------- 4. 回答提示（球隊管理員）----------
create or replace function public.answer_video_hint(hint uuid, answer text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare h public.video_track_hints;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    select * into h from public.video_track_hints x where x.id = answer_video_hint.hint;
    if not found or not public.is_member(h.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(h.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    if answer is not null and answer not in ('yes', 'no') then
        return jsonb_build_object('status', 'invalid', 'detail', '只能回答 yes 或 no');
    end if;
    update public.video_track_hints
       set answer = answer_video_hint.answer,
           answered_by = case when answer_video_hint.answer is null then null else auth.uid() end,
           answered_at = case when answer_video_hint.answer is null then null else now() end
     where id = h.id;
    return jsonb_build_object('status', 'ok');
end $$;

-- ---------- 權限 ----------
revoke all on function
    public.assign_video_tracks(uuid[], uuid),
    public.answer_video_hint(uuid, text),
    public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb, jsonb)
from public, anon;

grant execute on function public.assign_video_tracks(uuid[], uuid), public.answer_video_hint(uuid, text) to authenticated;
-- Colab 不用登入：一樣只開這一個（理由見 0015 和 docs/SECURITY_REVIEW.md）
grant execute on function public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text, jsonb, jsonb)
to anon, authenticated;
