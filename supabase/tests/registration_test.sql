-- Run on the DEV database only. Rolls itself back and prints results in the error text. Every line must say "ok".
create or replace function pg_temp.act_as(p_user uuid, p_aal text default 'aal1') returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims',
    case when p_user is null then '{}' else json_build_object('sub', p_user, 'aal', p_aal)::text end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
end $f$;

-- Runs one statement as a user. Returns its first value, or the error message.
create or replace function pg_temp.run(p_user uuid, p_sql text, p_aal text default 'aal1', p_role text default 'authenticated')
returns text language plpgsql as $f$
declare v text;
begin
  perform pg_temp.act_as(p_user, p_aal);
  execute format('set local role %I', p_role);
  begin
    execute p_sql into v;
  exception when others then v := sqlerrm;
  end;
  reset role;
  return coalesce(v, '');
end $f$;

create or replace function pg_temp.reg(p_user uuid, p_event uuid, p_tier uuid default null, p_answers jsonb default '{}',
  p_team text default null, p_members jsonb default '[]') returns jsonb language plpgsql as $f$
declare j jsonb;
begin
  perform pg_temp.act_as(p_user);
  set local role authenticated;
  begin
    j := public.register_for_event(p_event, p_tier, p_answers, p_team, p_members);
  exception when others then j := jsonb_build_object('error', sqlerrm);
  end;
  reset role;
  return j;
end $f$;

create or replace function pg_temp.t(p_name text, p_ok boolean, p_got text default '') returns text language sql as $f$
  select p_name || case when coalesce(p_ok, false) then ' ok' else ' FAIL got: ' || coalesce(p_got, 'null') end || E'\n'
$f$;

create or replace function pg_temp.new_event(p_slug text, p_starts timestamptz default now() + interval '10 days')
returns uuid language sql as $f$
  insert into public.events (slug, title, category_id, venue, summary, starts_at, ends_at, status)
  values (p_slug, 'Test ' || p_slug, (select id from public.event_categories order by sort limit 1), 'Hall', 'Test',
    p_starts, p_starts + interval '1 day', 'published')
  returning id
$f$;

do $$
declare
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); s3 uuid := gen_random_uuid(); s4 uuid := gen_random_uuid();
  lst uuid := gen_random_uuid(); g uuid := gen_random_uuid(); blk uuid := gen_random_uuid();
  a_rm uuid := gen_random_uuid(); a_ev uuid := gen_random_uuid(); a_none uuid := gen_random_uuid();
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid; e6 uuid; v_reg uuid;
  t3 uuid; f_text uuid; f_num uuid; f_drop uuid; f_multi uuid; f_ok uuid;
  j jsonb; x text; n int; res text := '';
  ans jsonb; team jsonb;
