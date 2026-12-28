-- ============================================================
-- v3.3 雲端分析的額度（Evan 2026-12-25 同意的規則）
--   每隊：只有球隊管理員能用、一次一支、一天 2 支、一個月 6 小時的影片；
--   整個網站：每個月到上限就停，免費的雲端時間不會用過頭。額度用完還是可以用自己的 Colab（不算在這裡）。
--
--   1. match_videos 多一欄 runner：colab（自己跑）／cloud（雲端跑）
--   2. cloud_settings：額度的數字和總開關（只有一列）。要改數字、要緊急關掉，在 SQL Editor 改這一列，不用新的 migration
--   3. cloud_runs：雲端跑過什麼（哪個系列、幾秒、結果）。比賽刪掉時 match_videos 會跟著不見，額度不能跟著變回來，所以另外記
--      沒有人名、帳號、檔名；兩張表都只給函式讀寫
--   4. start_cloud_job（檢查額度＋建立分析）、get_cloud_quota（網站顯示剩多少）
--   5. renew_video_token：雲端的分析不能拿連線碼（那是給 Colab 用的）
--
-- 「天」和「月」都用台灣時間。算在球隊系列（lineage_id）上，開新賽季不會多出額度。
--
-- 規則：已經執行過的檔案不要改；要改就新增 0023_xxx.sql。
-- 上線順序：先在 Supabase 執行這個檔案（再跑 rls_test.sql），再部署網站（新網站會讀 runner）。舊網站不受影響。
-- ============================================================

-- ---------- 1. 誰跑的 ----------
alter table public.match_videos
    add column runner text not null default 'colab' check (runner in ('colab', 'cloud'));

-- ---------- 2. 額度的數字（只有一列）----------
create table public.cloud_settings (
    id              boolean primary key default true check (id),      -- 只能有一列
    enabled         boolean not null default true,                    -- 總開關
    team_per_day    int not null default 2         check (team_per_day between 0 and 100),
    team_tries      int not null default 6         check (team_tries between 0 and 100),        -- 失敗、取消也算的一天次數
    team_month_s    int not null default 6 * 3600  check (team_month_s between 0 and 1000 * 3600),
    -- 90 分鐘的比賽大約 0.88 美元（估的）→ 34 小時約 20 美元，每月免費 30 美元還留三分之一
    site_month_s    int not null default 34 * 3600 check (site_month_s between 0 and 10000 * 3600)
);
insert into public.cloud_settings default values;
alter table public.cloud_settings enable row level security;
revoke all on public.cloud_settings from anon, authenticated;

-- ---------- 3. 雲端用量 ----------
create table public.cloud_runs (
    video_id   uuid primary key,             -- 不設外鍵：比賽刪掉，用量要留著
    lineage_id uuid not null,
    created_at timestamptz not null default now(),
    -- waiting 還沒開始 → running 跑了 → done／reject 影片不合格／failed 失敗／stopped 跑到一半取消；never 還沒開始就取消（沒花錢）
    state      text not null default 'waiting'
               check (state in ('waiting', 'running', 'done', 'reject', 'failed', 'stopped', 'never')),
    seconds    numeric(8, 1)                 -- 影片長度；開始跑才知道
);
create index cloud_runs_time_idx on public.cloud_runs(created_at);
alter table public.cloud_runs enable row level security;
revoke all on public.cloud_runs from anon, authenticated;

