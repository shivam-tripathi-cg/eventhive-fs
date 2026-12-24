-- Run on the DEV database only. Rolls itself back and prints results in the error text.
-- Every line must say "ok" or show the expected value.
do $$
declare
  u_uadm uuid := gen_random_uuid(); u_plain uuid := gen_random_uuid(); u_super uuid := gen_random_uuid();
  u_stud uuid := gen_random_uuid(); u_stud2 uuid := gen_random_uuid(); u_guest uuid := gen_random_uuid();
  v_prog uuid; v_reg uuid;
  res text := ''; n int; t text; b boolean; f text;
begin
  insert into auth.users (id,email,aud,role) values
    (u_uadm,'uadm2b@t.test','authenticated','authenticated'),(u_plain,'plain2b@t.test','authenticated','authenticated'),
    (u_super,'super2b@t.test','authenticated','authenticated'),(u_stud,'990001@students.eventhive-su.in','authenticated','authenticated'),
    (u_stud2,'stud2b@t.test','authenticated','authenticated'),(u_guest,'guest2b@t.test','authenticated','authenticated');
  alter table public.admin_staff disable trigger admin_staff_guard;
  delete from public.admin_staff where role='super_admin';
  alter table public.admin_staff enable trigger admin_staff_guard;
  insert into public.admin_staff (user_id,role,permissions) values
    (u_super,'super_admin','{}'),(u_uadm,'admin','{users.manage}'),(u_plain,'admin','{}');
  select id into v_prog from public.programs limit 1;
  insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,email)
    values ('990001','student','Test One','2005-01-01','male',v_prog,'one@t.test') returning id into v_reg;
  insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,email,is_active)
    values ('990002','student','Test Two','2005-01-01','female',v_prog,'two@t.test',false);

  -- A: browsers cannot touch server-only things
  set local role anon;
  begin perform 1 from public.signup_codes; res := res || E'A1 FAIL\n'; exception when insufficient_privilege then res := res || E'A1 ok anon blocked from codes\n'; end;
  begin perform public.hit_rate_limit('x',1,60); res := res || E'A2 FAIL\n'; exception when insufficient_privilege then res := res || E'A2 ok anon cannot call server functions\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',u_stud2,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_stud2::text, true);
  set local role authenticated;
  begin perform 1 from public.signup_codes; res := res || E'A3 FAIL\n'; exception when insufficient_privilege then res := res || E'A3 ok user blocked from codes\n'; end;
  begin perform 1 from public.rate_limits; res := res || E'A4 FAIL\n'; exception when insufficient_privilege then res := res || E'A4 ok user blocked from rate limits\n'; end;
  n := 0;
  foreach f in array array[
    $q$select public.issue_code('signup','1','h')$q$, $q$select public.check_code('signup','1','h')$q$,
    $q$select public.complete_registry_signup(auth.uid(),'990001')$q$,
    $q$select public.create_guest_profile(auth.uid(),'A B','a@b.co','9999999999','2000-01-01','male')$q$,
    $q$select public.submit_verification_request('990009','A B','a@b.co',null,null)$q$,
    $q$select public.server_find_account('a@b.co')$q$, $q$select public.server_revoke_sessions(auth.uid())$q$,
    $q$select public.set_account_blocked(gen_random_uuid(), true)$q$,
    $q$select public.create_unlisted_profile(auth.uid(),'990777','student','A B','a@b.co','9999999999','2000-01-01','male',null)$q$,
    $q$select public.remove_unlisted_account(gen_random_uuid())$q$] loop
    begin execute f; res := res || 'A5 FAIL ' || f || E'\n'; exception when insufficient_privilege then n := n + 1; end;
  end loop;
  res := res || format('A5 normal user refused on %s of 10 functions (expect 10)%s', n, E'\n');
  reset role;

  -- B: codes and limits (as the server)
  set local role service_role;
  res := res || format('B1 limit 2: %s %s %s (expect t t f)%s', public.hit_rate_limit('t:b1',2,600), public.hit_rate_limit('t:b1',2,600), public.hit_rate_limit('t:b1',2,600), E'\n');
  res := res || format('B2 issue first=%s (expect 0), again waits=%s (expect true)%s', public.issue_code('signup','990001','good'), public.issue_code('signup','990001','other') > 0, E'\n');
  res := res || format('B3 wrong=%s (expect wrong)%s', public.check_code('signup','990001','bad'), E'\n');
  res := res || format('B4 right=%s (expect ok), reuse=%s (expect none)%s', public.check_code('signup','990001','good'), public.check_code('signup','990001','good'), E'\n');
  perform public.issue_code('reset','990001','good');
  for n in 1..4 loop perform public.check_code('reset','990001','bad'); end loop;
  res := res || format('B5 5th wrong=%s then right=%s (expect locked locked)%s', public.check_code('reset','990001','bad'), public.check_code('reset','990001','good'), E'\n');
  perform public.issue_code('guest','g@t.test','good');
  update public.signup_codes set expires_at = now() - interval '1 second' where target='g@t.test';
  res := res || format('B6 old code=%s (expect expired)%s', public.check_code('guest','g@t.test','good'), E'\n');

  -- C: registry signup
  perform public.complete_registry_signup(u_stud,'990001');
  select account_type||'|'||gr_number||'|'||full_name||'|'||email||'|'||(program_name is not null)::text||'|'||(registry_id is not null)::text into t from public.profiles where user_id=u_stud;
  res := res || format('C1 profile=%s (expect student|990001|Test One|one@t.test|true|true)%s', t, E'\n');
  select (claimed_by = u_stud)::text into t from public.registry_people where id=v_reg;
  res := res || format('C2 registry claimed=%s (expect true)%s', t, E'\n');
  begin perform public.complete_registry_signup(u_stud2,'990001'); res := res || E'C3 FAIL\n'; exception when others then res := res || format('C3 ok second claim refused (%s)%s', sqlerrm, E'\n'); end;
  begin perform public.complete_registry_signup(u_stud2,'990002'); res := res || E'C4 FAIL\n'; exception when others then res := res || format('C4 ok inactive refused (%s)%s', sqlerrm, E'\n'); end;
  begin perform public.create_guest_profile(u_guest,'Guest G','guest2b@t.test','abc','2000-01-01','male'); res := res || E'C5 FAIL\n'; exception when others then res := res || E'C5 ok bad phone refused\n'; end;
  perform public.create_guest_profile(u_guest,'Guest G','Guest2b@T.test','+91 98765 43210','2000-01-01','male');
  res := res || E'C6 ok guest profile created\n';
  perform public.submit_verification_request('990009','New Person','New@T.test','','hello');
  perform public.submit_verification_request('990009','New Person','new@t.test',null,null);
  select count(*) into n from public.verification_requests where gr_number='990009';
  res := res || format('C7 duplicate request stored %s time (expect 1)%s', n, E'\n');
  res := res || format('C8 find account staff=%s (expect true), unknown=%s (expect true)%s',
    public.server_find_account('UADM2B@t.test')->>'is_staff', public.server_find_account('nobody@t.test') is null, E'\n');
  reset role;

  -- D: blocking
  insert into auth.sessions (id, user_id, created_at, updated_at) values (gen_random_uuid(), u_stud, now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub',u_uadm,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_uadm::text, true);
  set local role authenticated;
  begin perform public.set_account_blocked(u_stud,true); res := res || E'D1 FAIL\n'; exception when insufficient_privilege then res := res || E'D1 ok blocking needs 2-step\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',u_uadm,'role','authenticated','aal','aal2')::text, true);
  set local role authenticated;
  begin perform public.set_account_blocked(u_super,true); res := res || E'D2 FAIL\n'; exception when others then res := res || E'D2 ok cannot block the super admin\n'; end;
  begin perform public.set_account_blocked(u_uadm,true); res := res || E'D3 FAIL\n'; exception when others then res := res || E'D3 ok cannot block yourself\n'; end;
  perform public.set_account_blocked(u_stud,true);
  begin update public.profiles set email='x@y.zz' where user_id=u_guest; res := res || E'D4 FAIL\n'; exception when insufficient_privilege then res := res || E'D4 ok guest email is locked\n'; end;
  begin update public.profiles set is_active=false where user_id=u_guest; res := res || E'D5 FAIL\n'; exception when insufficient_privilege then res := res || E'D5 ok is_active is locked\n'; end;
  begin update public.profiles set blocked_at=now() where user_id=u_guest; res := res || E'D6 FAIL\n'; exception when insufficient_privilege then res := res || E'D6 ok blocked_at only through the function\n'; end;
  begin update public.profiles set phone='' where user_id=u_guest; res := res || E'D7 FAIL\n'; exception when others then res := res || E'D7 ok guest phone cannot be blanked\n'; end;
  update public.profiles set full_name='Guest Fixed' where user_id=u_guest; get diagnostics n = row_count;
  res := res || format('D8 guest edit rows=%s (expect 1)%s', n, E'\n');
  reset role;
  select (banned_until > now())::text into t from auth.users where id=u_stud;
  select count(*) into n from auth.sessions where user_id=u_stud;
  res := res || format('D9 blocked: banned=%s (expect true), sessions=%s (expect 0)%s', t, n, E'\n');
  set local role authenticated;
  perform public.set_account_blocked(u_stud,false);
  reset role;
  select (banned_until is null)::text into t from auth.users where id=u_stud;
  res := res || format('D10 unblocked=%s (expect true)%s', t, E'\n');
  update public.registry_people set is_active=false where id=v_reg;
  select (banned_until > now())::text into t from auth.users where id=u_stud;
  res := res || format('D11 inactive in registry bans login=%s (expect true)%s', t, E'\n');
  update public.registry_people set is_active=true where id=v_reg;
  select (banned_until is null)::text into t from auth.users where id=u_stud;
  res := res || format('D12 active again=%s (expect true)%s', t, E'\n');
  select count(*) into n from public.audit_log where action in ('BLOCK_ACCOUNT','UNBLOCK_ACCOUNT') and entity_id=u_stud::text;
  res := res || format('D13 block audit rows=%s (expect 2)%s', n, E'\n');

  -- E: correction request limit
  perform set_config('request.jwt.claims', json_build_object('sub',u_stud,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_stud::text, true);
  set local role authenticated;
  for n in 1..3 loop insert into public.profile_correction_requests (message) values ('Please correct my phone number'); end loop;
  begin insert into public.profile_correction_requests (message) values ('One more request please'); res := res || E'E1 FAIL\n'; exception when others then res := res || E'E1 ok 4th open request refused\n'; end;
  reset role;

  raise exception E'TEST RESULTS (rolled back)\n%', res;
end $$;
