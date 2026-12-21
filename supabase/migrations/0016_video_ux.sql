-- ============================================================
-- v3.0.1 影片分析更好用（球隊管理員的步驟從 10 步變 3 步）
--   1. 建立影片分析不用填檔名：網站看不到 Drive，填了也對不上；改由 Colab 回報真的檔名。
--      file_name 可以是空字串（還沒回報），上限一樣 200 字。
--   2. report_video_job 多一個 p_file_name（第一次回報時帶上）。
--      參數變了，所以先刪掉 0015 的舊版再建新版（PostgREST 用參數名稱找函式，不留兩個版本避免混淆）。
--   3. renew_video_token：重新整理後連線碼不見了，不用取消，產生一組新的（舊的立刻失效）。
--
-- 規則：已經執行過的檔案不要改；要改就新增 0017_xxx.sql。
-- 上線順序：先在 Supabase 執行這個檔案（再跑 rls_test.sql），再部署網站、再用新的筆記本。
-- ============================================================

-- ---------- 1. 檔名可以先空著 ----------
alter table public.match_videos drop constraint if exists match_videos_file_name_check;
alter table public.match_videos add constraint match_videos_file_name_check check (char_length(file_name) <= 200);
alter table public.match_videos alter column file_name set default '';

create or replace function public.create_video_job(match uuid, file_name text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    uid uuid := auth.uid();
    m public.matches;
    fname text := btrim(coalesce(file_name, ''));
    raw text;
    new_id uuid;
begin
    if uid is null then return jsonb_build_object('status', 'unauthenticated'); end if;
    select * into m from public.matches x where x.id = create_video_job.match;
    if not found or not public.is_member(m.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(m.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    if char_length(fname) > 200 then
        return jsonb_build_object('status', 'invalid', 'detail', '影片檔名最多 200 個字');
    end if;
    if m.kickoff > now() then
        return jsonb_build_object('status', 'invalid', 'detail', '比賽還沒開始，踢完再建立影片分析');
    end if;
    if exists (select 1 from public.match_videos v where v.match_id = m.id and v.status in ('queued', 'processing')) then
        return jsonb_build_object('status', 'busy');
    end if;
    if (select count(*) from public.match_videos v where v.team_id = m.team_id
         and v.created_at > now() - interval '1 day') >= 20 then
        return jsonb_build_object('status', 'too_many', 'detail', '今天建立太多次影片分析了，明天再試');
    end if;

    insert into public.match_videos (team_id, match_id, file_name, created_by)
    values (m.team_id, m.id, fname, uid) returning id into new_id;
    raw := 'pv_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.video_tokens (video_id, token_hash, expires_at)
    values (new_id, public.video_token_hash(raw), now() + interval '7 days');
    return jsonb_build_object('status', 'ok', 'id', new_id, 'token', raw);
end $$;

-- ---------- 2. 回報時帶上真的檔名 ----------
drop function if exists public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text);

create or replace function public.report_video_job(p_token text, p_status text, p_progress int default null,
                                                   p_grade text default null, p_reasons text[] default null,
                                                   p_width int default null, p_height int default null,
                                                   p_fps numeric default null, p_seconds numeric default null,
                                                   p_error text default null, p_file_name text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    tk public.video_tokens;
    v public.match_videos;
    fname text := left(btrim(coalesce(p_file_name, '')), 200);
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

-- ---------- 3. 產生新連線碼（舊的立刻失效）----------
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
    raw := 'pv_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    delete from public.video_tokens where video_id = v.id;
    insert into public.video_tokens (video_id, token_hash, expires_at)
    values (v.id, public.video_token_hash(raw), now() + interval '7 days');
    return jsonb_build_object('status', 'ok', 'token', raw);
end $$;

-- ---------- 權限 ----------
revoke all on function
    public.create_video_job(uuid, text), public.renew_video_token(uuid),
    public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text)
from public, anon;

grant execute on function public.create_video_job(uuid, text), public.renew_video_token(uuid) to authenticated;
-- Colab 不用登入：一樣只開這一個（理由見 0015 和 docs/SECURITY_REVIEW.md）
grant execute on function public.report_video_job(text, text, int, text, text[], int, int, numeric, numeric, text, text)
to anon, authenticated;
