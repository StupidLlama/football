-- ============================================================
-- 權限規則測試：證明「A 隊讀不到 B 隊」等規則。
-- 整個檔案包在一個交易裡，最後 ROLLBACK，資料庫不會留下任何東西。
-- 本機：  backend/scripts/rls_check.py 會自動跑
-- 手動：  貼到 Supabase SQL Editor 執行；全部通過最後會看到 'RLS OK'，失敗會看到錯誤訊息
-- ============================================================
begin;

-- ---------- 測試資料（用管理者身分建立）----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'rls-a@example.test'),   -- A 隊球員
  ('00000000-0000-0000-0000-00000000000b', 'rls-b@example.test'),   -- B 隊球員
  ('00000000-0000-0000-0000-00000000000c', 'rls-c@example.test'),   -- A 隊球員 + B 隊教練
  ('00000000-0000-0000-0000-00000000000d', 'rls-d@example.test');   -- A 隊教練

insert into public.teams (id, code, name) values
  ('10000000-0000-0000-0000-00000000000a', 'RLS-TEST-A', 'A 隊'),
  ('10000000-0000-0000-0000-00000000000b', 'RLS-TEST-B', 'B 隊');

insert into public.players (id, team_id, name) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '球員A1'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', '球員A2'),
  ('20000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000b', '球員B1');

insert into public.memberships (team_id, user_id, role, player_id) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'player', '20000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', 'player', '20000000-0000-0000-0000-0000000000b1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c', 'player', null),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c', 'coach', null),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', 'coach', null);

insert into public.fixtures (id, team_id, day, start_time, home, away) values
  ('30000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '2026-10-16', '19:00', '甲', '乙'),
  ('30000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000b', '2026-10-16', '19:00', '甲', '乙');
insert into public.duties (team_id, fixture_id, role) values
  ('10000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1', '邊審'),
  ('10000000-0000-0000-0000-00000000000b', '30000000-0000-0000-0000-0000000000b1', '邊審');

-- 小工具：一定要失敗的語句
create function pg_temp.must_fail(sql text, label text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    return;   -- 有擋下來 = 通過
  end;
  raise exception 'RLS 測試失敗：% 應該被擋下，卻成功了', label;
end $$;

create function pg_temp.expect(n bigint, want bigint, label text) returns void language plpgsql as $$
begin
  if n is distinct from want then
    raise exception 'RLS 測試失敗：% 應該是 %，實際是 %', label, want, n;
  end if;
end $$;

grant execute on function pg_temp.must_fail(text, text), pg_temp.expect(bigint, bigint, text) to anon, authenticated;

-- ============ 1. A 隊球員 ============
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select pg_temp.expect((select count(*) from public.teams), 1, 'A 隊球員看得到的隊伍數');
select pg_temp.expect((select count(*) from public.players), 2, 'A 隊球員看得到的球員數');
select pg_temp.expect((select count(*) from public.players where team_id = '10000000-0000-0000-0000-00000000000b'), 0,
                      'A 隊球員看得到 B 隊的球員');
select pg_temp.expect((select count(*) from public.fixtures), 1, 'A 隊球員看得到的賽程');
select pg_temp.expect((select count(*) from public.duties), 1, 'A 隊球員看得到的裁判任務');
select pg_temp.must_fail('select * from public.join_attempts', '球員讀 join_attempts');
select pg_temp.must_fail('select code_hash from public.coach_codes', '球員讀教練碼雜湊');
select pg_temp.must_fail($q$insert into public.fixtures (team_id, day, home, away)
                          values ('10000000-0000-0000-0000-00000000000a', '2026-11-01', 'x', 'y')$q$, '球員新增賽程');
select pg_temp.must_fail($q$insert into public.players (team_id, name)
                          values ('10000000-0000-0000-0000-00000000000a', '偷加的人')$q$, '球員新增名單');
-- v2.10 起連自己的自評也不能直接 insert（要經過 submit_self_rating 的檢查）；後面測試要用的資料改用管理者身分建立
select pg_temp.must_fail($q$insert into public.ability_ratings (team_id, player_id, scores)
                          values ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', '{"passing": 4}')$q$,
                         '球員直接 insert 自己的自評（v2.10）');
reset role;
insert into public.ability_ratings (team_id, player_id, scores)
  values ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1', '{"passing": 4}');
set local role authenticated;
select pg_temp.must_fail($q$insert into public.ability_ratings (team_id, player_id, scores)
                          values ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2', '{"passing": 5}')$q$,
                         '球員幫隊友填自評');
select pg_temp.must_fail($q$insert into public.ability_ratings (team_id, player_id, scores)
                          values ('10000000-0000-0000-0000-00000000000b', '20000000-0000-0000-0000-0000000000a1', '{"passing": 5}')$q$,
                         '把自評塞到別隊');
-- 改自己的資料可以，改隊友的不會生效
with u as (update public.players set nickname = '新暱稱' where id = '20000000-0000-0000-0000-0000000000a1' returning 1)
select pg_temp.expect((select count(*) from u), 1, '球員改自己的暱稱');
with u as (update public.players set nickname = '亂改' where id = '20000000-0000-0000-0000-0000000000a2' returning 1)
select pg_temp.expect((select count(*) from u), 0, '球員改隊友的暱稱');
with u as (update public.duties set slot = 9 where team_id = '10000000-0000-0000-0000-00000000000a' returning 1)
select pg_temp.expect((select count(*) from u), 0, '球員改裁判任務');
reset role;

-- ============ 2. 一人兩隊：A 隊球員 + B 隊教練 ============
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
select pg_temp.expect((select count(*) from public.teams), 2, '兩隊成員看得到的隊伍數');
insert into public.fixtures (team_id, day, home, away)
  values ('10000000-0000-0000-0000-00000000000b', '2026-11-01', 'B 隊教練', '新增');
select pg_temp.must_fail($q$insert into public.fixtures (team_id, day, home, away)
                          values ('10000000-0000-0000-0000-00000000000a', '2026-11-01', '不是 A 隊教練', 'x')$q$,
                         '在 A 隊只是球員卻新增 A 隊賽程');
reset role;

-- ============ 3. A 隊教練 ============
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', true);
with u as (update public.duties set player_id = '20000000-0000-0000-0000-0000000000a2' where team_id in ('10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b') returning 1)
select pg_temp.expect((select count(*) from u), 1, 'A 隊教練排 A 隊的裁判（B 隊的不能動）');
select pg_temp.expect((select count(*) from public.duties where team_id = '10000000-0000-0000-0000-00000000000b'), 0,
                      'A 隊教練看得到 B 隊的裁判任務');
select pg_temp.must_fail($q$insert into public.players (team_id, name)
                          values ('10000000-0000-0000-0000-00000000000b', '跨隊新增')$q$, 'A 隊教練新增 B 隊球員');
select pg_temp.must_fail('select code_hash, salt from public.coach_codes', '教練讀教練碼雜湊');
reset role;

-- ============ 4. 沒登入 ============
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail('select * from public.players', '沒登入讀球員');
select pg_temp.must_fail('select * from public.teams', '沒登入讀隊伍');
reset role;

-- ============================================================
-- v2.1 帳號系統
-- ============================================================
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000e', 'rls-e@example.test'),   -- 還沒加入任何隊（用來測 Team ID 鎖定）
  ('00000000-0000-0000-0000-00000000000f', 'rls-f@example.test'),   -- 系統管理者
  ('00000000-0000-0000-0000-000000000010', 'rls-g@example.test'),   -- 新隊友：認領名單上的人
  ('00000000-0000-0000-0000-000000000011', 'rls-h@example.test');   -- 新隊友：申請新增名字
update public.profiles set is_admin = true where user_id = '00000000-0000-0000-0000-00000000000f';

create function pg_temp.st(j jsonb, want text, label text) returns void language plpgsql as $$
begin
  if j ->> 'status' is distinct from want then
    raise exception 'v2.1 測試失敗：% 應該是 %，實際是 %', label, want, j;
  end if;
end $$;
create function pg_temp.login(u text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.st(jsonb, text, text), pg_temp.login(text) to authenticated;

-- 新帳號自動有 profile
select pg_temp.expect((select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-000000000011'), 1,
                      '新帳號自動建立 profile');
-- 記下兩隊的 Team ID（之後換成小寫、拿掉 - 來輸入，測試格式統一）
select set_config('test.code_a', (select lower(replace(code, '-', ' ')) from public.teams where id = '10000000-0000-0000-0000-00000000000a'), true);
select set_config('test.code_b', (select code from public.teams where id = '10000000-0000-0000-0000-00000000000b'), true);

set local role authenticated;

-- ---------- Team ID：輸錯 5 次鎖 15 分鐘 ----------
select pg_temp.login('00000000-0000-0000-0000-00000000000e');
select pg_temp.st(public.join_team('WRNG-0000'), 'not_found', '錯的 Team ID 第 ' || i) from generate_series(1, 5) i;
select pg_temp.st(public.join_team(current_setting('test.code_b')), 'locked', '錯 5 次後就算輸入正確也被鎖');
select pg_temp.expect((select count(*) from public.memberships), 0, '被鎖的人沒有加入任何隊');

-- ---------- 用 Team ID 加入（大小寫、空白、- 都不影響）----------
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select pg_temp.st(public.join_team(current_setting('test.code_a')), 'joined', 'B 隊球員加入 A 隊');
select pg_temp.st(public.join_team(current_setting('test.code_a')), 'already_member', '重複加入');
select pg_temp.expect((select count(*) from public.teams), 2, '加入後看得到兩隊');

-- ---------- 同一個帳號在兩隊身分不同：C 是 A 隊球員、B 隊教練 ----------
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.create_coach_code('10000000-0000-0000-0000-00000000000b'), 'ok', 'C 在 B 隊（教練）產生教練碼');
select pg_temp.st(public.create_coach_code('10000000-0000-0000-0000-00000000000a'), 'forbidden', 'C 在 A 隊（球員）產生教練碼');
select pg_temp.st(public.reset_team_code('10000000-0000-0000-0000-00000000000a'), 'forbidden', 'C 在 A 隊重設 Team ID');
select pg_temp.expect((select count(*) from public.coach_codes), 1, 'C 只看得到 B 隊的教練碼');
-- 重設 B 隊的 Team ID：舊的不能再加入，已經加入的人不受影響
select pg_temp.st(public.reset_team_code('10000000-0000-0000-0000-00000000000b'), 'ok', 'C 重設 B 隊 Team ID');
select pg_temp.login('00000000-0000-0000-0000-000000000010');
select pg_temp.st(public.join_team(current_setting('test.code_b')), 'not_found', '用重設前的舊 Team ID 加入');
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect((select count(*) from public.memberships where team_id = '10000000-0000-0000-0000-00000000000b'
                       and user_id = auth.uid()), 1, '重設後原本的成員還在');

-- ---------- 教練碼：A 隊教練 D 產生 ----------
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.coach_a', public.create_coach_code('10000000-0000-0000-0000-00000000000a') ->> 'code', true);
select pg_temp.st(public.create_coach_code('10000000-0000-0000-0000-00000000000a', 90), 'invalid', '有效天數超過 30 天');

-- B 在 A 隊輸錯 5 次 → 封鎖，輸入正確也沒用
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', 'WRONG-CODE' || i), 'wrong_code',
                  '錯的教練碼第 ' || i) from generate_series(1, 4) i;
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', 'WRONG-CODE5'), 'banned', '第 5 次錯 → 封鎖');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a')),
                  'banned', '封鎖中輸入正確的教練碼');
select pg_temp.login('00000000-0000-0000-0000-00000000000e');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a')),
                  'not_member', '在沒加入的隊兌換');
-- 球員不能解除封鎖，教練可以
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.unban_coach_code('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'),
                  'forbidden', '球員解除封鎖');
select pg_temp.expect((select count(*) from public.coach_code_guard), 0, '球員看得到別人的封鎖紀錄');
select pg_temp.expect((select count(*) from public.coach_codes), 0, '球員看得到教練碼清單');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect((select count(*) from public.coach_code_guard where banned_at is not null), 1, '教練看得到誰被封鎖');
select pg_temp.st(public.unban_coach_code('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b'),
                  'ok', '教練解除封鎖');
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a')),
                  'ok', '解除後兌換成功');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a')),
                  'already_coach', '已經是教練再兌換');
-- 完成條件：同一個帳號 B，在 A 隊是教練、在 B 隊是球員
select pg_temp.expect((select count(*) from public.memberships where user_id = auth.uid()
                       and ((team_id = '10000000-0000-0000-0000-00000000000a' and role = 'coach')
                         or (team_id = '10000000-0000-0000-0000-00000000000b' and role = 'player'))), 2,
                      '同一個帳號在 A 隊是教練、在 B 隊是球員');
select pg_temp.st(public.create_coach_code('10000000-0000-0000-0000-00000000000a'), 'ok', 'B 在 A 隊（教練）產生教練碼');
select pg_temp.st(public.create_coach_code('10000000-0000-0000-0000-00000000000b'), 'forbidden', 'B 在 B 隊（球員）產生教練碼');
select pg_temp.must_fail($q$insert into public.fixtures (team_id, day, home, away)
                          values ('10000000-0000-0000-0000-00000000000b', '2026-11-02', 'x', 'y')$q$, 'B 在 B 隊只是球員卻新增賽程');

-- 同一組教練碼可以重複使用（到期或作廢為止）
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a')),
                  'ok', '第二個人用同一組教練碼');
reset role;
select pg_temp.expect((select max(uses) from public.coach_codes where team_id = '10000000-0000-0000-0000-00000000000a'), 2,
                      '同一組教練碼用了 2 次');
-- 過期與作廢的教練碼不能用
update public.coach_codes set expires_at = now() - interval '1 second'
 where team_id = '10000000-0000-0000-0000-00000000000a';
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a')),
                  'wrong_code', '過期的教練碼');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.coach_a2', public.create_coach_code('10000000-0000-0000-0000-00000000000a') ->> 'code', true);
select pg_temp.st(public.revoke_coach_code(id), 'ok', '作廢教練碼') from public.coach_codes where revoked_at is null
   and expires_at > now() and team_id = '10000000-0000-0000-0000-00000000000a';
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.redeem_coach_code('10000000-0000-0000-0000-00000000000a', current_setting('test.coach_a2')),
                  'wrong_code', '作廢的教練碼');

-- ---------- 移出成員、取消教練（教練只能移出球員；教練由管理者處理）----------
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.remove_member('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c'),
                  'forbidden', '教練移出另一位教練');
select pg_temp.st(public.demote_coach('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c'),
                  'forbidden', '教練取消另一位教練');
select pg_temp.login('00000000-0000-0000-0000-00000000000f');
select pg_temp.st(public.demote_coach('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c'),
                  'ok', '管理者取消教練');
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.leave_team('10000000-0000-0000-0000-00000000000b'), 'last_coach', '最後一位教練離隊');

-- ---------- 認領名單上的自己（教練確認才生效）----------
select pg_temp.login('00000000-0000-0000-0000-000000000010');
select pg_temp.st(public.join_team(current_setting('test.code_a')), 'joined', 'G 加入 A 隊');
select pg_temp.st(public.request_claim('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1'),
                  'taken', '認領已經有帳號的球員');
select pg_temp.st(public.request_claim('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000b1'),
                  'not_found', '認領別隊的球員');
select pg_temp.st(public.request_claim('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2'),
                  'ok', 'G 認領 A2');
select pg_temp.expect((select count(*) from public.memberships where user_id = auth.uid() and player_id is not null), 0,
                      '教練確認前還沒連上');
select pg_temp.must_fail($q$insert into public.ability_ratings (team_id, player_id, scores)
                          values ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2', '{"passing": 5}')$q$,
                         '確認前幫 A2 填自評');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.decide_claim('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000010', true),
                  'forbidden', '球員確認認領');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.decide_claim('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000010', true),
                  'ok', '教練確認認領');
select pg_temp.login('00000000-0000-0000-0000-000000000010');
select pg_temp.st(public.request_claim('10000000-0000-0000-0000-00000000000a', null, '另一個名字'),
                  'already_linked', '已經連上還要再認領');
-- 後面測試要用的自評：v2.10 起直接 insert 只能用管理者身分
reset role;
insert into public.ability_ratings (team_id, player_id, scores)
  values ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2', '{"passing": 5}');
set local role authenticated;

-- 不在名單上的新隊友：申請新增名字
select pg_temp.login('00000000-0000-0000-0000-000000000011');
select pg_temp.st(public.join_team(current_setting('test.code_a')), 'joined', 'H 加入 A 隊');
select pg_temp.st(public.request_claim('10000000-0000-0000-0000-00000000000a'), 'invalid', '沒選球員也沒填名字');
select pg_temp.st(public.request_claim('10000000-0000-0000-0000-00000000000a', null, '新隊友'), 'ok', 'H 申請新增名字');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.decide_claim('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000011', true),
                  'ok', '教練確認新增名字');