-- 這一隊、整個網站現在用了多少（只給下面的函式用）
create or replace function public.cloud_usage(lineage uuid)
returns table (day_runs int, day_tries int, team_s numeric, site_s numeric)
language sql stable
set search_path = public
as $$
    select
        -- 沒成功的不算在 2 支裡：不是使用者的錯，再試一次不用等明天
        (count(*) filter (where r.lineage_id = cloud_usage.lineage and r.created_at >= p.today
                            and r.state in ('waiting', 'running', 'done', 'stopped')))::int,
        (count(*) filter (where r.lineage_id = cloud_usage.lineage and r.created_at >= p.today))::int,
        coalesce(sum(r.seconds) filter (where r.lineage_id = cloud_usage.lineage and r.state in ('running', 'done', 'stopped')), 0),
        -- 整個網站算的是花掉的錢：失敗的也花了；還不知道長度的先當 2 小時（影片最長就是 2 小時）；不合格的很快就停
        coalesce(sum(case r.state when 'never' then 0
                                  when 'reject' then least(coalesce(r.seconds, 600), 600)
                                  else least(coalesce(r.seconds, 7200), 7200) end), 0)
      from (select date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei' as today,
                   date_trunc('month', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei' as month) p
      left join public.cloud_runs r on r.created_at >= p.month
$$;

-- match_videos 一有變化就更新用量；開始跑、知道影片多長時，超過這個月額度就停下來
create or replace function public.cloud_run_track()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
    was public.cloud_runs;
    used numeric;
    cap int;
begin
    if new.runner <> 'cloud' then return new; end if;
    select * into was from public.cloud_runs r where r.video_id = new.id;
    if not found then return new; end if;
    if new.status = 'processing' and new.seconds is not null and was.seconds is null then
        select u.team_s into used from public.cloud_usage(was.lineage_id) u;
        select s.team_month_s into cap from public.cloud_settings s;
        if used + new.seconds > cap then
            new.status := 'failed';
            new.error := format('這支影片 %s 分鐘，超過這個月剩下的雲端額度（%s 分鐘）。可以改用自己的 Colab 分析。',
                                ceil(new.seconds / 60), greatest(0, floor((cap - used) / 60)));
            delete from public.video_tokens where video_id = new.id;      -- 雲端下一次回報就會停
        end if;
    end if;
    update public.cloud_runs r
       set seconds = coalesce(new.seconds, r.seconds),
           state = case
                       when new.status = 'queued' then r.state
                       when new.status = 'processing' then 'running'
                       when new.status = 'done' and new.grade = 'reject' then 'reject'
                       when new.status in ('done', 'failed') then new.status
                       when r.state = 'waiting' then 'never'      -- 剩下的是取消：還沒開始
                       else 'stopped'                             -- 跑到一半
                   end
     where r.video_id = new.id;
    return new;
end $$;

create trigger match_videos_cloud_track before update on public.match_videos
    for each row execute function public.cloud_run_track();

-- ---------- 4. 開始一次雲端分析、看額度 ----------
create or replace function public.start_cloud_job(match uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    m public.matches;
    lineage uuid;
    s public.cloud_settings;
    u record;
    made jsonb;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    select * into m from public.matches x where x.id = start_cloud_job.match;
    if not found or not public.is_member(m.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(m.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    select t.lineage_id into lineage from public.teams t where t.id = m.team_id;

    perform pg_advisory_xact_lock(hashtext('cloud_runs'));       -- 一個一個來：兩個人同時按，不會都算到「還有額度」
    select * into s from public.cloud_settings;
    select * into u from public.cloud_usage(lineage);
    if not s.enabled then
        return jsonb_build_object('status', 'closed', 'detail', '雲端分析現在暫停，可以先用自己的 Colab 分析');
    end if;
    -- 一隊一次一支。雲端的機器突然關掉就不會再回報，1 小時沒消息（排隊的 1 天）就不擋別場
    if exists (select 1 from public.match_videos v join public.teams t on t.id = v.team_id
                where t.lineage_id = lineage and v.runner = 'cloud' and v.match_id <> m.id
                  and (v.status = 'processing' and v.updated_at > now() - interval '1 hour'
                       or v.status = 'queued' and v.updated_at > now() - interval '1 day')) then
        return jsonb_build_object('status', 'busy', 'detail', '球隊有另一場正在分析。一次只能跑一場，等它好了再開始。');
    end if;
    if u.day_runs >= s.team_per_day or u.day_tries >= s.team_tries then
        return jsonb_build_object('status', 'too_many', 'detail', '今天的雲端分析次數用完了，明天再來，或改用自己的 Colab');
    end if;
    if u.team_s >= s.team_month_s then
        return jsonb_build_object('status', 'too_many', 'detail', '球隊這個月的雲端額度用完了，下個月 1 號會重新算。可以改用自己的 Colab');
    end if;
    if u.site_s + 7200 > s.site_month_s then
        return jsonb_build_object('status', 'too_many', 'detail', '網站這個月的免費雲端時間用完了，下個月 1 號會重新算。可以改用自己的 Colab');
    end if;

    made := public.create_video_job(m.id, '');                   -- 比賽踢完了沒、同一場在不在跑：跟 Colab 同一套檢查
    if made ->> 'status' <> 'ok' then return made; end if;
    update public.match_videos set runner = 'cloud' where id = (made ->> 'id')::uuid;
    insert into public.cloud_runs (video_id, lineage_id) values ((made ->> 'id')::uuid, lineage);
    return made;
end $$;

create or replace function public.get_cloud_quota(team uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    s public.cloud_settings;
    u record;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    if not public.is_member(team) and not public.is_admin() then return jsonb_build_object('status', 'not_found'); end if;
    if not public.can_manage(team) then return jsonb_build_object('status', 'forbidden'); end if;
    select * into s from public.cloud_settings;
    select x.* into u from public.teams t cross join lateral public.cloud_usage(t.lineage_id) x where t.id = team;
    return jsonb_build_object(
        'status', 'ok',
        'open', s.enabled and u.site_s + 7200 <= s.site_month_s,                 -- 整個網站還能不能用（不說用了多少）
        'runs_left', greatest(0, least(s.team_per_day - u.day_runs, s.team_tries - u.day_tries)),
        'per_day', s.team_per_day,
        'seconds_left', greatest(0, s.team_month_s - u.team_s),
        'month_seconds', s.team_month_s);
end $$;

-- ---------- 5. 雲端的分析不能拿連線碼 ----------
-- 不擋的話：雲端快跑完時換一組權杖，自己回報「失敗」，結果已經在 Drive 了、額度卻沒扣
create or replace function public.renew_video_token(video uuid)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    v public.match_videos;
    raw text;
begin
    if auth.uid() is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    select * into v from public.match_videos x where x.id = renew_video_token.video;
    if not found or not public.is_member(v.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(v.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    if v.status not in ('queued', 'processing') then
        return jsonb_build_object('status', 'closed', 'detail', '這個影片分析已經結束或取消了');
    end if;
    if v.runner = 'cloud' then
        return jsonb_build_object('status', 'closed', 'detail', '這一場正在雲端分析，不用連線碼');
    end if;
    raw := 'pv_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    delete from public.video_tokens where video_id = v.id;
    insert into public.video_tokens (video_id, token_hash, expires_at)
    values (v.id, public.video_token_hash(raw), now() + interval '7 days');
    return jsonb_build_object('status', 'ok', 'token', raw);
end $$;

-- ---------- 權限 ----------
revoke all on function
    public.cloud_usage(uuid), public.cloud_run_track(), public.start_cloud_job(uuid), public.get_cloud_quota(uuid),
    public.renew_video_token(uuid)
from public, anon;
revoke all on function public.cloud_usage(uuid), public.cloud_run_track() from authenticated;
grant execute on function
    public.start_cloud_job(uuid), public.get_cloud_quota(uuid), public.renew_video_token(uuid)
to authenticated;
