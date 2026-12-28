-- ============================================================
-- v3.3 網站管理員沒有每隊的雲端額度（Evan 2026-12-28：「delete my limits, only me as the site admin」）
--   網站管理員開始的分析：不看一天幾支、一次一支、這個月幾小時；也不扣那一隊的額度（不會害別的球隊管理員不能用）。
--   還是要看：總開關、整個網站這個月的上限（免費的雲端時間大家共用，用過頭會變成要付錢）。
--   其他人的規則完全沒變。
--
--   1. cloud_runs 多一欄 by_admin（是不是網站管理員開始的，不記是誰）
--   2. 重寫 0022 的 cloud_usage、cloud_run_track、start_cloud_job、get_cloud_quota（只多了上面的判斷）
--
-- 規則：已經執行過的檔案不要改；要改就新增 0024_xxx.sql。
-- 上線順序：0022 之後執行，新舊網站都能用，順序沒關係。
-- ============================================================

alter table public.cloud_runs add column by_admin boolean not null default false;

create or replace function public.cloud_usage(lineage uuid)
returns table (day_runs int, day_tries int, team_s numeric, site_s numeric)
language sql stable
set search_path = public
as $$
    select
        -- 沒成功的不算在 2 支裡：不是使用者的錯，再試一次不用等明天
        (count(*) filter (where r.lineage_id = cloud_usage.lineage and not r.by_admin and r.created_at >= p.today
                            and r.state in ('waiting', 'running', 'done', 'stopped')))::int,
        (count(*) filter (where r.lineage_id = cloud_usage.lineage and not r.by_admin and r.created_at >= p.today))::int,
        coalesce(sum(r.seconds) filter (where r.lineage_id = cloud_usage.lineage and not r.by_admin and r.state in ('running', 'done', 'stopped')), 0),
        -- 整個網站算的是花掉的錢：失敗的也花了；還不知道長度的先當 2 小時（影片最長就是 2 小時）；不合格的很快就停
        coalesce(sum(case r.state when 'never' then 0
                                  when 'reject' then least(coalesce(r.seconds, 600), 600)
                                  else least(coalesce(r.seconds, 7200), 7200) end), 0)
      from (select date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei' as today,
                   date_trunc('month', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei' as month) p
      left join public.cloud_runs r on r.created_at >= p.month
$$;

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
    if new.status = 'processing' and new.seconds is not null and was.seconds is null and not was.by_admin then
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
    boss boolean := public.is_admin();        -- 網站管理員：每隊的限制都不算，只看總開關和整個網站的上限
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
    if not boss and exists (select 1 from public.match_videos v join public.teams t on t.id = v.team_id
                where t.lineage_id = lineage and v.runner = 'cloud' and v.match_id <> m.id
                  and (v.status = 'processing' and v.updated_at > now() - interval '1 hour'
                       or v.status = 'queued' and v.updated_at > now() - interval '1 day')) then
        return jsonb_build_object('status', 'busy', 'detail', '球隊有另一場正在分析。一次只能跑一場，等它好了再開始。');
    end if;
    if not boss and (u.day_runs >= s.team_per_day or u.day_tries >= s.team_tries) then
        return jsonb_build_object('status', 'too_many', 'detail', '今天的雲端分析次數用完了，明天再來，或改用自己的 Colab');
    end if;
    if not boss and u.team_s >= s.team_month_s then
        return jsonb_build_object('status', 'too_many', 'detail', '球隊這個月的雲端額度用完了，下個月 1 號會重新算。可以改用自己的 Colab');
    end if;
    if u.site_s + 7200 > s.site_month_s then
        return jsonb_build_object('status', 'too_many', 'detail', '網站這個月的免費雲端時間用完了，下個月 1 號會重新算。可以改用自己的 Colab');
    end if;

    made := public.create_video_job(m.id, '');                   -- 比賽踢完了沒、同一場在不在跑：跟 Colab 同一套檢查
    if made ->> 'status' <> 'ok' then return made; end if;
    update public.match_videos set runner = 'cloud' where id = (made ->> 'id')::uuid;
    insert into public.cloud_runs (video_id, lineage_id, by_admin) values ((made ->> 'id')::uuid, lineage, boss);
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
        'unlimited', public.is_admin(),                                          -- 網站管理員沒有每隊的限制
        'open', s.enabled and u.site_s + 7200 <= s.site_month_s,                 -- 整個網站還能不能用（不說用了多少）
        'runs_left', greatest(0, least(s.team_per_day - u.day_runs, s.team_tries - u.day_tries)),
        'per_day', s.team_per_day,
        'seconds_left', greatest(0, s.team_month_s - u.team_s),
        'month_seconds', s.team_month_s);
end $$;

-- ---------- 權限（create or replace 會保留原本的，這裡再寫一次比較保險）----------
revoke all on function
    public.cloud_usage(uuid), public.cloud_run_track(), public.start_cloud_job(uuid), public.get_cloud_quota(uuid)
from public, anon;
revoke all on function public.cloud_usage(uuid), public.cloud_run_track() from authenticated;
grant execute on function public.start_cloud_job(uuid), public.get_cloud_quota(uuid) to authenticated;