select pg_temp.expect((select count(*) from public.players p join public.memberships m on m.player_id = p.id
                       where p.name = '新隊友' and m.user_id = '00000000-0000-0000-0000-000000000011'), 1, '新名字已建立並連上');
-- 拒絕：連結不變、申請清掉
select pg_temp.st(public.decide_claim('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000011', false),
                  'not_found', '沒有申請中的認領');

-- ---------- 球員只能改自己的介紹欄位 ----------
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.must_fail($q$update public.players set team_id = '10000000-0000-0000-0000-00000000000b'
                          where id = '20000000-0000-0000-0000-0000000000a1'$q$, '球員把自己移到別隊');
select pg_temp.must_fail($q$update public.players set name = '改名' where id = '20000000-0000-0000-0000-0000000000a1'$q$,
                         '球員改自己的名字');
select pg_temp.must_fail($q$update public.players set badge = 'C' where id = '20000000-0000-0000-0000-0000000000a1'$q$,
                         '球員把自己設成隊長');
with u as (update public.players set message = '加油' where id = '20000000-0000-0000-0000-0000000000a1' returning 1)
select pg_temp.expect((select count(*) from u), 1, '球員改自己給球隊的話');

-- ---------- profiles ----------
select pg_temp.must_fail($q$update public.profiles set is_admin = true where user_id = auth.uid()$q$, '把自己設成管理者');
with u as (update public.profiles set display_name = '新名字' where user_id = auth.uid() returning 1)
select pg_temp.expect((select count(*) from u), 1, '改自己的顯示名稱');
with u as (update public.profiles set display_name = '亂改' where user_id <> auth.uid() returning 1)
select pg_temp.expect((select count(*) from u), 0, '改別人的顯示名稱');
select pg_temp.expect((select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-00000000000e'), 0,
                      '看得到不同隊的人的 profile');
select pg_temp.expect((select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-00000000000d'), 1,
                      '看得到隊友的 profile');

-- ---------- 管理者建立隊伍 ----------
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.admin_create_team('偷建的隊'), 'forbidden', '教練建立隊伍');
select pg_temp.login('00000000-0000-0000-0000-00000000000f');
select pg_temp.st(j, 'ok', '管理者建立隊伍') from (select public.admin_create_team('新隊伍', '2026-27') j) x;
reset role;
select pg_temp.expect((select count(*) from public.teams where name = '新隊伍'
                       and code ~ '^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$'), 1, '新隊伍的 Team ID 格式');
select pg_temp.expect((select count(*) from public.coach_codes c join public.teams t on t.id = c.team_id
                       where t.name = '新隊伍'), 1, '新隊伍有第一組教練碼');

-- ---------- 沒登入不能呼叫任何動作 ----------
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail($q$select public.join_team('ABCD-EFGH')$q$, '沒登入加入球隊');
select pg_temp.must_fail($q$select public.create_coach_code('10000000-0000-0000-0000-00000000000a')$q$, '沒登入產生教練碼');
select pg_temp.must_fail('select * from public.profiles', '沒登入讀 profiles');
reset role;

-- ============================================================
-- v2.2 網站：資料表權限、送出能力表
-- ============================================================
-- 前面直接 insert 的自評和這裡在同一個交易裡（時間一樣），先把它們移到一小時前，才不會被當成「連按兩次」
-- 只動這次測試新增的（submitted_at = 這個交易開始的時間）：正式資料庫裡有舊賽季的能力表，season_guard 會擋（v2.9 修）
update public.ability_ratings set submitted_at = submitted_at - interval '1 hour' where submitted_at = now();

set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000a');   -- A 隊球員，已連到 A1
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 4, "speed": 5}',
                  '{CM,ST}', '{GK}', 'left', '阿A', '多跑位'), 'ok', '球員送出自己的能力表');
select pg_temp.expect((select count(*) from public.players where id = '20000000-0000-0000-0000-0000000000a1'
                       and good_positions = '{CM,ST}' and bad_positions = '{GK}' and weak_side = 'left'
                       and nickname = '阿A' and message = '多跑位'), 1, '能力表一起更新球員資料');
select pg_temp.expect((select count(*) from public.ability_ratings where player_id = '20000000-0000-0000-0000-0000000000a1'
                       and source = 'form' and scores = '{"passing": 4, "speed": 5}'), 1, '能力表存成一筆 form 紀錄');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 3}'),
                  'too_fast', '連按兩次送出');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 6}'), 'invalid', '分數超過 5');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 2.5}'), 'invalid', '分數不是整數');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": "5"}'), 'invalid', '分數是文字');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"Pass; drop": 3}'), 'invalid', '能力名稱格式');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{}'), 'invalid', '沒有任何分數');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '[1, 2]'), 'invalid', '分數不是物件');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 3}', '{CM}', '{CM}'),
                  'invalid', '同一個位置又擅長又不擅長');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 3}', '{"<b>x</b>"}'),
                  'invalid', '位置格式');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 3}', '{}', '{}', 'both'),
                  'invalid', '弱腳格式');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000b', '{"passing": 3}'),
                  'not_member', '幫沒加入的隊送出');
select pg_temp.login('00000000-0000-0000-0000-00000000000c');   -- 在 A 隊還沒連到名單
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 3}'),
                  'not_linked', '還沒認領就送出能力表');

-- 資料表權限：TRUNCATE 不受 RLS 管，一定要收回（測沒有被其他表參照的表，才不會因為外鍵而失敗）；Team ID 只能用 reset_team_code 改
select pg_temp.must_fail('truncate public.ability_ratings', '球員清空自評');
select pg_temp.must_fail($q$update public.ability_ratings set scores = '{"passing": 5}'$q$, '改自評的歷史紀錄');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');   -- A 隊教練
select pg_temp.must_fail($q$update public.teams set code = 'AAAA-BBBB' where id = '10000000-0000-0000-0000-00000000000a'$q$,
                         '教練直接改 Team ID');
select pg_temp.must_fail('truncate public.duties', '教練清空裁判任務');
with u as (update public.teams set season = '2026-27' where id = '10000000-0000-0000-0000-00000000000a' returning 1)
select pg_temp.expect((select count(*) from u), 1, '教練改賽季名稱');
with u as (update public.teams set season = '亂改' where id = '10000000-0000-0000-0000-00000000000b' returning 1)
select pg_temp.expect((select count(*) from u), 0, 'A 隊教練改 B 隊');
reset role;

set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail($q$select public.submit_self_rating('10000000-0000-0000-0000-00000000000a', '{"passing": 3}')$q$,
                         '沒登入送出能力表');
reset role;

-- ============================================================
-- v2.2.1 隱私與帳號：同意政策、下載資料、聯絡我們、刪除名字、刪除帳號
-- ============================================================
insert into public.players (id, team_id, name) values
  ('20000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-00000000000a', '沒有帳號的人');
insert into public.ability_ratings (team_id, player_id, scores, submitted_at) values
  ('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a3', '{"passing": 3}', now() - interval '2 hours');

set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
-- 同意政策：只能透過函式，不能自己改欄位
select pg_temp.st(public.accept_policies('2026-10-05'), 'ok', '同意政策');
select pg_temp.st(public.accept_policies('隨便'), 'invalid', '政策版本格式');
select pg_temp.expect((select count(*) from public.profiles where user_id = auth.uid() and policy_version = '2026-10-05'), 1,
                      '記下同意的版本');
select pg_temp.must_fail($q$update public.profiles set policy_version = '2099-01-01' where user_id = auth.uid()$q$,
                         '自己改同意版本');
-- 下載我的資料
select pg_temp.st(public.export_my_data(), 'ok', '下載我的資料');
select pg_temp.expect((select jsonb_array_length(public.export_my_data() -> 'teams')), 1, '下載的資料有自己的球隊');
-- 聯絡我們：一小時最多 5 則；只看得到自己的；只有網站管理員能改狀態
select pg_temp.st(public.send_contact_message('bug', '第 ' || i || ' 則'), 'ok', '聯絡我們第 ' || i) from generate_series(1, 5) i;
select pg_temp.st(public.send_contact_message('bug', '第 6 則'), 'rate_limited', '一小時超過 5 則');
select pg_temp.st(public.send_contact_message('spam', '內容'), 'invalid', '聯絡類型');
select pg_temp.must_fail($q$insert into public.contact_messages (user_id, category, body)
                          values (auth.uid(), 'bug', '繞過次數限制')$q$, '直接新增聯絡訊息');
select pg_temp.expect((select count(*) from public.contact_messages), 5, '看得到自己的聯絡訊息');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect((select count(*) from public.contact_messages), 0, '球隊管理員看得到別人的聯絡訊息');
-- v2.9 起狀態只能用函式改（0013 收回了直接 update 的權限），詳細測試在檔案最後的 v2.9 段
select pg_temp.must_fail($q$update public.contact_messages set status = 'done'$q$, '球隊管理員直接改聯絡訊息狀態');
select pg_temp.login('00000000-0000-0000-0000-00000000000f');
-- 正式資料庫裡可能已經有真的聯絡訊息，所以只算這次測試新增的（created_at = 這個交易開始的時間）
select pg_temp.expect((select count(*) from public.contact_messages where created_at = now()), 5, '網站管理員看得到所有聯絡訊息');
select pg_temp.st(public.set_feedback_status(c.id, 'done'), 'ok', '網站管理員改聯絡訊息狀態')
  from public.contact_messages c where c.created_at = now();
-- 刪除名單上沒有連結帳號的名字
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.delete_unlinked_player('20000000-0000-0000-0000-0000000000a3'), 'forbidden', '球員刪名單上的名字');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.delete_unlinked_player('20000000-0000-0000-0000-0000000000a1'), 'linked', '刪已經連到帳號的名字');
select pg_temp.st(public.delete_unlinked_player('20000000-0000-0000-0000-0000000000b1'), 'forbidden', '刪別隊的名字');
select pg_temp.st(public.delete_unlinked_player('20000000-0000-0000-0000-0000000000a3'), 'ok', '球隊管理員刪沒有帳號的名字');
select pg_temp.expect((select count(*) from public.ability_ratings where player_id = '20000000-0000-0000-0000-0000000000a3'), 0,
                      '刪名字時自評一起刪');
-- 刪除帳號：G 連到 A2，有自評
select pg_temp.login('00000000-0000-0000-0000-000000000010');
select pg_temp.st(public.delete_my_account(), 'ok', '刪除自己的帳號');
reset role;
select pg_temp.expect((select count(*) from auth.users where id = '00000000-0000-0000-0000-000000000010'), 0, '帳號已刪除');
select pg_temp.expect((select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-000000000010'), 0, 'profile 已刪除');
select pg_temp.expect((select count(*) from public.memberships where user_id = '00000000-0000-0000-0000-000000000010'), 0, '成員身分已刪除');
select pg_temp.expect((select count(*) from public.ability_ratings where player_id = '20000000-0000-0000-0000-0000000000a2'), 0, '自評已刪除');
select pg_temp.expect((select count(*) from public.players where id = '20000000-0000-0000-0000-0000000000a2'
                       and name = '球員A2' and nickname = '' and message = '' and good_positions = '{}'), 1,
                      '名單上的名字留著、自我介紹清空');
select pg_temp.expect((select count(*) from public.memberships where player_id = '20000000-0000-0000-0000-0000000000a2'), 0,
                      '名字變成沒有連結帳號');
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail('select public.delete_my_account()', '沒登入刪帳號');
select pg_temp.must_fail('select public.export_my_data()', '沒登入下載資料');
reset role;

-- ============================================================
-- v2.3 球員生涯：A 的帳號在 C 隊（上賽季）、E 隊也有身分，自己決定放不放進生涯
-- ============================================================
insert into public.teams (id, code, name, season) values
  ('10000000-0000-0000-0000-00000000000c', 'RLS-TEST-C', 'C 隊', '2025-26'),
  ('10000000-0000-0000-0000-0000000000e0', 'RLS-TEST-E', 'E 隊', '2024-25');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000012', 'rls-i@example.test');   -- 只在 C 隊
insert into public.players (id, team_id, name, jersey_number) values
  ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '球員C1', '7'),
  ('20000000-0000-0000-0000-0000000000c2', '10000000-0000-0000-0000-00000000000c', '球員C2', null),
  ('20000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-0000000000e0', '球員E1', null);
insert into public.memberships (team_id, user_id, role, player_id) values
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000a', 'player', '20000000-0000-0000-0000-0000000000c1'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-000000000012', 'player', '20000000-0000-0000-0000-0000000000c2'),
  ('10000000-0000-0000-0000-0000000000e0', '00000000-0000-0000-0000-00000000000a', 'player', '20000000-0000-0000-0000-0000000000e1');
insert into public.ability_ratings (team_id, player_id, scores, submitted_at) values
  ('10000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-0000000000c1', '{"passing": 2}', now() - interval '300 days'),
  ('10000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-0000000000c2', '{"passing": 5}', now() - interval '300 days'),
  ('10000000-0000-0000-0000-0000000000e0', '20000000-0000-0000-0000-0000000000e1', '{"passing": 1}', now() - interval '600 days');

create function pg_temp.career_teams(j jsonb) returns bigint language sql as $$
  select count(*) from jsonb_array_elements(coalesce(j -> 'entries', '[]'::jsonb))
$$;
create function pg_temp.career_has(j jsonb, team text) returns bigint language sql as $$
  select count(*) from jsonb_array_elements(coalesce(j -> 'entries', '[]'::jsonb)) e where e ->> 'team_id' = team
$$;
grant execute on function pg_temp.career_teams(jsonb), pg_temp.career_has(jsonb, text) to authenticated;

set local role authenticated;
-- 預設不放進生涯：A 隊管理員只看到 A 隊
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1'), 'ok', '隊友看生涯');
select pg_temp.expect(pg_temp.career_teams(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1')), 1,
                      '還沒放進生涯時只看得到這一隊');
-- 本人看得到自己所有隊伍
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect(pg_temp.career_teams(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1')), 3,
                      '本人看得到自己所有隊伍');
-- 本人只打開 C 隊
select pg_temp.st(public.set_career_shared('10000000-0000-0000-0000-00000000000c', true), 'ok', '把 C 隊放進生涯');
select pg_temp.st(public.set_career_shared('10000000-0000-0000-0000-00000000000b', true), 'not_member', '開不是自己的隊');
select pg_temp.st(public.set_career_shared('10000000-0000-0000-0000-00000000000c', null), 'invalid', '開關是空值');
select pg_temp.must_fail($q$update public.memberships set career_shared = true where user_id = auth.uid()$q$, '直接改生涯開關');
-- 隊友現在看到 A 隊＋C 隊，看不到 E 隊；C 隊的其他人（C2）不會出現
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect(pg_temp.career_teams(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1')), 2,
                      '放進生涯後隊友看到兩隊');
select pg_temp.expect(pg_temp.career_has(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1'),
                      '10000000-0000-0000-0000-0000000000e0'), 0, '沒打開的 E 隊看不到');
select pg_temp.expect((select count(*) from jsonb_array_elements(
                         public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1') -> 'entries') e,
                       jsonb_array_elements(e -> 'ratings') r where (r -> 'scores' ->> 'passing') = '5'), 0, '生涯裡沒有別人的能力表');
-- 隊友還是不能直接讀 C 隊的資料
select pg_temp.expect((select count(*) from public.ability_ratings where team_id = '10000000-0000-0000-0000-00000000000c'), 0,
                      '生涯不會打開別隊的資料表');
-- 不是這隊的人不能看；拿別隊的球員來查也不行
select pg_temp.login('00000000-0000-0000-0000-000000000012');
select pg_temp.st(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1'), 'not_member', '非隊友看生涯');
select pg_temp.st(public.get_career('10000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-0000000000a1'), 'not_found', '用自己隊查別隊球員');
-- C 隊的隊友看 C1（同一個帳號）：看得到 C 隊＋打開的隊；A 隊沒打開，所以看不到
select pg_temp.expect(pg_temp.career_has(public.get_career('10000000-0000-0000-0000-00000000000c', '20000000-0000-0000-0000-0000000000c1'),
                      '10000000-0000-0000-0000-00000000000a'), 0, '沒打開的 A 隊在 C 隊看不到');
-- 還沒認領的名字：生涯是空的
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect((select (public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a2') ->> 'linked')::boolean::int), 0,
                      '沒認領的名字沒有生涯');
-- 關掉之後隊友又看不到
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.set_career_shared('10000000-0000-0000-0000-00000000000c', false), 'ok', '從生涯拿掉 C 隊');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect(pg_temp.career_teams(public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1')), 1,
                      '拿掉之後隊友只看到這一隊');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail($q$select public.get_career('10000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-0000000000a1')$q$, '沒登入看生涯');
reset role;

-- ============================================================
-- v2.4 組隊：正式陣容 / 草稿、分享連結（不用登入只能看、只看得到背號和位置）
-- ============================================================
create function pg_temp.share_text() returns text language sql as $$
  select public.get_shared_lineup(current_setting('test.tok'))::text
$$;
grant execute on function pg_temp.st(jsonb, text, text), pg_temp.expect(bigint, bigint, text),
                          pg_temp.must_fail(text, text), pg_temp.share_text() to anon;

set local role authenticated;
-- A 隊球員：存草稿可以，存正式陣容不行；放別隊的人、同一人放兩個位置都不行
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select set_config('test.draft', public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '我的草稿', 8, '3-3-1',
         '{"GK": "20000000-0000-0000-0000-0000000000a1", "ST": "20000000-0000-0000-0000-0000000000a2", "CB": null}',
         '{GK}', '{20000000-0000-0000-0000-0000000000a1,20000000-0000-0000-0000-0000000000a2}') ->> 'id', true);
select pg_temp.expect((current_setting('test.draft') <> '')::int, 1, '球員存草稿');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'official', '', 8, '3-3-1', '{}'), 'forbidden', '球員存正式陣容');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 8, '3-3-1',
                  '{"GK": "20000000-0000-0000-0000-0000000000b1"}'), 'invalid', '陣容放別隊的人');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 8, '3-3-1',
                  '{"GK": "20000000-0000-0000-0000-0000000000a1", "ST": "20000000-0000-0000-0000-0000000000a1"}'),
                  'invalid', '同一人放兩個位置');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 9, '3-3-1', '{}'), 'invalid', '賽制不是 8 或 11');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 8, '3-3-1', '{"GK": null}', '{ST}'), 'invalid',
                  '鎖定不存在的位置');
