-- v3.1.2 追加：誰不是場上球員（role）、把一個編號從某一秒切成兩個（split_video_track）
-- 0019 已經在正式資料庫跑過，所以另開 0020（v3.2 的 migration 順延成 0021）。

-- 1. 追蹤編號多三欄
--    role：player 球員 / keeper 可能是守門員 / other 裁判、場邊的人（Colab 猜的，網站分開列）
--    split_from、split_at：這個編號是球隊管理員從 split_from 號的第 split_at 秒切出來的
--    （Drive 裡的 .tracks.csv 沒有這個號碼；之後讀每一格的程式要照這兩欄把 split_from 在 split_at 之後的格子算給它）
alter table public.video_tracks
    add column role text not null default 'player' check (role in ('player', 'keeper', 'other')),
    add column split_from int check (split_from between 0 and 1000000),
    add column split_at numeric(8, 1) check (split_at between 0 and 86400);

-- 2. Colab 回報：p_tracks 每一行多一個 role（沒給就是 player，舊版 Colab 也能用）
--    參數一樣（14 個），只換內容，所以權限不用重給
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
                       and (r.color is null or r.color ~ '^#[0-9a-f]{6}$') and coalesce(r.role, 'player') in ('player', 'keeper', 'other')
                       and r.first_s between 0 and 86400 and r.last_s between r.first_s and 86400
                       and r.seen_s between 0 and 86400 and r.x between 0 and 1 and r.y between 0 and 1))
                   + count(*) - count(distinct r.track_no)
              into bad
              from jsonb_to_recordset(p_tracks) as r(track_no int, team text, color text, first_s numeric,
                                                     last_s numeric, seen_s numeric, x numeric, y numeric, role text);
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
            insert into public.video_tracks (video_id, team_id, track_no, team_side, color, first_s, last_s, seen_s, x, y, role)
            select v.id, v.team_id, r.track_no, r.team, r.color, r.first_s, r.last_s, r.seen_s, r.x, r.y, coalesce(r.role, 'player')
              from jsonb_to_recordset(p_tracks) as r(track_no int, team text, color text, first_s numeric,
                                                     last_s numeric, seen_s numeric, x numeric, y numeric, role text);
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

-- 3. 球隊管理員把一個編號切成兩個：at 秒之前留在原本的編號，之後變成新編號（號碼 = 這支影片最大的號碼 + 1）
--    小圖照時間分過去；看得到的秒數照時間比例分；畫面位置、顏色、隊伍先照抄（下次 Colab 重跑會重算，切的紀錄也會清掉）
create or replace function public.split_video_track(track uuid, at numeric)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
    tr public.video_tracks;
    n int;
    total int;
    span numeric;
begin
    select * into tr from public.video_tracks t where t.id = track;
    if not found or not public.is_member(tr.team_id) and not public.is_admin() then
        return jsonb_build_object('status', 'not_found');
    end if;
    if not public.can_manage(tr.team_id) then return jsonb_build_object('status', 'forbidden'); end if;
    at := round(at, 1);
    if at is null or at <= tr.first_s or at >= tr.last_s then
        return jsonb_build_object('status', 'invalid', 'detail', '要切的時間要在這個編號出現和消失之間');
    end if;
    select count(*), max(t.track_no) into total, n from public.video_tracks t where t.video_id = tr.video_id;
    if total >= 150 then return jsonb_build_object('status', 'too_many'); end if;
    n := n + 1;
    if n > 1000000 then return jsonb_build_object('status', 'too_many'); end if;
    span := greatest(tr.last_s - tr.first_s, 0.1);
    insert into public.video_tracks (video_id, team_id, track_no, team_side, color, first_s, last_s, seen_s, x, y,
                                     role, split_from, split_at)
    values (tr.video_id, tr.team_id, n, tr.team_side, tr.color, at, tr.last_s,
            round(tr.seen_s * (tr.last_s - at) / span, 1), tr.x, tr.y, tr.role, tr.track_no, at);
    update public.video_tracks
       set last_s = at, seen_s = round(tr.seen_s * (at - tr.first_s) / span, 1)
     where id = tr.id;
    update public.video_track_thumbs
       set track_no = n
     where video_id = tr.video_id and track_no = tr.track_no and t >= at;
    return jsonb_build_object('status', 'ok', 'track_no', n);
end $$;

revoke all on function public.split_video_track(uuid, numeric) from public, anon;
grant execute on function public.split_video_track(uuid, numeric) to authenticated;