begin
  insert into auth.users (id, email, aud, role)
  select u, u::text || '@t.test', 'authenticated', 'authenticated'
  from unnest(array[s1, s2, s3, s4, lst, g, blk, a_rm, a_ev, a_none]) u;

  insert into public.profiles (user_id, account_type, gr_number, full_name, email, phone, date_of_birth, gender, program_name)
  select u.id, 'student', u.gr, 'Student ' || u.gr, u.gr || '@t.test', '9000000000', date '2004-01-01', 'male', 'BCA'
  from (values (s1, '990001'), (s2, '990002'), (s3, '990003'), (s4, '990004'), (blk, '990009')) u(id, gr);
  update public.profiles set blocked_at = now() where user_id = blk;
  insert into public.profiles (user_id, account_type, full_name, email, phone, date_of_birth, gender)
  values (g, 'guest', 'Guest One', 'g@t.test', '9000000001', date '2000-01-01', 'female');
  insert into public.registry_people (gr_number, kind, full_name, date_of_birth, gender, program_id, email)
  values ('990010', 'student', 'Listed Student', date '2004-05-05', 'female',
          (select id from public.programs order by sort limit 1), 'listed@t.test');
  insert into public.profiles (user_id, account_type, registry_id, gr_number, full_name, email)
  values (lst, 'student', (select id from public.registry_people where gr_number = '990010'), '990010',
          'Listed Student', 'listed@t.test');
  insert into public.admin_staff (user_id, role, permissions) values
    (a_rm, 'admin', '{registrations.manage}'), (a_ev, 'admin', '{events.manage}'), (a_none, 'admin', '{}');

  e1 := pg_temp.new_event('zz-reg-main'); e2 := pg_temp.new_event('zz-reg-form');
  e3 := pg_temp.new_event('zz-reg-team'); e4 := pg_temp.new_event('zz-reg-line');
  e5 := pg_temp.new_event('zz-reg-window'); e6 := pg_temp.new_event('zz-reg-draft');
  update public.events set status = 'draft' where id = e6;
  insert into public.event_registration (event_id, mode, capacity) values (e1, 'pass', 2);
  insert into public.event_registration (event_id, mode) values (e2, 'form'), (e5, 'pass'), (e6, 'pass');
  insert into public.event_registration (event_id, mode, capacity, capacity_unit, team_enabled, team_min, team_max)
  values (e3, 'pass', 1, 'team', true, 2, 4), (e4, 'pass', 3, 'person', true, 1, 4);

  -- A. who can touch what
  x := pg_temp.run(null, format('select public.register_for_event(%L)', e1), 'aal1', 'anon');
  res := res || pg_temp.t('A1 visitor cannot register', x like 'permission denied%', x);
  x := pg_temp.run(s1, format('insert into public.registrations (code, event_id, user_id, status, attendee_name, account_type)
    values (''x'', %L, %L, ''confirmed'', ''x'', ''student'') returning 1', e1, s1));
  res := res || pg_temp.t('A2 user cannot insert a registration directly', x like 'permission denied%', x);
  x := pg_temp.run(s1, 'update public.registrations set status = ''confirmed'' returning 1');
  res := res || pg_temp.t('A3 user cannot edit a registration', x like 'permission denied%', x);
  x := pg_temp.run(null, 'select count(*) from public.registrations', 'aal1', 'anon');
  res := res || pg_temp.t('A4 visitor cannot read registrations', x like 'permission denied%', x);
  x := pg_temp.run(null, format('select count(*) from public.event_registration where event_id in (%L, %L)', e1, e6), 'aal1', 'anon');
  res := res || pg_temp.t('A5 visitor sees settings of published events only', x = '1', x);
  x := pg_temp.run(s1, format('insert into public.pass_tiers (event_id, name) values (%L, ''Free'') returning 1', e5));
  res := res || pg_temp.t('A6 user cannot add a pass level', x like '%row-level security%', x);
  x := pg_temp.run(a_ev, format('insert into public.pass_tiers (event_id, name) values (%L, ''Free'') returning 1', e5));
  res := res || pg_temp.t('A7 event admin without 2-step cannot add', x like '%row-level security%', x);
  x := pg_temp.run(a_ev, format('insert into public.event_form_fields (event_id, label, field_type) values (%L, ''Q'', ''text'') returning 1', e6), 'aal2');
  res := res || pg_temp.t('A8 event admin with 2-step can add', x = '1', x);
  x := pg_temp.run(a_ev, format('with u as (update public.event_registration set mode = ''external'' where event_id = %L returning 1) select count(*) from u', e5), 'aal2');
  res := res || pg_temp.t('A9 external mode needs a link', x like '%external_needs_link%', x);

  -- B. seats and waiting list
  j := pg_temp.reg(s1, e1);
  res := res || pg_temp.t('B1 first person confirmed with a code',
    j ->> 'status' = 'confirmed' and j ->> 'code' ~ '^EH-[2-9A-HJ-NP-Z]{8}$', j::text);
  j := pg_temp.reg(s1, e1);
  res := res || pg_temp.t('B2 no second registration', j ->> 'error' = 'ALREADY_REGISTERED', j::text);
  j := pg_temp.reg(s2, e1);
  res := res || pg_temp.t('B3 second seat', j ->> 'status' = 'confirmed', j::text);
  j := pg_temp.reg(s3, e1);
  res := res || pg_temp.t('B4 full event puts next in line', j ->> 'status' = 'waitlisted' and j ->> 'waitlist_position' = '1', j::text);
  j := pg_temp.reg(lst, e1);
  res := res || pg_temp.t('B5 line position counts up', j ->> 'waitlist_position' = '2', j::text);
  j := pg_temp.reg(g, e1);
  res := res || pg_temp.t('B6 guest refused when guests are off', j ->> 'error' = 'NOT_ELIGIBLE', j::text);
  j := pg_temp.reg(blk, e1);
  res := res || pg_temp.t('B7 blocked account refused', j ->> 'error' = 'ACCOUNT_BLOCKED', j::text);
  j := pg_temp.reg(a_none, e1);
  res := res || pg_temp.t('B8 account without profile refused', j ->> 'error' = 'NO_PROFILE', j::text);
  x := pg_temp.run(null, format('select concat_ws('','', seats_left, attending, waiting) from public.event_availability(array[%L]::uuid[])', e1), 'aal1', 'anon');
  res := res || pg_temp.t('B9 public seat counts', x = '0,2,2', x);
  x := pg_temp.run(s3, 'select concat_ws('','', i ->> ''waitlist_position'', i ->> ''can_cancel'') from jsonb_array_elements(public.my_registrations()) i');
  res := res || pg_temp.t('B10 my registrations shows my place', x = '1,true', x);
  x := pg_temp.run(s3, 'select count(*) from public.registrations');
  res := res || pg_temp.t('B11 users see only their own rows', x = '1', x);
  select id into v_reg from public.registrations where event_id = e1 and user_id = s1;
  x := pg_temp.run(s3, format('select public.cancel_registration(%L)', v_reg));
  res := res || pg_temp.t('B12 cannot cancel someone else', x = 'NOT_FOUND', x);
  perform pg_temp.run(s1, format('select public.cancel_registration(%L)', v_reg));
  select concat_ws(',', (select status from public.registrations where event_id = e1 and user_id = s3),
    (select status from public.registrations where event_id = e1 and user_id = lst),
    (select status from public.registrations where event_id = e1 and user_id = s1)) into x;
  res := res || pg_temp.t('B13 cancelling gives the seat to the next in line', x = 'confirmed,waitlisted,cancelled', x);
  j := pg_temp.reg(s1, e1);
  res := res || pg_temp.t('B14 after cancelling you rejoin at the back', j ->> 'waitlist_position' = '2', j::text);
  x := pg_temp.run(s1, format('select public.cancel_registration(%L)', v_reg));
  res := res || pg_temp.t('B15 cannot cancel twice', x = 'NOT_ACTIVE', x);

  -- C. registration admins
  x := pg_temp.run(a_none, format('select count(*) from public.registrations where event_id = %L', e1), 'aal2');
  res := res || pg_temp.t('C1 admin without permission sees nothing', x = '0', x);
  x := pg_temp.run(a_rm, format('select count(*) from public.registrations where event_id = %L', e1), 'aal1');
  res := res || pg_temp.t('C2 no 2-step, no attendee list', x = '0', x);
  x := pg_temp.run(a_rm, format('select count(*) from public.registrations where event_id = %L', e1), 'aal2');
  res := res || pg_temp.t('C3 registration admin sees all', x = '5', x);
  select id into v_reg from public.registrations where event_id = e1 and user_id = s2;
  x := pg_temp.run(a_rm, format('select public.admin_cancel_registration(%L)', v_reg), 'aal1');
  res := res || pg_temp.t('C4 admin cancel needs 2-step', x like 'Not allowed%', x);
  x := pg_temp.run(s1, format('select public.admin_cancel_registration(%L)', v_reg));
  res := res || pg_temp.t('C5 user cannot use admin cancel', x like 'Not allowed%', x);
  perform pg_temp.run(a_rm, format('select public.admin_cancel_registration(%L, ''Duplicate entry'')', v_reg), 'aal2');
  select count(*) into n from public.registrations where event_id = e1 and user_id = lst and status = 'confirmed';
  res := res || pg_temp.t('C6 admin cancel also moves the line', n = 1, n::text);
  select count(*) into n from public.audit_log where action = 'CANCEL_REGISTRATION' and entity_id = v_reg::text and actor_id = a_rm;
  res := res || pg_temp.t('C7 admin cancel is in the audit log', n = 1, n::text);
  perform pg_temp.run(a_ev, format('with u as (update public.event_registration set capacity = 3 where event_id = %L returning 1) select count(*) from u', e1), 'aal2');
  select status into x from public.registrations where event_id = e1 and user_id = s1 and status <> 'cancelled';
  res := res || pg_temp.t('C8 more seats move the line at once', x = 'confirmed', x);

  -- D. account changes
  update public.profiles set full_name = 'Corrected Name' where user_id = s3;
  select attendee_name into x from public.registrations where event_id = e1 and user_id = s3;
  res := res || pg_temp.t('D1 profile correction reaches the registration', x = 'Corrected Name', x);
  j := pg_temp.reg(s4, e1);
  res := res || pg_temp.t('D2 full again, joins line', j ->> 'status' = 'waitlisted', j::text);
  delete from auth.users where id = s3;
  select string_agg(status || ':' || ended_reason, ',') into x from public.registrations where event_id = e1 and attendee_name = 'Corrected Name';
  res := res || pg_temp.t('D3 removed account gives up its seat', x = 'cancelled:account_removed', x);
  perform private.registration_tick();
  select status into x from public.registrations where event_id = e1 and user_id = s4;
  res := res || pg_temp.t('D4 the minute job fills the freed seat', x = 'confirmed', x);

  -- E. form answers
  insert into public.event_form_fields (event_id, label, field_type, is_required, sort) values (e2, 'College', 'text', true, 1) returning id into f_text;
  insert into public.event_form_fields (event_id, label, field_type, sort) values (e2, 'Age', 'number', 2) returning id into f_num;
  insert into public.event_form_fields (event_id, label, field_type, is_required, options, sort) values (e2, 'Size', 'dropdown', true, '{S,M,L}', 3) returning id into f_drop;
  insert into public.event_form_fields (event_id, label, field_type, options, sort) values (e2, 'Days', 'checkbox', '{Fri,Sat}', 4) returning id into f_multi;
  insert into public.event_form_fields (event_id, label, field_type, is_required, sort) values (e2, 'I agree', 'checkbox', true, 5) returning id into f_ok;
  ans := jsonb_build_object(f_text, ' SU ', f_num, 20, f_drop, 'M', f_multi, '["Fri"]'::jsonb, f_ok, true);
  j := pg_temp.reg(s1, e2, null, ans - f_text::text);
  res := res || pg_temp.t('E1 required answer missing', j ->> 'error' = 'ANSWER_REQUIRED', j::text);
  j := pg_temp.reg(s1, e2, null, ans || jsonb_build_object(f_drop, 'XXL'));
  res := res || pg_temp.t('E2 choice not in the list', j ->> 'error' = 'ANSWER_INVALID', j::text);
  j := pg_temp.reg(s1, e2, null, ans || jsonb_build_object(f_num, 'twenty'));
  res := res || pg_temp.t('E3 text in a number box', j ->> 'error' = 'ANSWER_INVALID', j::text);
  j := pg_temp.reg(s1, e2, null, ans || jsonb_build_object(f_multi, '["Sun"]'::jsonb));
  res := res || pg_temp.t('E4 wrong tick box option', j ->> 'error' = 'ANSWER_INVALID', j::text);
  j := pg_temp.reg(s1, e2, null, ans || jsonb_build_object(f_multi, 'Fri'));
  res := res || pg_temp.t('E5 wrong answer shape', j ->> 'error' = 'ANSWER_INVALID', j::text);
  j := pg_temp.reg(s1, e2, null, ans || jsonb_build_object(f_ok, false));
  res := res || pg_temp.t('E6 required agreement not ticked', j ->> 'error' = 'ANSWER_REQUIRED', j::text);
  j := pg_temp.reg(s1, e2, null, ans);
  select concat_ws(',', jsonb_array_length(answers), answers -> 0 ->> 'label', answers -> 0 ->> 'value') into x
    from public.registrations where event_id = e2 and user_id = s1;
  res := res || pg_temp.t('E7 good answers saved with their labels', j ->> 'status' = 'confirmed' and x = '5,College,SU', coalesce(x, j::text));
  update public.event_registration set allow_self_entered = false where event_id = e2;
  j := pg_temp.reg(s2, e2, null, ans);
  res := res || pg_temp.t('E8 self-entered can be switched off per event', j ->> 'error' = 'NOT_ELIGIBLE_SELF_ENTERED', j::text);
  j := pg_temp.reg(lst, e2, null, ans);
  res := res || pg_temp.t('E9 listed student still allowed', j ->> 'status' = 'confirmed', j::text);

  -- F. teams and price
  insert into public.pass_tiers (event_id, name, price_inr) values (e3, 'Team entry', 500) returning id into t3;
  team := '[{"name":"Member One","phone":"9111111111","gr":"990004"},{"name":"Member Two","phone":"9222222222"}]';
  j := pg_temp.reg(s1, e3, t3, '{}', 'Alpha', team);
  res := res || pg_temp.t('F1 paid booking stays closed until payments exist', j ->> 'error' = 'PAYMENTS_NOT_OPEN', j::text);
  create or replace function private.payments_ready() returns boolean language sql stable set search_path = '' as 'select true';
  j := pg_temp.reg(s1, e3, null, '{}', 'Alpha', team);
  res := res || pg_temp.t('F2 a pass level must be chosen', j ->> 'error' = 'CHOOSE_PASS', j::text);
  j := pg_temp.reg(s1, e3, t3);
  res := res || pg_temp.t('F3 team too small', j ->> 'error' = 'TEAM_SIZE', j::text);
  j := pg_temp.reg(s1, e3, t3, '{}', '  ', team);
  res := res || pg_temp.t('F4 team needs a name', j ->> 'error' = 'TEAM_NAME_REQUIRED', j::text);
  j := pg_temp.reg(s1, e3, t3, '{}', 'Alpha', '[{"name":"Member One","phone":"12"}]');
  res := res || pg_temp.t('F5 bad member details', j ->> 'error' = 'BAD_MEMBER', j::text);
  j := pg_temp.reg(s1, e3, t3, '{}', 'Alpha', '["just a name"]');
  res := res || pg_temp.t('F6 member must be an object', j ->> 'error' = 'BAD_MEMBER', j::text);
  j := pg_temp.reg(s1, e3, t3, '{}', 'Alpha', '[{"name":"Me Again","phone":"9111111111","gr":"990001"}]');
  res := res || pg_temp.t('F7 leader cannot be listed twice', j ->> 'error' = 'DUPLICATE_MEMBER', j::text);
  j := pg_temp.reg(s1, e3, t3, '{}', 'Alpha', team);
  res := res || pg_temp.t('F8 one price for the whole team', j ->> 'status' = 'payment_pending' and j ->> 'amount_inr' = '500', j::text);
  res := res || pg_temp.t('F9 seat is held for a limited time',
    (j ->> 'hold_expires_at')::timestamptz between now() + interval '1 minute' and now() + interval '24 hours', j::text);
  j := pg_temp.reg(s2, e3, t3, '{}', 'Beta', '[{"name":"Member One","phone":"9111111111","gr":"990004"}]');
  res := res || pg_temp.t('F10 a member cannot be in two teams', j ->> 'error' = 'MEMBER_ALREADY_REGISTERED', j::text);
  j := pg_temp.reg(s4, e3, t3, '{}', 'Gamma', '[{"name":"Friend","phone":"9333333333"}]');
  res := res || pg_temp.t('F11 a listed member cannot start another team', j ->> 'error' = 'ALREADY_IN_A_TEAM', j::text);
  j := pg_temp.reg(s2, e3, t3, '{}', 'Beta', '[{"name":"Friend","phone":"9333333333"}]');
  res := res || pg_temp.t('F12 capacity counted in teams', j ->> 'status' = 'waitlisted', j::text);
  x := pg_temp.run(s2, 'select count(*) from public.registration_members');
  res := res || pg_temp.t('F13 users see only their own team members', x = '1', x);
  update public.registrations set hold_expires_at = now() - interval '1 minute' where event_id = e3 and user_id = s1;
  perform private.registration_tick();
  select concat_ws(',', (select status || ':' || ended_reason from public.registrations where event_id = e3 and user_id = s1),
    (select status from public.registrations where event_id = e3 and user_id = s2 and hold_expires_at > now())) into x;
  res := res || pg_temp.t('F14 unpaid hold expires and the next team gets it', x = 'expired:payment_time_over,payment_pending', x);

  -- G. a strict line, counting people (3 seats)
  j := pg_temp.reg(s1, e4, null, '{}', 'Pair One', '[{"name":"Friend A","phone":"9333333331"}]');
  res := res || pg_temp.t('G1 team of two takes two seats', j ->> 'status' = 'confirmed', j::text);
  j := pg_temp.reg(s2, e4, null, '{}', 'Pair Two', '[{"name":"Friend B","phone":"9333333332"}]');
  res := res || pg_temp.t('G2 next pair does not fit', j ->> 'status' = 'waitlisted', j::text);
  j := pg_temp.reg(lst, e4);
  res := res || pg_temp.t('G3 nobody jumps the line', j ->> 'status' = 'waitlisted' and j ->> 'waitlist_position' = '2', j::text);
  j := pg_temp.reg(s4, e4, null, '{}', 'Four', '[{"name":"Aa","phone":"9444444441"},{"name":"Bb","phone":"9444444442"},{"name":"Cc","phone":"9444444443"}]');
  res := res || pg_temp.t('G4 team bigger than the whole event is refused', j ->> 'error' = 'TEAM_BIGGER_THAN_CAPACITY', j::text);
  update public.event_registration set capacity = 1 where event_id = e4;
  select id into v_reg from public.registrations where event_id = e4 and user_id = s1;
  perform pg_temp.run(s1, format('select public.cancel_registration(%L)', v_reg));
  select concat_ws(',', (select status from public.registrations where event_id = e4 and user_id = lst),
    (select status from public.registrations where event_id = e4 and user_id = s2)) into x;
  res := res || pg_temp.t('G5 a team that can never fit does not block the line', x = 'confirmed,waitlisted', x);
  j := pg_temp.reg(lst, e5, null, '{}', null, '[{"name":"Aa","phone":"9444444441"}]');
  res := res || pg_temp.t('G6 solo event refuses a team', j ->> 'error' = 'TEAMS_NOT_ALLOWED', j::text);

  -- H. dates, closing and clean-up
  j := pg_temp.reg(s1, e6);
  res := res || pg_temp.t('H1 draft event is closed', j ->> 'error' = 'REGISTRATION_NOT_AVAILABLE', j::text);
  update public.events set registration_opens_at = now() + interval '1 day' where id = e5;
  j := pg_temp.reg(s1, e5);
  res := res || pg_temp.t('H2 not open yet', j ->> 'error' = 'REGISTRATION_NOT_OPEN', j::text);
  update public.events set registration_opens_at = now() - interval '2 days', registration_closes_at = now() - interval '1 day' where id = e5;
  j := pg_temp.reg(s1, e5);
  res := res || pg_temp.t('H3 already closed', j ->> 'error' = 'REGISTRATION_CLOSED', j::text);
  update public.events set registration_closes_at = null where id = e5;
  update public.event_registration set capacity = 1, waitlist_enabled = false where event_id = e5;
  perform pg_temp.reg(s1, e5);
  j := pg_temp.reg(s2, e5);
  select count(*) into n from public.registrations where event_id = e5;
  res := res || pg_temp.t('H4 full without a waiting list leaves nothing behind', j ->> 'error' = 'EVENT_FULL' and n = 1, j::text || n);
  update public.event_registration set cancel_until = now() - interval '1 minute' where event_id = e5;
  select id into v_reg from public.registrations where event_id = e5 and user_id = s1;
  x := pg_temp.run(s1, format('select public.cancel_registration(%L)', v_reg));
  res := res || pg_temp.t('H5 no cancelling after the cut-off', x = 'CANCEL_CLOSED', x);
  update public.events set status = 'cancelled' where id = e5;
  x := pg_temp.run(s1, format('select i -> ''event'' ->> ''status'' from jsonb_array_elements(public.my_registrations()) i where i ->> ''id'' = %L', v_reg));
  res := res || pg_temp.t('H6 I can still see that my event was cancelled', x = 'cancelled', x);
  update public.events set status = 'draft' where id = e5;
  begin delete from public.events where id = e5; x := 'deleted';
  exception when foreign_key_violation then x := 'kept'; end;
  res := res || pg_temp.t('H7 an event with registrations cannot be deleted', x = 'kept', x);
  begin delete from public.pass_tiers where id = t3; x := 'deleted';
  exception when foreign_key_violation then x := 'kept'; end;
  res := res || pg_temp.t('H8 a used pass level cannot be deleted', x = 'kept', x);
  update public.events set status = 'published' where id = e5;
  update public.event_registration set cancel_until = null, capacity = null where event_id = e5;
  select id into v_reg from public.registrations where event_id = e5 and user_id = s1;
  for n in 1..9 loop
    perform pg_temp.run(s1, format('select public.cancel_registration(%L)', v_reg));
    j := pg_temp.reg(s1, e5);
    v_reg := (j ->> 'id')::uuid;
  end loop;
  perform pg_temp.run(s1, format('select public.cancel_registration(%L)', v_reg));
  j := pg_temp.reg(s1, e5);
  res := res || pg_temp.t('H9 register and cancel loops are limited', j ->> 'error' = 'TOO_MANY_ATTEMPTS', j::text);
  update public.events set starts_at = now() - interval '1 minute', registration_closes_at = null where id = e4;
  perform private.registration_tick();
  select status || ':' || ended_reason into x from public.registrations where event_id = e4 and user_id = s2;
  res := res || pg_temp.t('H10 waiting line closes when the event starts', x = 'expired:waitlist_closed', x);

  raise exception E'TEST RESULTS (rolled back)\n%', res;
end $$;