select pg_temp.must_fail($q$insert into public.lineups (team_id, owner_id, kind, size, formation)
                            values ('10000000-0000-0000-0000-00000000000a', auth.uid(), 'official', 8, '3-3-1')$q$, '球員直接寫入陣容表');
select pg_temp.must_fail($q$update public.lineups set kind = 'official'$q$, '球員直接把草稿改成正式');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', current_setting('test.draft')::uuid, 'official', '', 8, '3-3-1', '{}'),
                  'invalid', '草稿直接改成正式陣容');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', current_setting('test.draft')::uuid, 'draft', '改名', 8, '3-2-2', '{}'),
                  'ok', '改自己的草稿');

-- A 隊管理員：存正式陣容；看不到球員的草稿
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.official', public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'official', '週六先發', 8, '3-3-1',
         '{"GK": "20000000-0000-0000-0000-0000000000a1", "ST": "20000000-0000-0000-0000-0000000000a2"}') ->> 'id', true);
select pg_temp.expect((select count(*) from public.lineups), 1, '管理員只看到正式陣容（看不到別人的草稿）');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', current_setting('test.draft')::uuid, 'draft', 'x', 8, '3-3-1', '{}'),
                  'forbidden', '管理員改球員的草稿');
select pg_temp.st(public.delete_lineup(current_setting('test.draft')::uuid), 'forbidden', '管理員刪球員的草稿');

-- 球員看得到正式陣容＋自己的草稿，但不能改、不能刪、不能分享正式陣容
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.lineups), 2, '球員看到正式陣容＋自己的草稿');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', current_setting('test.official')::uuid, 'official', 'x', 8, '3-3-1', '{}'),
                  'forbidden', '球員改正式陣容');
select pg_temp.st(public.delete_lineup(current_setting('test.official')::uuid), 'forbidden', '球員刪正式陣容');
select pg_temp.st(public.set_lineup_share(current_setting('test.official')::uuid, true), 'forbidden', '球員分享正式陣容');

-- 別隊（只在 C 隊的人）：看不到、存不了 A 隊的陣容
select pg_temp.login('00000000-0000-0000-0000-000000000012');
select pg_temp.expect((select count(*) from public.lineups where team_id = '10000000-0000-0000-0000-00000000000a'), 0, '別隊看 A 隊的陣容');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 8, '3-3-1', '{}'), 'not_member', '別隊存 A 隊的陣容');
select pg_temp.st(public.set_lineup_share(current_setting('test.official')::uuid, true), 'forbidden', '別隊分享 A 隊的陣容');

-- 管理員分享正式陣容（預設不顯示名字）
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.tok', public.set_lineup_share(current_setting('test.official')::uuid, true) ->> 'token', true);
select pg_temp.expect(length(current_setting('test.tok')), 32, '分享碼 32 碼');
reset role;

-- 沒登入：用分享碼看得到背號和位置，看不到名字、球員 id、能力分數；也碰不到資料表和其他函式
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.st(public.get_shared_lineup(current_setting('test.tok')), 'ok', '沒登入用分享碼看陣容');
select pg_temp.expect((pg_temp.share_text() like '%球員A1%')::int, 0, '預設不顯示名字');
select pg_temp.expect((pg_temp.share_text() like '%20000000-%')::int, 0, '分享頁不帶球員 id');
select pg_temp.expect((pg_temp.share_text() like '%passing%' or pg_temp.share_text() like '%score%')::int, 0, '分享頁不帶能力分數');
select pg_temp.expect((pg_temp.share_text() like '%我的草稿%' or pg_temp.share_text() like '%owner%')::int, 0, '分享頁不帶草稿和是誰排的');
select pg_temp.st(public.get_shared_lineup('not-a-real-token-not-a-real-tok'), 'not_found', '亂打的分享碼');
select pg_temp.st(public.get_shared_lineup(null), 'not_found', '空的分享碼');
select pg_temp.must_fail('select * from public.lineups', '沒登入讀陣容表');
select pg_temp.must_fail($q$select public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 8, '3-3-1', '{}')$q$, '沒登入存陣容');
select pg_temp.must_fail($q$select public.set_lineup_share(current_setting('test.official')::uuid, false)$q$, '沒登入關分享');
select pg_temp.must_fail('select public.new_share_token()', '沒登入產生分享碼');
reset role;

-- 勾「顯示名字」才有名字；重發後舊連結失效；關掉分享後新連結也失效
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.set_lineup_share(current_setting('test.official')::uuid, true, true), 'ok', '改成顯示名字');
select pg_temp.expect((pg_temp.share_text() like '%球員A1%')::int, 1, '勾了顯示名字才看得到名字');
select set_config('test.old', current_setting('test.tok'), true);
select set_config('test.tok', public.set_lineup_share(current_setting('test.official')::uuid, true, false, true) ->> 'token', true);
select pg_temp.expect((current_setting('test.tok') <> current_setting('test.old'))::int, 1, '重發換了新的分享碼');
select pg_temp.st(public.get_shared_lineup(current_setting('test.old')), 'not_found', '重發後舊連結失效');
select pg_temp.st(public.get_shared_lineup(current_setting('test.tok')), 'ok', '重發後新連結可以看');
select pg_temp.st(public.set_lineup_share(current_setting('test.official')::uuid, false), 'ok', '關掉分享');
select pg_temp.st(public.get_shared_lineup(current_setting('test.tok')), 'not_found', '關掉分享後連結失效');
select pg_temp.must_fail('select public.lineup_problem(null, 8, null, null, null, null, null)', '登入的人直接呼叫內部檢查函式');

-- 球員分享自己的草稿；下載資料看得到自己的陣容；離隊後草稿連結失效
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select set_config('test.tok', public.set_lineup_share(current_setting('test.draft')::uuid, true) ->> 'token', true);
select pg_temp.st(public.get_shared_lineup(current_setting('test.tok')), 'ok', '分享自己的草稿');
select pg_temp.expect(jsonb_array_length(public.export_my_data() -> 'lineups'), 1, '下載資料包含自己存的陣容');
reset role;
delete from public.memberships where team_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.st(public.get_shared_lineup(current_setting('test.tok')), 'not_found', '草稿主人離隊後連結失效');

-- 刪帳號：自己的草稿一起刪，管理員的正式陣容留著
insert into public.memberships (team_id, user_id, role, player_id)
values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000012', 'player', null);
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000012');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'draft', '', 11, '4-3-3', '{}'), 'ok', '新隊友存草稿');
select pg_temp.st(public.delete_my_account(), 'ok', '新隊友刪帳號');
reset role;
select pg_temp.expect((select count(*) from public.lineups where owner_id is null and kind = 'draft'), 0, '刪帳號後沒有留下無主草稿');
select pg_temp.expect((select count(*) from public.lineups where kind = 'official' and team_id = '10000000-0000-0000-0000-00000000000a'), 1, '正式陣容還在');

-- ============================================================
-- v2.5 比賽列表＋出賽登記（F7）
-- ============================================================
-- 準備：A1 重新連回帳號 a（上面測離隊時刪掉了）；新隊友 13 連到新球員 A3（最後測刪帳號）
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000013', 'rls-13@example.test'),
                                         ('00000000-0000-0000-0000-000000000014', 'rls-14@example.test');   -- 只在 B 隊
insert into public.players (id, team_id, name) values
  ('20000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-00000000000a', '球員A3');
insert into public.memberships (team_id, user_id, role, player_id) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'player', '20000000-0000-0000-0000-0000000000a1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000013', 'player', '20000000-0000-0000-0000-0000000000a3'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000014', 'player', null);
grant execute on function pg_temp.st(jsonb, text, text), pg_temp.login(text) to authenticated;

set local role authenticated;
-- 建立比賽：只有球隊管理員
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', null, '對手隊', now() + interval '2 days'),
                  'forbidden', '球員建立比賽');
select pg_temp.must_fail($q$insert into public.matches (team_id, opponent, kickoff)
                          values ('10000000-0000-0000-0000-00000000000a', '偷建的', now())$q$, '球員直接寫比賽表');
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.match', public.save_match('10000000-0000-0000-0000-00000000000a', null, '對手隊',
         now() + interval '2 days', now() + interval '2 days' - interval '40 minutes', '操場', '白', 11) ->> 'id', true);
select pg_temp.expect((current_setting('test.match') <> '')::int, 1, '管理員建立比賽');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', null, '  ', now()), 'invalid', '比賽沒填對手');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', null, 'x', now(), now() + interval '1 hour'),
                  'invalid', '集合時間在開賽之後');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', null, 'x', now(), null, '', '', 9),
                  'invalid', '比賽賽制不是 8 或 11');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', null, 'x', now(), null, '', '', 11, '', 2, null),
                  'invalid', '比分只填一邊');
-- 已經開賽的比賽（測鎖定用）
select set_config('test.past', public.save_match('10000000-0000-0000-0000-00000000000a', null, '昨天的對手',
         now() - interval '1 day') ->> 'id', true);
select pg_temp.must_fail('select public.match_problem(null, null, null, null, null, null, null, null, null)',
                         '登入的人直接呼叫比賽檢查函式');

-- 出賽登記：球員登記自己；沒認領的人不行；不能幫隊友登記；不能直接寫表
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.matches), 2, '球員看得到本隊的比賽');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'in'), 'ok', '球員登記自己出席');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'maybe'), 'invalid', '出席狀態亂填');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'in', '', '20000000-0000-0000-0000-0000000000a2'),
                  'forbidden', '球員幫隊友登記');
select pg_temp.st(public.set_attendance(current_setting('test.past')::uuid, 'in'), 'closed', '開賽後球員改登記');
select pg_temp.must_fail($q$insert into public.attendance (match_id, player_id, team_id, status)
                          values (current_setting('test.match')::uuid, '20000000-0000-0000-0000-0000000000a2',
                                  '10000000-0000-0000-0000-00000000000a', 'in')$q$, '球員直接寫出席表');
select pg_temp.must_fail($q$update public.attendance set status = 'out'$q$, '球員直接改出席表');
select pg_temp.st(public.delete_match(current_setting('test.match')::uuid), 'forbidden', '球員刪比賽');
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'in'), 'not_linked', '還沒認領的隊員登記出席');

-- 球隊管理員：幫還沒註冊的隊友登記、開賽後也能更正
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'out', '出國', '20000000-0000-0000-0000-0000000000a2'),
                  'ok', '管理員幫隊友登記請假');
select pg_temp.st(public.set_attendance(current_setting('test.past')::uuid, 'in', '', '20000000-0000-0000-0000-0000000000a1'),
                  'ok', '管理員開賽後更正登記');
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect((select count(*) from public.attendance where match_id = current_setting('test.match')::uuid), 2,
                      '隊友看得到全隊的出席登記');

-- 別隊（只在 B 隊的人）：看不到、登記不了、建不了
select pg_temp.login('00000000-0000-0000-0000-000000000014');
select pg_temp.expect((select count(*) from public.matches where team_id = '10000000-0000-0000-0000-00000000000a'), 0, '別隊看 A 隊的比賽');
select pg_temp.expect((select count(*) from public.attendance where team_id = '10000000-0000-0000-0000-00000000000a'), 0, '別隊看 A 隊的出席');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'in', '', '20000000-0000-0000-0000-0000000000a1'),
                  'not_found', '別隊登記 A 隊的比賽');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', null, 'x', now()), 'not_member', '別隊建立 A 隊的比賽');
select pg_temp.st(public.delete_match(current_setting('test.match')::uuid), 'forbidden', '別隊刪 A 隊的比賽');
reset role;

-- 從聯賽賽程一鍵建立（還沒設定聯賽隊名 → 不行；設定後 → 對手是另一隊；同一場只建一次）
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.match_from_fixture('10000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1'),
                  'invalid', '沒設定聯賽隊名就從聯賽建立');
update public.teams set league_name = '甲' where id = '10000000-0000-0000-0000-00000000000a';
select set_config('test.fx', public.match_from_fixture('10000000-0000-0000-0000-00000000000a',
         '30000000-0000-0000-0000-0000000000a1') ->> 'id', true);
select pg_temp.expect((select count(*) from public.matches where id = current_setting('test.fx')::uuid and opponent = '乙'
                         and kickoff = timestamptz '2026-10-16 19:00+08'), 1, '從聯賽建立的對手和時間');
select pg_temp.expect((public.match_from_fixture('10000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1')
                         ->> 'id' = current_setting('test.fx'))::int, 1, '同一場聯賽只建一次');
select pg_temp.st(public.match_from_fixture('10000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000b1'),
                  'not_found', '從別隊的聯賽賽程建立');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.match_from_fixture('10000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-0000000000a1'),
                  'forbidden', '球員從聯賽建立比賽');

-- 陣容綁定比賽：只能排出席的人、賽制要一樣
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'official', '', 11, '4-3-3',
         '{"GK": "20000000-0000-0000-0000-0000000000a2"}', '{}', '{}', current_setting('test.match')::uuid),
         'invalid', '綁定比賽的陣容排了請假的人');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'official', '', 8, '3-3-1',
         '{"GK": "20000000-0000-0000-0000-0000000000a1"}', '{}', '{}', current_setting('test.match')::uuid),
         'invalid', '綁定比賽的陣容賽制不一樣');
select pg_temp.st(public.save_lineup('10000000-0000-0000-0000-0000000000b0', null, 'draft', '', 11, '4-3-3',
         '{}', '{}', '{}', current_setting('test.match')::uuid), 'not_member', '綁定比賽時隊伍不對');
select set_config('test.bound', public.save_lineup('10000000-0000-0000-0000-00000000000a', null, 'official', '對手隊先發', 11, '4-3-3',
         '{"GK": "20000000-0000-0000-0000-0000000000a1", "ST": null}', '{}', '{}', current_setting('test.match')::uuid) ->> 'id', true);
select pg_temp.expect((select count(*) from public.lineups where id = current_setting('test.bound')::uuid
                         and match_id = current_setting('test.match')::uuid), 1, '綁定比賽的陣容存好了');
select pg_temp.st(public.save_match('10000000-0000-0000-0000-00000000000a', current_setting('test.match')::uuid, '對手隊',
         now() + interval '2 days', null, '', '', 8), 'invalid', '有陣容綁定時改比賽賽制');
select set_config('test.tok', public.set_lineup_share(current_setting('test.bound')::uuid, true) ->> 'token', true);
reset role;
set local role anon;
select pg_temp.expect((public.get_shared_lineup(current_setting('test.tok')) -> 'match' ->> 'opponent' = '對手隊')::int, 1,
                      '分享頁帶綁定比賽的對手');
select pg_temp.must_fail('select * from public.matches', '沒登入讀比賽表');
select pg_temp.must_fail('select * from public.attendance', '沒登入讀出席表');
select pg_temp.must_fail($q$select public.set_attendance(current_setting('test.match')::uuid, 'in')$q$, '沒登入登記出席');
reset role;

-- 下載資料有出席紀錄；刪帳號後出席紀錄一起刪
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from jsonb_array_elements(public.export_my_data() -> 'teams') t
                        cross join jsonb_array_elements(t -> 'attendance') a), 2, '下載資料包含自己的出席紀錄（自己登記＋管理員更正）');
select pg_temp.login('00000000-0000-0000-0000-000000000013');
select pg_temp.st(public.set_attendance(current_setting('test.match')::uuid, 'in'), 'ok', '新隊友登記出席');
select pg_temp.st(public.delete_my_account(), 'ok', '新隊友刪帳號');
reset role;
select pg_temp.expect((select count(*) from public.attendance where player_id = '20000000-0000-0000-0000-0000000000a3'), 0,
                      '刪帳號後出席紀錄一起刪');

-- 刪比賽：出席紀錄跟著刪，綁定的陣容留著、變回不綁定
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.delete_match(current_setting('test.match')::uuid), 'ok', '管理員刪比賽');
reset role;
select pg_temp.expect((select count(*) from public.attendance where match_id = current_setting('test.match')::uuid), 0,
                      '刪比賽後出席紀錄一起刪');
select pg_temp.expect((select count(*) from public.lineups where id = current_setting('test.bound')::uuid and match_id is null), 1,
                      '刪比賽後陣容變回不綁定');

-- ============================================================
-- v2.6 隊伍聊天室（F6）
-- ============================================================
-- 準備：新隊友 15（最後測刪帳號）
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000015', 'rls-15@example.test');
insert into public.memberships (team_id, user_id, role, player_id)
values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000015', 'player', null);

set local role authenticated;
-- 球員：發一般貼文、回覆、編輯自己的；不能發筆記／戰術、不能置頂、不能附草稿、不能直接寫表
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select set_config('test.msg', public.post_message('10000000-0000-0000-0000-00000000000a', '週六誰要去練球？') ->> 'id', true);
select pg_temp.expect((current_setting('test.msg') <> '')::int, 1, '球員發主貼文');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '偷發戰術', 'tactic'), 'forbidden', '球員發戰術');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '偷發筆記', 'note'), 'forbidden', '球員發筆記');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '   '), 'invalid', '發空白訊息');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', repeat('長', 2001)), 'invalid', '訊息超過 2000 字');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '看我的草稿', 'general', null,
                  current_setting('test.draft')::uuid), 'invalid', '附草稿陣容');
select pg_temp.must_fail($q$insert into public.messages (team_id, author_id, body)
                          values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '偷寫')$q$,
                         '球員直接寫訊息表');
select pg_temp.must_fail($q$update public.messages set body = '偷改'$q$, '球員直接改訊息表');
select pg_temp.st(public.set_pinned(current_setting('test.msg')::uuid, true), 'forbidden', '球員置頂');
select set_config('test.reply', public.post_message('10000000-0000-0000-0000-00000000000a', '我可以', 'general',
                  current_setting('test.msg')::uuid) ->> 'id', true);
select pg_temp.expect((current_setting('test.reply') <> '')::int, 1, '球員回覆');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '回覆的回覆', 'general',
                  current_setting('test.reply')::uuid), 'invalid', '回覆回覆');
select pg_temp.st(public.edit_message(current_setting('test.msg')::uuid, '週六下午誰要去練球？'), 'ok', '作者編輯自己的訊息');
select pg_temp.expect((select count(*) from public.messages where id = current_setting('test.msg')::uuid
                         and edited_at is not null and body = '週六下午誰要去練球？'), 1, '編輯後標記已編輯');
select pg_temp.st(public.mark_chat_read('10000000-0000-0000-0000-00000000000a'), 'ok', '標記已讀');
select pg_temp.expect((select count(*) from public.chat_reads), 1, '看得到自己讀到哪裡');
select pg_temp.must_fail($q$insert into public.chat_reads (team_id, user_id)
                          values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a')$q$,
                         '直接寫已讀表');
select pg_temp.must_fail('select public.message_problem(null)', '登入的人直接呼叫訊息檢查函式');

-- 隊友：看得到全隊訊息，但不能改、不能刪別人的；看不到別人讀到哪裡
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect((select count(*) from public.messages where team_id = '10000000-0000-0000-0000-00000000000a'), 2,
                      '隊友看得到全隊訊息');
select pg_temp.st(public.edit_message(current_setting('test.msg')::uuid, '亂改'), 'forbidden', '編輯別人的訊息');
select pg_temp.st(public.delete_message(current_setting('test.msg')::uuid), 'forbidden', '球員刪別人的訊息');
select pg_temp.expect((select count(*) from public.chat_reads), 0, '看別人讀到哪裡');
-- c 在 B 隊是管理員：不能附 A 隊的陣容
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000b', 'B 隊戰術', 'tactic', null,
                  current_setting('test.bound')::uuid), 'invalid', '附別隊的陣容');

-- 球隊管理員：發戰術附正式陣容、置頂、刪任何訊息、不能編輯別人的
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.tac', public.post_message('10000000-0000-0000-0000-00000000000a', '週六先發這樣排', 'tactic', null,
                  current_setting('test.bound')::uuid) ->> 'id', true);
select pg_temp.expect((current_setting('test.tac') <> '')::int, 1, '管理員發戰術附正式陣容');
select pg_temp.st(public.set_pinned(current_setting('test.tac')::uuid, true), 'ok', '管理員置頂');
select pg_temp.st(public.set_pinned(current_setting('test.reply')::uuid, true), 'invalid', '置頂回覆');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '回覆不能有類型', 'note',
                  current_setting('test.msg')::uuid), 'invalid', '回覆有類型');
select pg_temp.st(public.edit_message(current_setting('test.msg')::uuid, '管理員改字'), 'forbidden', '管理員編輯別人的訊息');
select pg_temp.st(public.delete_message(current_setting('test.reply')::uuid), 'ok', '管理員刪任何訊息');
select pg_temp.expect((select count(*) from public.messages where id = current_setting('test.reply')::uuid
                         and body = '' and deleted_at is not null), 1, '刪除後內容清空');
select pg_temp.st(public.edit_message(current_setting('test.reply')::uuid, '復活'), 'not_found', '編輯已刪除的訊息');
-- 置頂最多 5 則
select pg_temp.expect((select count(*) from generate_series(1, 4) g
                        where public.set_pinned((public.post_message('10000000-0000-0000-0000-00000000000a',
                                                  '公告 ' || g, 'note') ->> 'id')::uuid, true) ->> 'status' = 'ok'), 4,
                      '再置頂 4 則');
select pg_temp.st(public.set_pinned((public.post_message('10000000-0000-0000-0000-00000000000a', '第 6 則', 'note')
                  ->> 'id')::uuid, true), 'invalid', '置頂超過 5 則');
select pg_temp.st(public.set_pinned(current_setting('test.tac')::uuid, false), 'ok', '取消置頂');
select pg_temp.expect((select count(*) from public.messages where pinned_at is not null
                         and team_id = '10000000-0000-0000-0000-00000000000a'), 4, '取消後剩 4 則置頂');

-- Discord：只有管理員設定；網址怎樣都讀不到；新主貼文排進通知、回覆不會
select pg_temp.st(public.set_chat_discord('10000000-0000-0000-0000-00000000000a', 'https://evil.example/api/webhooks/1/x'),
                  'invalid', '亂填 Discord 網址');
select pg_temp.st(public.set_chat_discord('10000000-0000-0000-0000-00000000000a',
                  'https://discord.com/api/webhooks/123456789012345678/rls-test-token-abcdefghijklmnop'), 'ok', '管理員設定 Discord');
select pg_temp.expect(((public.get_chat_discord('10000000-0000-0000-0000-00000000000a') ->> 'configured')::boolean)::int, 1,
                      '管理員看得到已設定 Discord');
select pg_temp.expect((public.get_chat_discord('10000000-0000-0000-0000-00000000000a')::text like '%webhooks%')::int, 0,
                      '設定 Discord 不回傳網址');
select pg_temp.must_fail('select * from public.chat_discord', '管理員讀 Discord 網址');
select pg_temp.must_fail('select public.notify_discord()', '登入的人直接呼叫 Discord 觸發器');
select set_config('test.dc', public.post_message('10000000-0000-0000-0000-00000000000a', '明天集合 6 點', 'note') ->> 'id', true);
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '收到', 'general',
                  current_setting('test.dc')::uuid), 'ok', '回覆有 Discord 的隊伍');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.set_chat_discord('10000000-0000-0000-0000-00000000000a', ''), 'forbidden', '球員關掉 Discord');
select pg_temp.st(public.get_chat_discord('10000000-0000-0000-0000-00000000000a'), 'forbidden', '球員查 Discord 設定');
reset role;
select pg_temp.expect((select count(*) from net.http_request_queue
                        where url = 'https://discord.com/api/webhooks/123456789012345678/rls-test-token-abcdefghijklmnop'), 1,
                      '新主貼文排進 Discord 通知、回覆不會');

-- 別隊、沒登入：看不到、發不了、刪不了
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000014');
select pg_temp.expect((select count(*) from public.messages where team_id = '10000000-0000-0000-0000-00000000000a'), 0,
                      '別隊看 A 隊的訊息');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '亂入'), 'not_member', '別隊在 A 隊發文');
select pg_temp.st(public.delete_message(current_setting('test.msg')::uuid), 'not_found', '別隊刪 A 隊的訊息');
select pg_temp.st(public.set_chat_discord('10000000-0000-0000-0000-00000000000a', ''), 'not_member', '別隊改 A 隊的 Discord');
reset role;
set local role anon;
select pg_temp.must_fail('select * from public.messages', '沒登入讀訊息表');
select pg_temp.must_fail('select * from public.chat_reads', '沒登入讀已讀表');
select pg_temp.must_fail($q$select public.post_message('10000000-0000-0000-0000-00000000000a', 'x')$q$, '沒登入發文');
reset role;

-- 洗版：1 分鐘內最多 10 則；下載資料有自己的訊息；刪帳號後訊息清空；作者刪自己的之後不能再回覆
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000015');
select pg_temp.expect((select count(*) from generate_series(1, 10) g
                        where public.post_message('10000000-0000-0000-0000-00000000000a', '洗版 ' || g) ->> 'status' = 'ok'), 10,
                      '1 分鐘內發 10 則');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '第 11 則'), 'too_fast', '1 分鐘內發太多則');
select pg_temp.st(public.delete_my_account(), 'ok', '發過訊息的隊友刪帳號');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect(jsonb_array_length(public.export_my_data() -> 'chat_messages'), 1,
                      '下載資料包含自己的聊天訊息（被刪掉的回覆不算）');
select pg_temp.st(public.delete_message(current_setting('test.msg')::uuid), 'ok', '作者刪自己的訊息');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-00000000000a', '還有人嗎', 'general',
                  current_setting('test.msg')::uuid), 'invalid', '回覆已刪除的訊息');
reset role;
select pg_temp.expect((select count(*) from public.messages where body like '洗版%'), 0, '刪帳號後訊息清空');
select pg_temp.expect((select count(*) from public.messages where author_id = '00000000-0000-0000-0000-000000000015'), 0,
                      '刪帳號後訊息沒有作者');

-- ============================================================
-- v2.6.1 名單管理（add_player、edit_player）
-- ============================================================
set local role authenticated;
-- 球員：不能新增、不能改別人（也不能改自己）的姓名／背號／隊長
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '偷加的人'), 'forbidden', '球員新增球員');
select pg_temp.st(public.edit_player('20000000-0000-0000-0000-0000000000a1', '我自己', '10', 'C'), 'forbidden', '球員改自己的背號和隊長');
select pg_temp.must_fail('select public.roster_problem(null, null, null, null, null, null, null, null)', '登入的人直接呼叫名單檢查函式');

-- 球隊管理員：新增、改名、背號、隊長；擋重複
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.np', public.add_player('10000000-0000-0000-0000-00000000000a', '  新球員甲  ', '07', 'C') ->> 'id', true);
select pg_temp.expect((select count(*) from public.players where id = current_setting('test.np')::uuid
                         and name = '新球員甲' and jersey_number = '7' and badge = 'C'), 1, '管理員新增球員（背號 07 存成 7）');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '新球員甲'), 'taken', '新增重複的名字');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '新球員乙', '7'), 'taken', '新增重複的背號');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '新球員乙', null, 'C'), 'taken', '新增第二位隊長');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '新球員乙', '十號'), 'invalid', '背號不是數字');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '新球員乙', null, 'X'), 'invalid', '亂填隊長標記');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '   '), 'invalid', '新增空白名字');
select set_config('test.np2', public.add_player('10000000-0000-0000-0000-00000000000a', '新球員乙', '', 'VC') ->> 'id', true);
select pg_temp.expect((select count(*) from public.players where id = current_setting('test.np2')::uuid
                         and jersey_number is null and badge = 'VC'), 1, '背號空白 = 還沒決定、新增副隊長');
select pg_temp.st(public.edit_player(current_setting('test.np2')::uuid, '新球員乙', '7', 'VC'), 'taken', '改成別人的背號');
select pg_temp.st(public.edit_player(current_setting('test.np2')::uuid, '新球員乙', null, 'C'), 'taken', '改成第二位隊長');
-- 隊長交接：先拿掉原本的，再給新的
select pg_temp.st(public.edit_player(current_setting('test.np')::uuid, '新球員甲', '7', null), 'ok', '拿掉隊長');
select pg_temp.st(public.edit_player(current_setting('test.np2')::uuid, '新球員乙', '10', 'C'), 'ok', '交接隊長、改背號');
select pg_temp.st(public.edit_player(current_setting('test.np2')::uuid, '新球員乙', '10', 'C'), 'ok', '沒改東西再存一次');
-- 已經連到帳號的球員也能改（姓名、背號、隊長）；同一個人可以是隊長也是球隊管理員（兩個欄位互不相干）
select pg_temp.st(public.edit_player('20000000-0000-0000-0000-0000000000a1', '球員A1改名', '99', 'VC'), 'ok', '改已連帳號的球員');
reset role;
update public.memberships set role = 'coach'
 where team_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.expect((select count(*) from public.players p join public.memberships m on m.player_id = p.id
                        where p.id = '20000000-0000-0000-0000-0000000000a1' and p.badge = 'VC' and m.role = 'coach'), 1,
                      '副隊長同時是球隊管理員');
update public.memberships set role = 'player'
 where team_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
-- 舊資料本來就重複時（v1 匯入）：只改名字不會被擋
update public.players set jersey_number = '99' where id = current_setting('test.np')::uuid;
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.edit_player(current_setting('test.np')::uuid, '新球員甲改名', '99', null), 'ok', '舊資料背號重複、只改名字');

-- 別隊：不能新增、改不到（連有沒有這個人都不知道）；c 在 B 隊是管理員也一樣
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '亂入'), 'forbidden', 'A 隊球員（B 隊管理員）新增 A 隊球員');
select pg_temp.st(public.edit_player('20000000-0000-0000-0000-0000000000b1', '球員B1', '5', null), 'ok', 'B 隊管理員改 B 隊球員');
select pg_temp.login('00000000-0000-0000-0000-000000000014');
select pg_temp.st(public.edit_player(current_setting('test.np')::uuid, '亂改', null, null), 'not_found', '別隊改 A 隊球員');
select pg_temp.st(public.add_player('10000000-0000-0000-0000-00000000000a', '亂入'), 'forbidden', '別隊新增 A 隊球員');
reset role;
set local role anon;
select pg_temp.must_fail($q$select public.add_player('10000000-0000-0000-0000-00000000000a', 'x')$q$, '沒登入新增球員');
select pg_temp.must_fail($q$select public.edit_player('20000000-0000-0000-0000-0000000000a1', 'x')$q$, '沒登入改球員');
reset role;

-- ============================================================
-- v2.7 練習行事曆與出席（practices、practice_attendance）
-- ============================================================
-- 準備：隊友 16 連到新球員 A4（最後測刪帳號）
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000016', 'rls-16@example.test');
insert into public.players (id, team_id, name) values
  ('20000000-0000-0000-0000-0000000000a4', '10000000-0000-0000-0000-00000000000a', '球員A4');
insert into public.memberships (team_id, user_id, role, player_id) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000016', 'player', '20000000-0000-0000-0000-0000000000a4');
create function pg_temp.queued() returns bigint language sql as $$ select count(*) from net.http_request_queue $$;
create function pg_temp.notes() returns bigint language sql as $$
  select count(*) from public.messages where team_id = '10000000-0000-0000-0000-00000000000a' and body like '練習通知%' $$;

set local role authenticated;
-- 球員：不能建立、不能直接寫表
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days 2 hours'),
                  'forbidden', '球員建立練習');
select pg_temp.st(public.save_practices('10000000-0000-0000-0000-00000000000a', '[{"starts_at": "2026-12-01T19:00:00+08:00", "ends_at": "2026-12-01T21:00:00+08:00"}]'),
                  'forbidden', '球員一次建立一批練習');
select pg_temp.must_fail($q$insert into public.practices (team_id, starts_at, ends_at)
                          values ('10000000-0000-0000-0000-00000000000a', now(), now() + interval '1 hour')$q$, '球員直接寫練習表');
select pg_temp.must_fail('select public.practice_problem(null, null, null, null, null, null, null)', '登入的人直接呼叫練習檢查函式');
select pg_temp.must_fail('select public.attendance_who(null, null, null, null, null, null, null)', '登入的人直接呼叫出席規則');
select pg_temp.must_fail($q$select public.practice_announce('10000000-0000-0000-0000-00000000000a', 'x', true, true)$q$, '登入的人直接呼叫練習通知');

-- 球隊管理員：新增、檢查內容
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select set_config('test.pr', public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days',
         now() + interval '2 days 2 hours', now() + interval '2 days' - interval '20 minutes', '  操場  ', '', '傳接球、帶水',
         '') ->> 'id', true);
select pg_temp.expect((select count(*) from public.practices where id = current_setting('test.pr')::uuid
                         and location = '操場' and series_id is null), 1, '管理員新增一次練習');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days'),
                  'invalid', '結束時間沒有在開始之後');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days 9 hours'),
                  'invalid', '練習超過 8 小時');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days 2 hours',
                  now() + interval '3 days'), 'invalid', '集合時間在開始之後');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '5 years', now() + interval '5 years 2 hours'),
                  'invalid', '年份打錯（太久以後）');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days 2 hours',
                  null, '', repeat('長', 21)), 'invalid', '標題超過 20 字');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', current_setting('test.pr')::uuid, now() + interval '2 days',
                  now() + interval '2 days 3 hours', null, '室內'), 'ok', '管理員改練習');
select pg_temp.expect((select count(*) from public.practices where id = current_setting('test.pr')::uuid and location = '室內'), 1,
                      '改完地點變了');
-- 已經開始的練習（測鎖定用）
select set_config('test.prpast', public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() - interval '1 hour',
         now() + interval '1 hour') ->> 'id', true);

-- 一次建立一批：固定練習共用 series_id；有一筆不對就整批不建立，並告訴是第幾筆
select set_config('test.series', public.save_practices('10000000-0000-0000-0000-00000000000a', jsonb_build_array(
    jsonb_build_object('starts_at', now() + interval '7 days', 'ends_at', now() + interval '7 days 2 hours', 'location', '操場'),
    jsonb_build_object('starts_at', now() + interval '9 days', 'ends_at', now() + interval '9 days 2 hours', 'location', '操場'),
    jsonb_build_object('starts_at', now() + interval '14 days', 'ends_at', now() + interval '14 days 2 hours', 'location', '操場')
  ), true) ->> 'series_id', true);
select pg_temp.expect((select count(*) from public.practices where series_id = current_setting('test.series')::uuid), 3,
                      '固定練習展開成 3 筆、同一個系列');
select pg_temp.expect((select count(*) from public.practices where team_id = '10000000-0000-0000-0000-00000000000a'), 5, '目前 A 隊的練習數');
select pg_temp.expect((public.save_practices('10000000-0000-0000-0000-00000000000a', jsonb_build_array(
    jsonb_build_object('starts_at', now() + interval '20 days', 'ends_at', now() + interval '20 days 2 hours'),
    jsonb_build_object('starts_at', now() + interval '21 days', 'ends_at', now() + interval '21 days' - interval '1 hour')
  )) ->> 'row')::bigint, 2, '整批裡第 2 筆不對，回傳第 2 筆');
select pg_temp.st(public.save_practices('10000000-0000-0000-0000-00000000000a', '[{"starts_at": "下週二晚上", "ends_at": "2026-12-01T21:00:00+08:00"}]'),
                  'invalid', '時間看不懂');
select pg_temp.st(public.save_practices('10000000-0000-0000-0000-00000000000a', '[]'), 'invalid', '空的一批');
select pg_temp.st(public.save_practices('10000000-0000-0000-0000-00000000000a', (select jsonb_agg(jsonb_build_object(
                    'starts_at', now() + (g || ' days')::interval, 'ends_at', now() + (g || ' days')::interval + interval '1 hour'))
                    from generate_series(1, 61) g)), 'invalid', '一次超過 60 筆');
select pg_temp.expect((select count(*) from public.practices where team_id = '10000000-0000-0000-0000-00000000000a'), 5, '失敗的批次一筆都沒有建立');

-- 通知：聊天室、Discord 各自決定（A 隊在聊天室測試裡已經設定了 Discord）
reset role;
select set_config('test.q0', pg_temp.queued()::text, true);
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', current_setting('test.pr')::uuid, now() + interval '2 days',
                  now() + interval '2 days 3 hours', null, '室內', '', '', '', '練習通知：只發聊天室', true, false), 'ok', '只發聊天室');
reset role;
select pg_temp.expect(pg_temp.notes(), 1, '只發聊天室：多一則筆記');
select pg_temp.expect(pg_temp.queued() - current_setting('test.q0')::bigint, 0, '只發聊天室：沒有推 Discord');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', current_setting('test.pr')::uuid, now() + interval '2 days',
                  now() + interval '2 days 3 hours', null, '室內', '', '', '', '練習通知：只推 Discord', false, true), 'ok', '只推 Discord');
reset role;
select pg_temp.expect(pg_temp.notes(), 1, '只推 Discord：聊天室沒有多');
select pg_temp.expect(pg_temp.queued() - current_setting('test.q0')::bigint, 1, '只推 Discord：排進一則');
select pg_temp.expect((select count(*) from net.http_request_queue
                        where convert_from(body, 'utf8') like '%/practice%' and convert_from(body, 'utf8') like '%只推 Discord%'), 1,
                      'Discord 訊息連到練習頁');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.save_practices('10000000-0000-0000-0000-00000000000a', jsonb_build_array(
    jsonb_build_object('starts_at', now() + interval '30 days', 'ends_at', now() + interval '30 days 2 hours')),
    false, '練習通知：兩個都要', true, true), 'ok', '兩個都勾');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', current_setting('test.pr')::uuid, now() + interval '2 days',
                  now() + interval '2 days 3 hours', null, '室內', '', '', '', '   ', true, false), 'invalid', '勾了通知但沒寫內容');
reset role;
-- 一般貼文照樣會推（d 在這個交易裡已經發太多則，直接寫表模擬另一則主貼文；觸發器一樣會跑）
insert into public.messages (team_id, author_id, kind, body)
values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'general', '一般貼文照樣會推');
select pg_temp.expect(pg_temp.notes(), 2, '兩個都勾：聊天室多一則');
select pg_temp.expect(pg_temp.queued() - current_setting('test.q0')::bigint, 3, '兩個都勾推一則、之後的一般貼文也照樣推');

-- 出席：球員登記自己；開始後鎖住；不能幫隊友；沒認領不行；不能直接寫表
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.practices), 6, '球員看得到本隊的練習');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'in', '會晚到'), 'ok', '球員登記練習出席');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'maybe'), 'invalid', '練習出席亂填');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'in', repeat('字', 41)), 'invalid', '備註超過 40 字');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'in', '', '20000000-0000-0000-0000-0000000000a2'),
                  'forbidden', '球員幫隊友登記練習');
select pg_temp.st(public.set_practice_attendance(current_setting('test.prpast')::uuid, 'out'), 'closed', '練習開始後球員改登記');
select pg_temp.expect((public.set_practice_attendance(current_setting('test.prpast')::uuid, 'out') ->> 'detail' like '練習%')::int, 1,
                      '鎖住時說明是練習');
select pg_temp.must_fail($q$insert into public.practice_attendance (practice_id, player_id, team_id, status)
                          values (current_setting('test.pr')::uuid, '20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', 'in')$q$,
                         '球員直接寫練習出席表');
select pg_temp.must_fail($q$update public.practice_attendance set status = 'out'$q$, '球員直接改練習出席表');
select pg_temp.st(public.delete_practice(current_setting('test.pr')::uuid), 'forbidden', '球員刪練習');
select pg_temp.expect(jsonb_array_length((select t -> 'practice_attendance' from jsonb_array_elements(public.export_my_data() -> 'teams') t
                                           where t -> 'team' ->> 'id' = '10000000-0000-0000-0000-00000000000a')), 1, '下載資料包含練習出席');
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'in'), 'not_linked', '還沒認領的隊員登記練習');

-- 球隊管理員：開始後也能幫隊友登記、更正；清掉回到還沒回覆
select pg_temp.login('00000000-0000-0000-0000-00000000000d');
select pg_temp.st(public.set_practice_attendance(current_setting('test.prpast')::uuid, 'out', '受傷', '20000000-0000-0000-0000-0000000000a2'),
                  'ok', '開始後管理員幫隊友登記');
select pg_temp.st(public.set_practice_attendance(current_setting('test.prpast')::uuid, null, '', '20000000-0000-0000-0000-0000000000a2'),
                  'ok', '管理員清掉登記');
select pg_temp.expect((select count(*) from public.practice_attendance where practice_id = current_setting('test.prpast')::uuid), 0,
                      '清掉後沒有紀錄');

-- 刪除：一次，或系列「從這次開始之後」；之前的和出席留著
select set_config('test.s1', (select id::text from public.practices where series_id = current_setting('test.series')::uuid
                                order by starts_at limit 1), true);
select set_config('test.s2', (select id::text from public.practices where series_id = current_setting('test.series')::uuid
                                order by starts_at offset 1 limit 1), true);
select pg_temp.st(public.set_practice_attendance(current_setting('test.s1')::uuid, 'in', '', '20000000-0000-0000-0000-0000000000a2'),
                  'ok', '系列第一次的出席');
select pg_temp.expect((public.delete_practice(current_setting('test.s2')::uuid, true) ->> 'deleted')::bigint, 2,
                      '刪掉系列第二次之後的（2 筆）');
select pg_temp.expect((select count(*) from public.practices where series_id = current_setting('test.series')::uuid), 1,
                      '系列第一次留著');
select pg_temp.expect((select count(*) from public.practice_attendance where practice_id = current_setting('test.s1')::uuid), 1,
                      '系列第一次的出席留著');

-- 網站管理員（不在 A 隊）也能管理
select pg_temp.login('00000000-0000-0000-0000-00000000000f');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '40 days', now() + interval '40 days 2 hours'),
                  'ok', '網站管理員新增練習');

-- 別隊：看不到、建不了、登記不了、刪不了；c 在 B 隊是管理員也一樣不能動 A 隊
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days 2 hours'),
                  'forbidden', 'A 隊球員（B 隊管理員）建立 A 隊練習');
select pg_temp.login('00000000-0000-0000-0000-000000000014');
select pg_temp.expect((select count(*) from public.practices where team_id = '10000000-0000-0000-0000-00000000000a'), 0, '別隊看 A 隊的練習');
select pg_temp.expect((select count(*) from public.practice_attendance where team_id = '10000000-0000-0000-0000-00000000000a'), 0, '別隊看 A 隊的練習出席');
select pg_temp.st(public.save_practice('10000000-0000-0000-0000-00000000000a', null, now() + interval '2 days', now() + interval '2 days 2 hours'),
                  'not_member', '別隊建立 A 隊練習');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'in'), 'not_found', '別隊登記 A 隊練習');
select pg_temp.st(public.delete_practice(current_setting('test.pr')::uuid), 'not_found', '別隊刪 A 隊練習');
reset role;
set local role anon;
select pg_temp.must_fail('select * from public.practices', '沒登入讀練習表');
select pg_temp.must_fail('select * from public.practice_attendance', '沒登入讀練習出席表');
select pg_temp.must_fail($q$select public.save_practice('10000000-0000-0000-0000-00000000000a')$q$, '沒登入建立練習');
reset role;

-- 刪帳號：練習出席跟著刪
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000016');
select pg_temp.st(public.set_practice_attendance(current_setting('test.pr')::uuid, 'in'), 'ok', '隊友 16 登記練習');
select pg_temp.st(public.delete_my_account(), 'ok', '登記過練習的隊友刪帳號');
reset role;
select pg_temp.expect((select count(*) from public.practice_attendance where player_id = '20000000-0000-0000-0000-0000000000a4'), 0,
                      '刪帳號後練習出席不見');

-- ============ v2.8 賽季：開新賽季、舊賽季唯讀、進步資料 ============
-- 21 = S 隊球隊管理員（沒連名單）、22 = S 隊球員（連到 s1）、23 = 外人
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000021', 'rls-21@example.test'),
  ('00000000-0000-0000-0000-000000000022', 'rls-22@example.test'),
  ('00000000-0000-0000-0000-000000000023', 'rls-23@example.test');
insert into public.teams (id, name, season) values ('10000000-0000-0000-0000-000000000051', 'S 隊', '2026 秋');
insert into public.players (id, team_id, name, jersey_number, badge) values
  ('20000000-0000-0000-0000-000000000051', '10000000-0000-0000-0000-000000000051', '球員S1', '7', null),
  ('20000000-0000-0000-0000-000000000052', '10000000-0000-0000-0000-000000000051', '球員S2', '9', 'C');
insert into public.memberships (team_id, user_id, role, player_id) values
  ('10000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000021', 'coach', null),
  ('10000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-000000000022', 'player', '20000000-0000-0000-0000-000000000051');
insert into public.ability_ratings (team_id, player_id, scores, submitted_at) values
  ('10000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000051', '{"pace": 2}', now() - interval '60 days'),
  ('10000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000051', '{"pace": 3}', now() - interval '30 days');
select set_config('test.s1code', (select code from public.teams where id = '10000000-0000-0000-0000-000000000051'), true);

set local role authenticated;
-- 誰能開新賽季
select pg_temp.login('00000000-0000-0000-0000-000000000022');
select pg_temp.st(public.start_new_season('10000000-0000-0000-0000-000000000051', '2027 春'), 'forbidden', '球員開新賽季');
select pg_temp.login('00000000-0000-0000-0000-000000000023');
select pg_temp.st(public.start_new_season('10000000-0000-0000-0000-000000000051', '2027 春'), 'not_found', '外人開新賽季');
select pg_temp.login('00000000-0000-0000-0000-000000000021');
select pg_temp.st(public.start_new_season('10000000-0000-0000-0000-000000000051', '2026 秋'), 'invalid', '新賽季跟這一季同名');
select pg_temp.st(public.start_new_season('10000000-0000-0000-0000-000000000051', '  '), 'invalid', '新賽季沒有名稱');
-- 開新賽季：背號不帶、隊長標記帶，發聊天室通知
select pg_temp.st(j, 'ok', '球隊管理員開新賽季'), set_config('test.s2', j ->> 'team_id', true)
  from (select public.start_new_season('10000000-0000-0000-0000-000000000051', '2027 春', null, false, true,
                                       '新賽季開始了，請重填能力表', false) j) x;
select pg_temp.st(public.start_new_season('10000000-0000-0000-0000-000000000051', '2027 秋'), 'archived', '舊賽季再開一次新賽季');
reset role;
select pg_temp.expect((select count(*) from public.teams where id = '10000000-0000-0000-0000-000000000051' and archived_at is not null), 1, '舊賽季封存');
select pg_temp.expect((select count(*) from public.teams t, public.teams o
                        where t.id = current_setting('test.s2')::uuid and o.id = '10000000-0000-0000-0000-000000000051'
                          and t.lineage_id = o.lineage_id and t.prev_team_id = o.id and t.season = '2027 春'
                          and t.code <> o.code), 1, '新賽季同一個系列、新的 Team ID');
select pg_temp.expect((select count(*) from public.players where team_id = current_setting('test.s2')::uuid), 2, '名單帶過去');
select pg_temp.expect((select count(*) from public.players where team_id = current_setting('test.s2')::uuid
                        and prev_player_id = '20000000-0000-0000-0000-000000000052' and jersey_number is null and badge = 'C'), 1,
                      '背號不帶、隊長標記帶');
select pg_temp.expect((select count(*) from public.memberships m join public.players p on p.id = m.player_id
                        where m.team_id = current_setting('test.s2')::uuid and m.user_id = '00000000-0000-0000-0000-000000000022'
                          and p.prev_player_id = '20000000-0000-0000-0000-000000000051'), 1, '帳號帶過去、連到新的自己');
select pg_temp.expect((select count(*) from public.memberships where team_id = current_setting('test.s2')::uuid
                        and user_id = '00000000-0000-0000-0000-000000000021' and role = 'coach'), 1, '球隊管理員身分帶過去');
select pg_temp.expect((select count(*) from public.ability_ratings where team_id = current_setting('test.s2')::uuid), 0, '能力表不複製');
select pg_temp.expect((select count(*) from public.messages where team_id = current_setting('test.s2')::uuid and kind = 'note'), 1, '新賽季聊天室有通知');
select set_config('test.n51', (select id::text from public.players where prev_player_id = '20000000-0000-0000-0000-000000000051'), true);
select set_config('test.n52', (select id::text from public.players where prev_player_id = '20000000-0000-0000-0000-000000000052'), true);
-- 給後面測試用的舊賽季練習（用管理者身分，封存後也建得進去 → 證明守門員只擋登入的人）
set local app.allow_archived = 'on';
insert into public.practices (id, team_id, starts_at, ends_at) values
  ('60000000-0000-0000-0000-000000000051', '10000000-0000-0000-0000-000000000051', now() + interval '5 days', now() + interval '5 days 2 hours');
set local app.allow_archived = 'off';

set local role authenticated;
-- 舊賽季唯讀：球員、球隊管理員都改不了
select pg_temp.login('00000000-0000-0000-0000-000000000022');
select pg_temp.must_fail($q$select public.submit_self_rating('10000000-0000-0000-0000-000000000051', '{"pace": 4}')$q$, '舊賽季填能力表');
select pg_temp.must_fail($q$select public.set_practice_attendance('60000000-0000-0000-0000-000000000051', 'in')$q$, '舊賽季登記練習');
select pg_temp.must_fail($q$select public.post_message('10000000-0000-0000-0000-000000000051', '還在嗎')$q$, '舊賽季聊天室發文');
select pg_temp.must_fail($q$update public.players set nickname = '改' where id = '20000000-0000-0000-0000-000000000051'$q$, '舊賽季改自己的介紹');
select pg_temp.st(public.mark_chat_read('10000000-0000-0000-0000-000000000051'), 'ok', '舊賽季看聊天室（記錄讀到哪裡）');
select pg_temp.st(public.submit_self_rating(current_setting('test.s2')::uuid, '{"pace": 4}'), 'ok', '新賽季填能力表');
select pg_temp.login('00000000-0000-0000-0000-000000000021');
select pg_temp.must_fail($q$select public.save_practice('10000000-0000-0000-0000-000000000051', null, now() + interval '1 day', now() + interval '1 day 2 hours')$q$, '舊賽季新增練習');
select pg_temp.must_fail($q$select public.save_match('10000000-0000-0000-0000-000000000051', null, '對手', now() + interval '1 day')$q$, '舊賽季新增比賽');
select pg_temp.must_fail($q$select public.delete_practice('60000000-0000-0000-0000-000000000051')$q$, '舊賽季刪練習');
select pg_temp.must_fail($q$update public.teams set name = '改名' where id = '10000000-0000-0000-0000-000000000051'$q$, '舊賽季改隊名');
select pg_temp.must_fail($q$select public.add_player('10000000-0000-0000-0000-000000000051', '新人')$q$, '舊賽季加球員');
select pg_temp.must_fail($q$select public.create_coach_code('10000000-0000-0000-0000-000000000051')$q$, '舊賽季產生管理員碼');
-- 「上一季的自己」只能由開新賽季設定
select pg_temp.must_fail(format($q$insert into public.players (team_id, name, prev_player_id) values (%L, '假的', '20000000-0000-0000-0000-000000000051')$q$,
                                current_setting('test.s2')), '直接新增球員並指定上一季');
select pg_temp.must_fail(format($q$update public.players set prev_player_id = null where id = %L$q$, current_setting('test.n52')),
                         '直接改上一季的連結');
select pg_temp.st(public.add_player(current_setting('test.s2')::uuid, '新賽季新人'), 'ok', '新賽季加球員');

-- 進步資料：同系列自動串起來
select pg_temp.login('00000000-0000-0000-0000-000000000022');
select pg_temp.st(j, 'ok', '隊友看進步'),
       pg_temp.expect(jsonb_array_length(j -> 'seasons'), 2, '進步有兩季'),
       pg_temp.expect(jsonb_array_length(j -> 'seasons' -> 0 -> 'ratings'), 2, '第一季兩份能力表'),
       pg_temp.expect(jsonb_array_length(j -> 'seasons' -> 1 -> 'ratings'), 1, '第二季一份能力表')
  from (select public.get_progress(current_setting('test.s2')::uuid, current_setting('test.n51')::uuid) j) x;
select pg_temp.st(j, 'ok', '在舊賽季看也看得到新賽季'),
       pg_temp.expect(jsonb_array_length(j -> 'seasons'), 2, '從舊賽季看也是兩季')
  from (select public.get_progress('10000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000051') j) x;
select pg_temp.st(public.get_team_progress(current_setting('test.s2')::uuid), 'forbidden', '球員看全隊進步');
select pg_temp.st(public.get_progress(current_setting('test.s2')::uuid, '20000000-0000-0000-0000-0000000000a1'), 'not_found', '拿別隊的球員來查');
select pg_temp.login('00000000-0000-0000-0000-000000000021');
select pg_temp.st(j, 'ok', '球隊管理員看全隊進步'),
       pg_temp.expect(jsonb_array_length(j -> 'players'), 3, '全隊三個人（含新賽季新人）')
  from (select public.get_team_progress(current_setting('test.s2')::uuid) j) x;
-- 外人：看不到；用舊 Team ID 加不進來；用新 Team ID 加入後就看得到這個系列的進步
select pg_temp.login('00000000-0000-0000-0000-000000000023');
select pg_temp.st(public.get_progress(current_setting('test.s2')::uuid, current_setting('test.n51')::uuid), 'not_member', '外人看進步');
select pg_temp.st(public.get_team_progress(current_setting('test.s2')::uuid), 'not_member', '外人看全隊進步');
select pg_temp.st(public.join_team(current_setting('test.s1code')), 'archived', '用舊賽季的 Team ID 加入');
select pg_temp.expect((select count(*) from public.teams where id = '10000000-0000-0000-0000-000000000051'), 0, '加不進去就看不到舊賽季');
select pg_temp.login('00000000-0000-0000-0000-000000000022');
select pg_temp.st(public.join_team(current_setting('test.s1code')), 'already_member', '舊賽季的成員用舊 Team ID 回去看');
reset role;
-- 直接呼叫內部工具不行
set local role authenticated;
select pg_temp.must_fail($q$select public.progress_chain('20000000-0000-0000-0000-000000000051')$q$, '直接呼叫 progress_chain');
reset role;
set local role anon;
select pg_temp.must_fail($q$select public.get_progress('10000000-0000-0000-0000-000000000051', '20000000-0000-0000-0000-000000000051')$q$, '沒登入看進步');
select pg_temp.must_fail($q$select public.start_new_season('10000000-0000-0000-0000-000000000051', 'x')$q$, '沒登入開新賽季');
reset role;

-- 刪帳號：舊賽季裡自己的能力表也刪得掉、介紹清空
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000022');
select pg_temp.st(public.delete_my_account(), 'ok', '有舊賽季資料的人刪帳號');
reset role;
select pg_temp.expect((select count(*) from public.ability_ratings where player_id in
                        ('20000000-0000-0000-0000-000000000051', current_setting('test.n51')::uuid)), 0, '刪帳號後兩季的能力表都不見');
select pg_temp.expect((select count(*) from public.teams where id = '10000000-0000-0000-0000-000000000051' and archived_at is not null), 1,
                      '刪帳號後舊賽季還是封存');

-- ============ v2.9 意見回饋：版本、裝置、狀態、回覆、已讀 ============
-- 31 = 送回饋的人、32 = 別人（一般使用者）、f = 網站管理員
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000031', 'rls-31@example.test'),
  ('00000000-0000-0000-0000-000000000032', 'rls-32@example.test');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000031');
-- 舊網站的三個參數呼叫還能用（版本、裝置有預設值）
select pg_temp.st(public.send_contact_message('bug', '舊網站送的'), 'ok', '三個參數送回饋');
select pg_temp.st(public.send_contact_message('suggestion', '新網站送的', '/t/x/players', 'v2.9', '手機 · Safari'), 'ok',
                  '帶版本和裝置送回饋');
select pg_temp.expect((select count(*) from public.contact_messages
                        where body = '新網站送的' and version = 'v2.9' and device = '手機 · Safari'), 1, '版本和裝置有存');
select set_config('test.fb', (select id::text from public.contact_messages where body = '新網站送的'), true);
-- 本人不能改狀態、不能回覆自己、不能直接改欄位
select pg_temp.st(public.set_feedback_status(current_setting('test.fb')::uuid, 'done'), 'forbidden', '本人改回饋狀態');
select pg_temp.st(public.reply_feedback(current_setting('test.fb')::uuid, '自問自答'), 'forbidden', '本人回覆自己的回饋');
select pg_temp.must_fail($q$update public.contact_messages set reply = '偷改' where user_id = auth.uid()$q$, '直接改回覆欄位');
select pg_temp.must_fail($q$update public.contact_messages set reply_read_at = now() where user_id = auth.uid()$q$, '直接改已讀時間');
-- 別人看不到、也改不了
select pg_temp.login('00000000-0000-0000-0000-000000000032');
select pg_temp.expect((select count(*) from public.contact_messages where user_id = '00000000-0000-0000-0000-000000000031'), 0,
                      '別人看得到我的回饋');
select pg_temp.st(public.set_feedback_status(current_setting('test.fb')::uuid, 'doing'), 'forbidden', '別人改回饋狀態');
select pg_temp.st(public.mark_feedback_read(), 'ok', '別人標記已讀（只影響自己的）');
-- 網站管理員：改狀態、回覆
select pg_temp.login('00000000-0000-0000-0000-00000000000f');
select pg_temp.st(public.set_feedback_status(current_setting('test.fb')::uuid, 'doing'), 'ok', '網站管理員改成處理中');
select pg_temp.st(public.set_feedback_status(current_setting('test.fb')::uuid, 'lost'), 'invalid', '不存在的狀態');
select pg_temp.st(public.set_feedback_status('99999999-0000-0000-0000-000000000000', 'done'), 'not_found', '不存在的回饋');
select pg_temp.st(public.reply_feedback(current_setting('test.fb')::uuid, '   '), 'invalid', '空白回覆');
select pg_temp.st(public.reply_feedback(current_setting('test.fb')::uuid, '謝謝，已經修好', 'done'), 'ok', '網站管理員回覆並標成已解決');
select pg_temp.expect((select count(*) from public.contact_messages where id = current_setting('test.fb')::uuid
                        and status = 'done' and reply = '謝謝，已經修好' and replied_at is not null and reply_read_at is null), 1,
                      '回覆和狀態都有存');
select pg_temp.st(public.reply_feedback(current_setting('test.fb')::uuid, '補充說明'), 'ok', '只回覆、不改狀態');
select pg_temp.expect((select count(*) from public.contact_messages where id = current_setting('test.fb')::uuid and status = 'done'), 1,
                      '沒給狀態時狀態不變');
-- 別人標記已讀不會影響 31 的回饋
select pg_temp.login('00000000-0000-0000-0000-000000000032');
select pg_temp.st(public.mark_feedback_read(), 'ok', '別人再標一次已讀');
select pg_temp.login('00000000-0000-0000-0000-000000000031');
select pg_temp.expect((select count(*) from public.contact_messages where user_id = auth.uid() and reply = '補充說明'
                        and reply_read_at is null), 1, '別人的已讀沒影響到我');
select pg_temp.expect(((public.mark_feedback_read() ->> 'marked'))::bigint, 1, '本人標記已讀');
select pg_temp.expect((select count(*) from public.contact_messages where user_id = auth.uid() and reply_read_at is not null), 1,
                      '已讀時間有存');
select pg_temp.expect((select jsonb_array_length(public.export_my_data() -> 'contact_messages')), 2, '下載資料有回饋');
select pg_temp.expect((select count(*) from jsonb_array_elements(public.export_my_data() -> 'contact_messages') e
                        where e ->> 'reply' = '補充說明' and e ->> 'device' = '手機 · Safari'), 1, '下載資料有回覆和裝置');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail($q$select public.set_feedback_status('99999999-0000-0000-0000-000000000000', 'done')$q$, '沒登入改回饋狀態');
select pg_temp.must_fail($q$select public.reply_feedback('99999999-0000-0000-0000-000000000000', 'x')$q$, '沒登入回覆');
select pg_temp.must_fail('select public.mark_feedback_read()', '沒登入標記已讀');
select pg_temp.must_fail($q$select public.send_contact_message('bug', 'x')$q$, '沒登入送回饋');
reset role;
-- 刪帳號時回饋跟著刪
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000031');
select pg_temp.st(public.delete_my_account(), 'ok', '送過回饋的人刪帳號');
reset role;
select pg_temp.expect((select count(*) from public.contact_messages where user_id = '00000000-0000-0000-0000-000000000031'), 0,
                      '刪帳號後回饋不見');

-- ============================================================
-- v2.10 資安檢查（0014）：只動這一段自己新增的資料，每個 update / delete 都有 where
-- ============================================================
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000210', 'rls-210p@example.test'),   -- 球員
  ('00000000-0000-0000-0000-000000000211', 'rls-210c@example.test');   -- 球隊管理員
insert into public.teams (id, code, name) values ('10000000-0000-0000-0000-000000000210', 'RLS-TEST-210', 'v2.10 測試隊');
insert into public.players (id, team_id, name) values
  ('20000000-0000-0000-0000-000000000210', '10000000-0000-0000-0000-000000000210', '球員210'),
  ('20000000-0000-0000-0000-000000000211', '10000000-0000-0000-0000-000000000210', '球員211');
insert into public.memberships (team_id, user_id, role, player_id) values
  ('10000000-0000-0000-0000-000000000210', '00000000-0000-0000-0000-000000000210', 'player', '20000000-0000-0000-0000-000000000210'),
  ('10000000-0000-0000-0000-000000000210', '00000000-0000-0000-0000-000000000211', 'coach', '20000000-0000-0000-0000-000000000211');
insert into public.fixtures (id, team_id, day, home, away) values
  ('70000000-0000-0000-0000-000000000210', '10000000-0000-0000-0000-000000000210', '2026-11-01', '資訊', '對手');
insert into public.duties (team_id, fixture_id, role, slot, player_id) values
  ('10000000-0000-0000-0000-000000000210', '70000000-0000-0000-0000-000000000210', '主審', 1, '20000000-0000-0000-0000-000000000210');

set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
-- 1. 能力表不能直接寫：分數、日期都會跳過檢查
select pg_temp.must_fail($q$insert into public.ability_ratings (team_id, player_id, scores, submitted_at)
                          values ('10000000-0000-0000-0000-000000000210', '20000000-0000-0000-0000-000000000210',
                                  '{"passing": 999}', '2099-01-01')$q$, '球員直接塞 999 分、未來日期的自評');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-000000000210', '{"passing": 4}', '{CM}', '{GK}'),
                  'ok', 'v2.10 球員照正常流程送能力表');
-- 2. 球員資料：正常的改得動，塞爆、亂填位置的擋下
with u as (update public.players set nickname = '阿210', message = '加油'
            where id = '20000000-0000-0000-0000-000000000210' returning 1)
select pg_temp.expect((select count(*) from u), 1, 'v2.10 球員正常改暱稱');
select pg_temp.must_fail($q$update public.players set nickname = repeat('x', 41)
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '暱稱塞爆');
select pg_temp.must_fail($q$update public.players set message = repeat('x', 1001)
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '給球隊的話塞爆');
select pg_temp.must_fail($q$update public.players set good_positions = '{"<b>x</b>"}'
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '位置亂填');
select pg_temp.must_fail($q$update public.players set good_positions = '{CB}', bad_positions = '{CB}'
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '同一個位置又擅長又不擅長');
select pg_temp.must_fail($q$update public.players set good_positions = array_fill('CB'::text, array[11])
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '位置超過 10 個');
-- null：文字「null」就是普通的字；真正的 NULL 一律擋下
select pg_temp.st(public.post_message('10000000-0000-0000-0000-000000000210', 'null'), 'ok', '聊天室打「null」這個字');
select pg_temp.st(public.post_message('10000000-0000-0000-0000-000000000210', null), 'invalid', '聊天室送真正的 NULL');
select pg_temp.st(public.submit_self_rating('10000000-0000-0000-0000-000000000210', '{"passing": null}'), 'invalid', '能力分數是 NULL');
select pg_temp.st(public.join_team(null), 'not_found', 'Team ID 是 NULL');
select pg_temp.must_fail($q$update public.players set nickname = null
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '暱稱改成 NULL');
select pg_temp.must_fail($q$update public.players set good_positions = '{NULL}'
                          where id = '20000000-0000-0000-0000-000000000210'$q$, '位置裡塞 NULL');
with u as (update public.players set good_positions = '{LB/RB,ST}', bad_positions = '{}'
            where id = '20000000-0000-0000-0000-000000000210' returning 1)
select pg_temp.expect((select count(*) from u), 1, 'v2.10 LB/RB 這種位置可以');
-- 3. 下載我的資料：有裁判任務、聊天室已讀、嘗試紀錄
select pg_temp.st(public.mark_chat_read('10000000-0000-0000-0000-000000000210'), 'ok', 'v2.10 標記聊天室已讀');
select pg_temp.expect((select count(*) from jsonb_array_elements(public.export_my_data() -> 'teams') e
                        where e -> 'chat_last_read_at' <> 'null'::jsonb
                          and jsonb_array_length(e -> 'referee_duties') = 1), 1, '下載資料有裁判任務和已讀時間');
select pg_temp.expect((select count(*) from jsonb_object_keys(public.export_my_data()) k
                        where k in ('join_attempts', 'coach_code_attempts')), 2, '下載資料有嘗試紀錄');

select pg_temp.login('00000000-0000-0000-0000-000000000211');
-- 4. 球隊管理員：一樣不能直接寫或刪能力表；隊名、賽程有字數上限
select pg_temp.must_fail($q$insert into public.ability_ratings (team_id, player_id, scores)
                          values ('10000000-0000-0000-0000-000000000210', '20000000-0000-0000-0000-000000000210',
                                  '{"passing": 1}')$q$, '球隊管理員直接幫球員寫自評');
select pg_temp.must_fail($q$delete from public.ability_ratings
                          where team_id = '10000000-0000-0000-0000-000000000210'$q$, '球隊管理員直接刪自評');
with u as (update public.teams set name = 'v2.10 測試隊改名' where id = '10000000-0000-0000-0000-000000000210' returning 1)
select pg_temp.expect((select count(*) from u), 1, 'v2.10 球隊管理員正常改隊名');
select pg_temp.must_fail($q$update public.teams set name = repeat('x', 41)
                          where id = '10000000-0000-0000-0000-000000000210'$q$, '隊名塞爆');
select pg_temp.must_fail($q$update public.teams set season = repeat('x', 21)
                          where id = '10000000-0000-0000-0000-000000000210'$q$, '賽季名稱塞爆');
select pg_temp.must_fail($q$update public.fixtures set note = repeat('x', 501)
                          where id = '70000000-0000-0000-0000-000000000210'$q$, '賽程備註塞爆');
select pg_temp.must_fail($q$update public.players set name = repeat('x', 41)
                          where id = '20000000-0000-0000-0000-000000000211'$q$, '球隊管理員把名字塞爆');
reset role;
select pg_temp.expect((select count(*) from public.ability_ratings where team_id = '10000000-0000-0000-0000-000000000210'), 1,
                      'v2.10 只有正常送出的那一份自評');

-- ============================================================
-- v3.0 影片分析（0015）：建立工作、權杖回報、取消；沿用 v2.10 測試隊（210 球員、211 球隊管理員）
-- ============================================================
insert into public.matches (id, team_id, opponent, kickoff) values
  ('80000000-0000-0000-0000-000000000300', '10000000-0000-0000-0000-000000000210', '影片對手', now() - interval '1 day'),
  ('80000000-0000-0000-0000-000000000301', '10000000-0000-0000-0000-000000000210', '還沒踢', now() + interval '1 day');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.st(public.create_video_job('80000000-0000-0000-0000-000000000300', 'match.mp4'), 'forbidden', '球員不能建立影片分析');
select pg_temp.must_fail($q$insert into public.match_videos (team_id, match_id, file_name)
                          values ('10000000-0000-0000-0000-000000000210', '80000000-0000-0000-0000-000000000300', 'x')$q$,
                         '球員直接寫影片工作');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.create_video_job('80000000-0000-0000-0000-000000000301', 'match.mp4'), 'invalid', '比賽還沒踢不能建立');
select pg_temp.st(public.create_video_job('80000000-0000-0000-0000-000000000300', repeat('a', 201)), 'invalid', '影片檔名太長');
select set_config('test.vtok', public.create_video_job('80000000-0000-0000-0000-000000000300', 'match.mp4') ->> 'token', true);
select pg_temp.expect((current_setting('test.vtok') like 'pv\_%')::int, 1, '球隊管理員建立影片分析，拿到權杖');
select pg_temp.st(public.create_video_job('80000000-0000-0000-0000-000000000300', 'again.mp4'), 'busy', '同一場還在分析不能再建');
select pg_temp.must_fail('select * from public.video_tokens', '權杖表誰都不能讀');
reset role;

-- Colab 不用登入，拿權杖回報
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.must_fail('select * from public.match_videos', '沒登入讀影片工作');
select pg_temp.st(public.report_video_job('pv_not-a-real-token', 'processing', 10), 'not_found', '亂打的分析權杖');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'processing', 100), 'invalid', '處理中進度不能 100');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'processing', 35, p_width => 1920, p_height => 1080,
                                          p_fps => 30, p_seconds => 5400), 'ok', '回報進度 35%');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'low', p_reasons => '{"<script>"}'),
                  'invalid', '原因代碼亂填');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'low', p_reasons => '{dark,no_lines}'),
                  'ok', '回報完成：可信度低');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'processing', 5), 'not_found', '完成後權杖失效');
reset role;
select pg_temp.expect((select count(*) from public.match_videos where match_id = '80000000-0000-0000-0000-000000000300'
                        and status = 'done' and progress = 100 and grade = 'low' and reasons = '{dark,no_lines}'
                        and seconds = 5400), 1, '影片工作記下結果');
select pg_temp.expect((select count(*) from public.video_tokens t join public.match_videos v on v.id = t.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300'), 0, '完成後權杖刪掉');

-- 隊友看得到結果；取消只有球隊管理員
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.expect((select count(*) from public.match_videos where match_id = '80000000-0000-0000-0000-000000000300'), 1,
                      '隊友看得到影片分析結果');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.match_videos where match_id = '80000000-0000-0000-0000-000000000300'), 0,
                      '別隊看不到影片分析');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vid', public.create_video_job('80000000-0000-0000-0000-000000000300', 'second.mp4') ->> 'id', true);
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.st(public.cancel_video_job(current_setting('test.vid')::uuid), 'forbidden', '球員不能取消影片分析');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.cancel_video_job(current_setting('test.vid')::uuid), 'ok', '球隊管理員取消影片分析');
select pg_temp.st(public.cancel_video_job(current_setting('test.vid')::uuid), 'closed', '取消過的不能再取消');
reset role;
select pg_temp.expect((select count(*) from public.video_tokens where video_id = current_setting('test.vid')::uuid), 0,
                      '取消後權杖刪掉');

-- v3.0.1（0016）：不用填檔名、Colab 回報真檔名、產生新連線碼（舊的失效）
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vid', public.create_video_job('80000000-0000-0000-0000-000000000300', '') ->> 'id', true);
select pg_temp.expect((current_setting('test.vid') <> '')::int, 1, '不填檔名也能建立影片分析');
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.st(public.renew_video_token(current_setting('test.vid')::uuid), 'forbidden', '球員不能產生新連線碼');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vtok', public.renew_video_token(current_setting('test.vid')::uuid) ->> 'token', true);
select set_config('test.vtok2', public.renew_video_token(current_setting('test.vid')::uuid) ->> 'token', true);
select pg_temp.expect((current_setting('test.vtok2') like 'pv\_%' and current_setting('test.vtok2') <> current_setting('test.vtok'))::int,
                      1, '產生新連線碼');
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'processing', 1), 'not_found', '舊連線碼失效');
select pg_temp.st(public.report_video_job(current_setting('test.vtok2'), 'processing', 1, p_file_name => ' 比賽.mp4 '), 'ok',
                  '新連線碼回報真檔名');
reset role;
select pg_temp.expect((select count(*) from public.match_videos where id = current_setting('test.vid')::uuid
                        and file_name = '比賽.mp4'), 1, 'Colab 回報的檔名記下來');
select pg_temp.expect((select count(*) from public.video_tokens where video_id = current_setting('test.vid')::uuid), 1,
                      '一個工作只有一組權杖');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.cancel_video_job(current_setting('test.vid')::uuid), 'ok', '取消 v3.0.1 測試工作');
select pg_temp.st(public.renew_video_token(current_setting('test.vid')::uuid), 'closed', '取消後不能產生新連線碼');
reset role;

-- v3.1（0017）：追蹤編號摘要、球隊管理員對應球員
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vtok', public.create_video_job('80000000-0000-0000-0000-000000000300', '') ->> 'token', true);
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 1, "x": 2, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10}]'),
                  'invalid', '追蹤編號座標超出範圍');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 1, "color": "red", "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10}]'),
                  'invalid', '球衣顏色亂填');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 1, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10},
                                {"track_no": 1, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10}]'),
                  'invalid', '追蹤編號重複');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 7, "team": "A", "color": "#c0ffee", "x": 0.25, "y": 0.6, "first_s": 3, "last_s": 900, "seen_s": 600},
                                {"track_no": 12, "team": "B", "color": "#ff0000", "x": 0.7, "y": 0.4, "first_s": 0, "last_s": 800, "seen_s": 500}]'),
                  'ok', '完成時回報追蹤編號');
reset role;
select pg_temp.expect((select count(*) from public.video_tracks t join public.match_videos v on v.id = t.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300'), 2, '追蹤編號存下來');
select set_config('test.trk', (select t.id::text from public.video_tracks t join public.match_videos v on v.id = t.video_id
                                  where v.match_id = '80000000-0000-0000-0000-000000000300' and t.track_no = 7), true);
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.expect((select count(*) from public.video_tracks where track_no in (7, 12)), 2, '隊友看得到追蹤編號');
select pg_temp.st(public.assign_video_track(current_setting('test.trk')::uuid, '20000000-0000-0000-0000-000000000210'),
                  'forbidden', '球員不能對應追蹤編號');
select pg_temp.must_fail(format($q$update public.video_tracks set player_id = '20000000-0000-0000-0000-000000000210' where id = %L$q$,
                                current_setting('test.trk')), '球員直接改追蹤編號');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.video_tracks where track_no in (7, 12)), 0, '別隊看不到追蹤編號');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.assign_video_track(current_setting('test.trk')::uuid, '20000000-0000-0000-0000-0000000000a1'),
                  'invalid', '不能對應到別隊球員');
select pg_temp.st(public.assign_video_track(current_setting('test.trk')::uuid, '20000000-0000-0000-0000-000000000210'),
                  'ok', '球隊管理員對應追蹤編號');
reset role;
select pg_temp.expect((select count(*) from public.video_tracks where id = current_setting('test.trk')::uuid
                        and player_id = '20000000-0000-0000-0000-000000000210' and assigned_at is not null), 1,
                      '對應記下來');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.assign_video_track(current_setting('test.trk')::uuid, null), 'ok', '清掉對應');
reset role;
select pg_temp.expect((select count(*) from public.video_tracks where id = current_setting('test.trk')::uuid
                        and player_id is null and assigned_at is null), 1, '清掉後沒有對應');

-- v3.1.1（0018）：提示、一次對應好幾個編號、回答提示
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vtok', public.create_video_job('80000000-0000-0000-0000-000000000300', '') ->> 'token', true);
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_hints => '[{"a_no": 1, "b_no": 2, "kind": "same", "t": 5, "score": 0.5}]'),
                  'invalid', '提示要跟追蹤編號一起送');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 21, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10}]',
                  p_hints => '[{"a_no": 21, "b_no": 99, "kind": "same", "t": 5, "score": 0.5}]'),
                  'invalid', '提示的編號不在這次的追蹤編號裡');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 21, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10},
                                {"track_no": 22, "x": 0.5, "y": 0.5, "first_s": 12, "last_s": 30, "seen_s": 18}]',
                  p_hints => '[{"a_no": 21, "b_no": 22, "kind": "guess", "t": 12, "score": 0.5}]'),
                  'invalid', '提示種類亂填');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 21, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 10, "seen_s": 10},
                                {"track_no": 22, "x": 0.5, "y": 0.5, "first_s": 12, "last_s": 30, "seen_s": 18},
                                {"track_no": 23, "x": 0.6, "y": 0.5, "first_s": 12, "last_s": 30, "seen_s": 18}]',
                  p_hints => '[{"a_no": 21, "b_no": 22, "kind": "same", "t": 12, "score": 0.8},
                               {"a_no": 21, "b_no": 23, "kind": "crossing", "t": 12, "score": 0.5}]'),
                  'ok', '完成時回報提示');
reset role;
select pg_temp.expect((select count(*) from public.video_track_hints h join public.match_videos v on v.id = h.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300'), 2, '提示存下來');
select set_config('test.hint', (select h.id::text from public.video_track_hints h join public.match_videos v on v.id = h.video_id
                                   where v.match_id = '80000000-0000-0000-0000-000000000300' and h.a_no = 21 and h.b_no = 22), true);
select set_config('test.trks', (select array_agg(t.id)::text from public.video_tracks t join public.match_videos v on v.id = t.video_id
                                   where v.match_id = '80000000-0000-0000-0000-000000000300' and t.track_no in (21, 22)), true);
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.expect((select count(*) from public.video_track_hints where a_no = 21), 2, '隊友看得到提示');
select pg_temp.st(public.answer_video_hint(current_setting('test.hint')::uuid, 'yes'), 'forbidden', '球員不能回答提示');
select pg_temp.st(public.assign_video_tracks(current_setting('test.trks')::uuid[], '20000000-0000-0000-0000-000000000210'),
                  'forbidden', '球員不能一次對應');
select pg_temp.must_fail(format($q$update public.video_track_hints set answer = 'yes' where id = %L$q$,
                                current_setting('test.hint')), '球員直接改提示');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.video_track_hints where a_no = 21), 0, '別隊看不到提示');
select pg_temp.st(public.answer_video_hint(current_setting('test.hint')::uuid, 'yes'), 'not_found', '別隊不能回答提示');
select pg_temp.st(public.assign_video_tracks(current_setting('test.trks')::uuid[], null), 'not_found', '別隊不能一次對應');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.assign_video_tracks(current_setting('test.trks')::uuid[], '20000000-0000-0000-0000-0000000000a1'),
                  'invalid', '一次對應也不能對到別隊球員');
select pg_temp.st(public.assign_video_tracks(array[current_setting('test.trk')::uuid, gen_random_uuid()], null),
                  'not_found', '有一個編號找不到就整批不做');
select pg_temp.st(public.assign_video_tracks('{}'::uuid[], null), 'invalid', '至少一個編號');
select pg_temp.st(public.assign_video_tracks(current_setting('test.trks')::uuid[], '20000000-0000-0000-0000-000000000210'),
                  'ok', '球隊管理員一次對應兩個編號');
select pg_temp.st(public.answer_video_hint(current_setting('test.hint')::uuid, 'maybe'), 'invalid', '回答只能 yes／no');
select pg_temp.st(public.answer_video_hint(current_setting('test.hint')::uuid, 'yes'), 'ok', '球隊管理員回答提示');
reset role;
select pg_temp.expect((select count(*) from public.video_tracks t join public.match_videos v on v.id = t.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300' and t.track_no in (21, 22)
                        and player_id = '20000000-0000-0000-0000-000000000210' and assigned_at is not null), 2, '兩個編號都對應了');
select pg_temp.expect((select count(*) from public.video_track_hints where id = current_setting('test.hint')::uuid
                        and answer = 'yes' and answered_at is not null), 1, '回答記下來');

-- v3.1.2（0019）：小圖只有球隊管理員看得到、30 天後看不到也會刪掉
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vtok', public.create_video_job('80000000-0000-0000-0000-000000000300', '') ->> 'token', true);
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_thumbs => '[{"track_no": 31, "idx": 0, "t": 1, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'invalid', '小圖要跟追蹤編號一起送');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok', p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30}]',
                  p_thumbs => '[{"track_no": 99, "idx": 0, "t": 1, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'invalid', '小圖的編號不在這次的追蹤編號裡');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok', p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30}]',
                  p_thumbs => '[{"track_no": 31, "idx": 0, "t": 1, "jpeg": "<svg onload=alert(1)>AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'invalid', '小圖只收 JPEG');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok', p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30}]',
                  p_thumbs => '[{"track_no": 31, "idx": 0, "t": 1, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'invalid', '小圖太大');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok', p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30}]',
                  p_thumbs => '[{"track_no": 31, "idx": 0, "t": 1, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}, {"track_no": 31, "idx": 0, "t": 2, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'invalid', '同一張小圖不能送兩次');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok', p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30}]',
                  p_thumbs => '[{"track_no": 31, "idx": 0, "t": 1, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}, {"track_no": 31, "idx": 1, "t": 9, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'ok', '完成時回報小圖');
reset role;
select pg_temp.expect((select count(*) from public.video_track_thumbs h join public.match_videos v on v.id = h.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300'), 2, '小圖存下來');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.expect((select count(*) from public.video_track_thumbs where track_no = 31), 2, '球隊管理員看得到小圖');
select pg_temp.must_fail('select public.purge_video_thumbs()', '登入的人不能自己清小圖');
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.expect((select count(*) from public.video_track_thumbs where track_no = 31), 0, '一般球員看不到小圖');
select pg_temp.must_fail('delete from public.video_track_thumbs', '球員直接刪小圖');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect((select count(*) from public.video_track_thumbs where track_no = 31), 0, '別隊看不到小圖');
reset role;
update public.video_track_thumbs t set created_at = now() - interval '31 days'
  from public.match_videos v where v.id = t.video_id and v.match_id = '80000000-0000-0000-0000-000000000300' and t.idx = 1;
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.expect((select count(*) from public.video_track_thumbs where track_no = 31), 1, '超過 30 天的小圖看不到');
reset role;
select pg_temp.expect((select count(*) from public.video_track_thumbs t join public.match_videos v on v.id = t.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300' and t.created_at < now() - interval '30 days'), 1, '清之前還在');
select public.purge_video_thumbs();
select pg_temp.expect((select count(*) from public.video_track_thumbs t join public.match_videos v on v.id = t.video_id
                        where v.match_id = '80000000-0000-0000-0000-000000000300'), 1, '超過 30 天的小圖刪掉了，其他的還在');

-- v3.1.2（0020）：誰不是球員（role）、把一個編號切成兩個
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select set_config('test.vtok', public.create_video_job('80000000-0000-0000-0000-000000000300', '') ->> 'token', true);
reset role;
set local role anon;
select set_config('request.jwt.claims', '', true);
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30, "role": "coach"}]'),
                  'invalid', '角色亂填');
select pg_temp.st(public.report_video_job(current_setting('test.vtok'), 'done', p_grade => 'ok',
                  p_tracks => '[{"track_no": 31, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30, "role": "other"},
                                {"track_no": 33, "x": 0.5, "y": 0.5, "first_s": 0, "last_s": 30, "seen_s": 30}]',
                  p_thumbs => '[{"track_no": 31, "idx": 0, "t": 1, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}, {"track_no": 31, "idx": 1, "t": 20, "jpeg": "/9j/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}]'),
                  'ok', '回報角色（沒給就是 player）');
reset role;
select set_config('test.vid', (select t.video_id::text from public.video_tracks t join public.match_videos v on v.id = t.video_id
                                where v.match_id = '80000000-0000-0000-0000-000000000300' and t.track_no = 33), true);
select pg_temp.expect((select count(*) from public.video_tracks t join public.match_videos v on v.id = t.video_id
                        where v.id = current_setting('test.vid')::uuid
                          and ((t.track_no = 31 and t.role = 'other') or (t.track_no = 33 and t.role = 'player'))), 2, '角色存下來');
select set_config('test.trk31', (select t.id::text from public.video_tracks t join public.match_videos v on v.id = t.video_id
                                   where v.id = current_setting('test.vid')::uuid and t.track_no = 31), true);
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.st(public.split_video_track(current_setting('test.trk31')::uuid, 10), 'forbidden', '一般球員不能切編號');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.split_video_track(current_setting('test.trk31')::uuid, 10), 'not_found', '別隊不能切編號');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.split_video_track(current_setting('test.trk31')::uuid, 30), 'invalid', '切的時間要在中間');
select pg_temp.st(public.split_video_track(current_setting('test.trk31')::uuid, 0), 'invalid', '切在開頭沒有意義');
select pg_temp.st(public.split_video_track(current_setting('test.trk31')::uuid, 10), 'ok', '球隊管理員切編號');
reset role;
select pg_temp.expect((select count(*) from public.video_tracks t join public.match_videos v on v.id = t.video_id
                        where v.id = current_setting('test.vid')::uuid and t.track_no = 34
                          and t.split_from = 31 and t.split_at = 10 and t.first_s = 10 and t.last_s = 30 and t.seen_s = 20
                          and t.role = 'other' and t.player_id is null), 1, '切出來的新編號（最大號碼 + 1）');
select pg_temp.expect((select count(*) from public.video_tracks where id = current_setting('test.trk31')::uuid
                        and last_s = 10 and seen_s = 10), 1, '原本的編號只到切的那一秒');
select pg_temp.expect((select count(*) from (select string_agg(t.track_no || ':' || t.t, ',' order by t.t) as s
                         from public.video_track_thumbs t join public.match_videos v on v.id = t.video_id
                        where v.id = current_setting('test.vid')::uuid) x where x.s = '31:1.0,34:20.0'), 1,
                      '小圖照時間分過去');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.must_fail(format($q$update public.video_tracks set split_from = 1 where id = %L$q$,
                                current_setting('test.trk31')), '球員直接改切的紀錄');

-- v3.1.2（0021）：哪一隊是我們、AI 分錯隊可以移
select set_config('test.trk33', (select t.id::text from public.video_tracks t
                                  where t.video_id = current_setting('test.vid')::uuid and t.track_no = 33), true);
select pg_temp.st(public.set_video_side(current_setting('test.vid')::uuid, 'A'), 'forbidden', '一般球員不能選哪隊是我們');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk33')::uuid], 'A'), 'forbidden', '一般球員不能移隊');
select pg_temp.must_fail(format($q$update public.match_videos set our_side = 'A' where id = %L$q$,
                                current_setting('test.vid')), '球員直接改哪隊是我們');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.set_video_side(current_setting('test.vid')::uuid, 'A'), 'not_found', '別隊不能選');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk33')::uuid], 'A'), 'not_found', '別隊不能移隊');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.set_video_side(current_setting('test.vid')::uuid, 'C'), 'invalid', '沒有 C 隊');
select pg_temp.st(public.set_video_side(current_setting('test.vid')::uuid, 'A'), 'ok', '球隊管理員選 A 隊是我們');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk33')::uuid], 'red'), 'invalid', '隊伍亂填');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk33')::uuid, gen_random_uuid()], 'A'), 'not_found', '有找不到的編號');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk31')::uuid, current_setting('test.trk33')::uuid], 'A'), 'ok', '移到我們');
select pg_temp.expect((select count(*) from public.video_tracks t where t.video_id = current_setting('test.vid')::uuid
                        and t.track_no in (31, 33) and t.team_side = 'A' and t.role = 'player'), 2, '移到我們：變成場上球員');
reset role;
update public.video_tracks set player_id = (select p.id from public.players p join public.match_videos v on v.team_id = p.team_id
                                             where v.id = current_setting('test.vid')::uuid limit 1), assigned_at = now()
 where id in (current_setting('test.trk31')::uuid, current_setting('test.trk33')::uuid);
select pg_temp.expect((select count(*) from public.video_tracks where id = current_setting('test.trk33')::uuid and player_id is not null), 1, '測試準備：先對應');
set local role authenticated;
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk33')::uuid], 'A'), 'ok', '本來就是我們');
select pg_temp.expect((select count(*) from public.video_tracks where id = current_setting('test.trk33')::uuid and player_id is not null), 1, '留在我們隊：對應還在');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk33')::uuid], 'B'), 'ok', '移到對手');
select pg_temp.st(public.move_video_tracks(array[current_setting('test.trk31')::uuid], 'other'), 'ok', '移到不是球員');
select pg_temp.expect((select count(*) from public.video_tracks t where t.video_id = current_setting('test.vid')::uuid
                        and t.player_id is null and t.assigned_at is null
                        and (t.track_no = 33 and t.team_side = 'B' or t.track_no = 31 and t.role = 'other' and t.team_side is null)), 2,
                      '移到對手或不是球員：對應清掉');
select pg_temp.st(public.set_video_side(current_setting('test.vid')::uuid, null), 'ok', '收回重選');
reset role;

-- ============================================================
-- v3.3 雲端額度（0022）：沿用 v2.10 測試隊（210 球員、211 球隊管理員）；數字先改成好測的，最後會 rollback
-- ============================================================
update public.match_videos set status = 'cancelled' where team_id = '10000000-0000-0000-0000-000000000210' and status in ('queued', 'processing');
update public.cloud_settings set enabled = true, team_per_day = 2, team_tries = 4, team_month_s = 9000, site_month_s = 10000 * 3600 where id;
insert into public.matches (id, team_id, opponent, kickoff) values
  ('80000000-0000-0000-0000-000000000330', '10000000-0000-0000-0000-000000000210', '雲端一', now() - interval '1 day'),
  ('80000000-0000-0000-0000-000000000331', '10000000-0000-0000-0000-000000000210', '雲端二', now() - interval '1 day');
set local role authenticated;
select pg_temp.login('00000000-0000-0000-0000-000000000210');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000330'), 'forbidden', '球員不能開始雲端分析');
select pg_temp.st(public.get_cloud_quota('10000000-0000-0000-0000-000000000210'), 'forbidden', '球員看不到額度');
select pg_temp.must_fail('select * from public.cloud_runs', '用量表不能直接讀');
select pg_temp.must_fail('update public.cloud_settings set team_per_day = 100', '額度不能自己改');
select pg_temp.must_fail($q$select * from public.cloud_usage(gen_random_uuid())$q$, '用量函式不能直接呼叫');
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000330'), 'not_found', '別隊不能開始雲端分析');
select pg_temp.st(public.get_cloud_quota('10000000-0000-0000-0000-000000000210'), 'not_found', '別隊看不到額度');
select pg_temp.login('00000000-0000-0000-0000-000000000211');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000301'), 'invalid', '還沒踢的比賽不能雲端分析');
-- 第 1 支：沒開始就取消 → 不算在 2 支裡
select set_config('test.job', public.start_cloud_job('80000000-0000-0000-0000-000000000330')::text, true);
select pg_temp.st(current_setting('test.job')::jsonb, 'ok', '開始雲端分析');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'busy', '一隊一次一支');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000330'), 'busy', '同一場不能再開始');
select pg_temp.st(public.renew_video_token((current_setting('test.job')::jsonb ->> 'id')::uuid), 'closed', '雲端的分析不能拿連線碼');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'runs_left')::int, 1, '排隊中先占 1 支');
select pg_temp.st(public.cancel_video_job((current_setting('test.job')::jsonb ->> 'id')::uuid), 'ok', '取消排隊');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'runs_left')::int, 2, '沒開始就取消不扣');
-- 第 2 支：跑完一支 100 分鐘的
select set_config('test.job', public.start_cloud_job('80000000-0000-0000-0000-000000000330')::text, true);
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'processing', 0), 'ok', '雲端開始');
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'processing', 1, p_seconds => 6000), 'ok', '知道長度');
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'done', p_grade => 'ok', p_seconds => 6000), 'ok', '跑完');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'seconds_left')::numeric::int, 3000, '扣掉影片長度');
-- 比賽刪掉，額度不會變回來
reset role;
delete from public.matches where id = '80000000-0000-0000-0000-000000000330';
set local role authenticated;
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'seconds_left')::numeric::int, 3000, '刪掉比賽額度不變');
-- 第 3 支：比剩下的額度長 → 馬上停，不算次數
select set_config('test.job', public.start_cloud_job('80000000-0000-0000-0000-000000000331')::text, true);
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'processing', 1, p_seconds => 3001), 'ok', '太長的影片');
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'processing', 3, p_seconds => 3001), 'not_found', '超過額度：雲端下一次回報就停');
select pg_temp.expect((select count(*) from public.match_videos where id = (current_setting('test.job')::jsonb ->> 'id')::uuid
                        and status = 'failed' and error like '%剩下的雲端額度（50 分鐘）%'), 1, '說得出為什麼停');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'runs_left')::int, 1, '沒跑成不扣次數');
-- 第 4 支：跑到一半取消 → 錢花了，要算
select set_config('test.job', public.start_cloud_job('80000000-0000-0000-0000-000000000331')::text, true);
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'processing', 1, p_seconds => 1000), 'ok', '第 4 支開始');
select pg_temp.st(public.cancel_video_job((current_setting('test.job')::jsonb ->> 'id')::uuid), 'ok', '跑到一半取消');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'seconds_left')::numeric::int, 2000, '跑到一半取消要扣');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'too_many', '一天 2 支');
-- Colab 不受雲端額度影響
select set_config('test.job', public.create_video_job('80000000-0000-0000-0000-000000000331', '')::text, true);
select pg_temp.st(current_setting('test.job')::jsonb, 'ok', '額度用完還是能用 Colab');
select pg_temp.st(public.cancel_video_job((current_setting('test.job')::jsonb ->> 'id')::uuid), 'ok', '收掉 Colab 那筆');
-- 昨天的不算今天、上個月的不算這個月；一個月用完；整個網站用完；總開關
reset role;
update public.cloud_runs set created_at = now() - interval '40 days'
 where lineage_id = (select lineage_id from public.teams where id = '10000000-0000-0000-0000-000000000210');
set local role authenticated;
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'seconds_left')::numeric::int, 9000, '下個月重新算');
reset role;
update public.cloud_settings set team_month_s = 0 where id;
set local role authenticated;
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'too_many', '球隊這個月用完');
reset role;
update public.cloud_settings set team_month_s = 9000, site_month_s = 7199 where id;
set local role authenticated;
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'too_many', '整個網站用完');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'open')::boolean::int, 0, '網站用完：顯示不能用');
reset role;
update public.cloud_settings set site_month_s = 10000 * 3600, enabled = false where id;
set local role authenticated;
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'closed', '總開關關掉');
reset role;

-- 0023：網站管理員（00f）沒有每隊的限制，也不扣那一隊的額度；別人的規則不變
insert into public.matches (id, team_id, opponent, kickoff) values
  ('80000000-0000-0000-0000-000000000332', '10000000-0000-0000-0000-000000000210', '雲端三', now() - interval '1 day');
update public.cloud_settings set enabled = true, team_per_day = 0, team_tries = 0, team_month_s = 0 where id;
set local role authenticated;
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'unlimited')::boolean::int, 0, '球隊管理員還是有額度');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'too_many', '球隊管理員還是會被擋');
select pg_temp.login('00000000-0000-0000-0000-00000000000f');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'unlimited')::boolean::int, 1, '網站管理員沒有額度限制');
select set_config('test.job', public.start_cloud_job('80000000-0000-0000-0000-000000000331')::text, true);
select pg_temp.st(current_setting('test.job')::jsonb, 'ok', '網站管理員：次數、時間用完也能開始');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000332'), 'ok', '網站管理員：可以同時跑兩場');
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'busy', '同一場還是不能重複開始');
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'processing', 1, p_seconds => 6000), 'ok', '知道長度');
select pg_temp.st(public.report_video_job(current_setting('test.job')::jsonb ->> 'token', 'done', p_grade => 'ok', p_seconds => 6000), 'ok', '超過球隊額度也跑得完');
reset role;
update public.cloud_settings set team_per_day = 2, team_tries = 4, team_month_s = 9000 where id;
set local role authenticated;
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'seconds_left')::numeric::int, 9000, '不扣那一隊的時間');
select pg_temp.expect((public.get_cloud_quota('10000000-0000-0000-0000-000000000210') ->> 'runs_left')::int, 2, '不扣那一隊的次數');
reset role;
update public.cloud_settings set site_month_s = 7200 + 6000 where id;       -- 剛剛那支 6000 秒要算在整個網站裡
set local role authenticated;
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'too_many', '整個網站的上限，網站管理員也要遵守');
reset role;
update public.cloud_settings set site_month_s = 10000 * 3600, enabled = false where id;
set local role authenticated;
select pg_temp.st(public.start_cloud_job('80000000-0000-0000-0000-000000000331'), 'closed', '總開關，網站管理員也要遵守');
reset role;

-- 5. 整個資料庫的總檢查（以後新增的表、函式也會被抓到）
select pg_temp.expect((select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace
                        and c.relkind = 'r' and not c.relrowsecurity), 0, '沒開 RLS 的表');
select pg_temp.expect((select count(*) from information_schema.role_table_grants
                        where table_schema = 'public' and grantee in ('anon', 'PUBLIC')), 0, '給沒登入的人的資料表權限');
select pg_temp.expect((select count(*) from information_schema.role_table_grants
                        where table_schema = 'public' and grantee = 'authenticated'
                          and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')), 0, '給登入的人 TRUNCATE 之類的權限');
select pg_temp.expect((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                        and not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)), 0,
                      'security definer 函式沒固定 search_path');
select pg_temp.expect((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                        and p.proname not in ('get_shared_lineup', 'report_video_job')
                        and has_function_privilege('anon', p.oid, 'execute')), 0,
                      '沒登入的人能呼叫的 security definer 函式（只有 get_shared_lineup、report_video_job 可以）');
select pg_temp.expect((select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                        and p.prorettype = 'trigger'::regtype
                        and (has_function_privilege('anon', p.oid, 'execute')
                             or has_function_privilege('authenticated', p.oid, 'execute'))), 0,
                      '觸發器用的 security definer 函式可以被直接呼叫');

select 'RLS OK' as result;
rollback;
