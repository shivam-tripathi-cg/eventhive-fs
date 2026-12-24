-- Run on the DEV database only. Rolls itself back and prints results in the error text.
do $$
declare
  u_uadm uuid := gen_random_uuid(); u_aal1 uuid := gen_random_uuid(); u_super uuid := gen_random_uuid();
  u_stud uuid := gen_random_uuid(); u_self uuid := gen_random_uuid(); u_self2 uuid := gen_random_uuid(); u_guest uuid := gen_random_uuid();
  v_prog uuid; v_prog_off uuid; v_reg uuid;
  res text := ''; n int; t text;
begin
  insert into auth.users (id,email,aud,role) values
    (u_uadm,'uadm3@t.test','authenticated','authenticated'),(u_aal1,'aal13@t.test','authenticated','authenticated'),
    (u_super,'super3@t.test','authenticated','authenticated'),(u_stud,'990101@students.eventhive-su.in','authenticated','authenticated'),
    (u_self,'990201@students.eventhive-su.in','authenticated','authenticated'),(u_self2,'990202@students.eventhive-su.in','authenticated','authenticated'),
    (u_guest,'guest3@t.test','authenticated','authenticated');
  alter table public.admin_staff disable trigger admin_staff_guard;
  delete from public.admin_staff where role='super_admin';
  alter table public.admin_staff enable trigger admin_staff_guard;
  insert into public.admin_staff (user_id,role,permissions) values (u_super,'super_admin','{}'),(u_uadm,'admin','{users.manage}');
  select id into v_prog from public.programs where is_active order by sort limit 1;
  insert into public.programs (name, sort, is_active) values ('Hidden Test Program', 999, false) returning id into v_prog_off;
  insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,email)
    values ('990101','student','Listed One','2005-01-01','male',v_prog,'listed@t.test') returning id into v_reg;
  perform set_config('request.jwt.claims', json_build_object('sub',u_stud,'role','service_role')::text, true);
  insert into public.profiles (user_id,account_type,registry_id,gr_number,full_name,email,program_name)
    values (u_stud,'student',v_reg,'990101','Listed One','listed@t.test',(select name from public.programs where id=v_prog));
  insert into public.profiles (user_id,account_type,full_name,email,phone,date_of_birth,gender)
    values (u_guest,'guest','Guest Three','guest3@t.test','+91 98765 43210','2000-01-01','male');

  -- A: departments are gone
  res := res || format('A1 departments table exists=%s (expect false)%s', to_regclass('public.departments') is not null, E'\n');
  select count(*) into n from information_schema.columns where table_schema='public' and column_name in ('department_id','department_name');
  res := res || format('A2 department columns left=%s (expect 0)%s', n, E'\n');

  -- B: visitors can read active programs and nothing more
  set local role anon;
  select count(*) into n from public.programs;
  res := res || format('B1 anon sees %s programs, hidden one visible=%s (expect >0, false)%s', n, exists (select 1 from public.programs where id = v_prog_off), E'\n');
  begin perform is_active from public.programs; res := res || E'B2 FAIL\n'; exception when insufficient_privilege then res := res || E'B2 ok anon cannot read is_active\n'; end;
  begin insert into public.programs(name) values ('x'); res := res || E'B3 FAIL\n'; exception when insufficient_privilege then res := res || E'B3 ok anon cannot add programs\n'; end;
  begin perform public.create_unlisted_profile(u_self,'990201','student','A B','a@b.co','9876543210','2000-01-01','male',v_prog); res := res || E'B4 FAIL\n'; exception when insufficient_privilege then res := res || E'B4 ok anon cannot create profiles\n'; end;
  reset role;

  -- C: creating unlisted profiles (as the server)
  set local role service_role;
  perform public.create_unlisted_profile(u_self,'990201','student','  Priya Shah ','Priya@T.test','98765 43210','2004-02-03','female',v_prog);
  select account_type||'|'||gr_number||'|'||full_name||'|'||email||'|'||(registry_id is null)::text||'|'||(program_name is not null)::text into t from public.profiles where user_id=u_self;
  res := res || format('C1 profile=%s (expect student|990201|Priya Shah|priya@t.test|true|true)%s', t, E'\n');
  begin perform public.create_unlisted_profile(u_self2,'990101','student','A B','a@b.co','9876543210','2000-01-01','male',v_prog); res := res || E'C2 FAIL\n'; exception when others then res := res || format('C2 ok listed GR refused (%s)%s', sqlerrm, E'\n'); end;
  begin perform public.create_unlisted_profile(u_self2,'990202','student','A B','a@b.co','9876543210','2000-01-01','male',null); res := res || E'C3 FAIL\n'; exception when others then res := res || format('C3 ok student without program refused (%s)%s', sqlerrm, E'\n'); end;
  begin perform public.create_unlisted_profile(u_self2,'990202','student','A B','a@b.co','9876543210','2000-01-01','male',v_prog_off); res := res || E'C4 FAIL\n'; exception when others then res := res || format('C4 ok hidden program refused (%s)%s', sqlerrm, E'\n'); end;
  begin perform public.create_unlisted_profile(u_self2,'990201','student','A B','a@b.co','9876543210','2000-01-01','male',v_prog); res := res || E'C5 FAIL\n'; exception when unique_violation then res := res || E'C5 ok second account for the same GR refused\n'; end;
  begin perform public.create_unlisted_profile(u_self2,'990202','student','A B','a@b.co','abc','2000-01-01','male',v_prog); res := res || E'C6 FAIL\n'; exception when others then res := res || E'C6 ok bad phone refused\n'; end;
  begin perform public.create_unlisted_profile(u_self2,'990202','student','A B','a@b.co','9876543210','2999-01-01','male',v_prog); res := res || E'C7 FAIL\n'; exception when others then res := res || E'C7 ok future date of birth refused\n'; end;
  begin perform public.create_unlisted_profile(u_self2,'99020','student','A B','a@b.co','9876543210','2000-01-01','male',v_prog); res := res || E'C8 FAIL\n'; exception when others then res := res || E'C8 ok 5-digit GR refused\n'; end;
  perform public.create_unlisted_profile(u_self2,'990202','faculty','Prof Two','prof@t.test','9876543210','1980-01-01','male',null);
  res := res || E'C9 ok faculty needs no program\n';
  perform public.issue_code('self','990201|priya@t.test','h');
  res := res || E'C10 ok code purpose self accepted\n';
  reset role;

  -- D: admin editing (users.manage + 2-step)
  perform set_config('request.jwt.claims', json_build_object('sub',u_uadm,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_uadm::text, true);
  set local role authenticated;
  update public.profiles set full_name='Priya S Shah', program_name='Edited Program' where user_id=u_self; get diagnostics n = row_count;
  res := res || format('D1 edit unlisted rows=%s (expect 1)%s', n, E'\n');
  update public.profiles set full_name='Hacked' where user_id=u_stud; get diagnostics n = row_count;
  res := res || format('D2 edit registry person rows=%s (expect 0)%s', n, E'\n');
  update public.profiles set full_name='Guest Edited' where user_id=u_guest; get diagnostics n = row_count;
  res := res || format('D3 edit guest rows=%s (expect 1)%s', n, E'\n');
  begin update public.profiles set email='x@y.zz' where user_id=u_self; res := res || E'D4 FAIL\n'; exception when insufficient_privilege then res := res || E'D4 ok email stays locked\n'; end;
  begin update public.profiles set phone='' where user_id=u_self; res := res || E'D5 FAIL\n'; exception when others then res := res || E'D5 ok phone cannot be blanked\n'; end;
  reset role;
  select count(*) into n from public.audit_log where entity='profiles' and entity_id=u_self::text;
  res := res || format('D6 audit rows for the edit=%s (expect 1)%s', n, E'\n');

  -- E: removing unlisted accounts
  set local role authenticated;
  begin perform public.remove_unlisted_account(u_stud); res := res || E'E1 FAIL\n'; exception when others then res := res || format('E1 ok listed person refused (%s)%s', sqlerrm, E'\n'); end;
  begin perform public.remove_unlisted_account(u_guest); res := res || E'E2 FAIL\n'; exception when others then res := res || E'E2 ok guest refused\n'; end;
  begin perform public.remove_unlisted_account(u_super); res := res || E'E3 FAIL\n'; exception when others then res := res || E'E3 ok staff refused\n'; end;
  begin perform public.remove_unlisted_account(u_uadm); res := res || E'E4 FAIL\n'; exception when others then res := res || E'E4 ok yourself refused\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',u_uadm,'role','authenticated','aal','aal1')::text, true);
  set local role authenticated;
  begin perform public.remove_unlisted_account(u_self2); res := res || E'E5 FAIL\n'; exception when insufficient_privilege then res := res || E'E5 ok needs 2-step\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',u_stud,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_stud::text, true);
  set local role authenticated;
  begin perform public.remove_unlisted_account(u_self2); res := res || E'E6 FAIL\n'; exception when insufficient_privilege then res := res || E'E6 ok normal user refused\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',u_uadm,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_uadm::text, true);

  -- F: GR number guard on the registry (before the unlisted account is removed)
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,email) values ('990202','student','Late Add','2005-01-01','male',v_prog,'late@t.test');
    res := res || E'F1 FAIL\n'; exception when others then res := res || format('F1 ok registry refuses a GR used by an unlisted account (%s)%s', left(sqlerrm, 60), E'\n'); end;
  set local role authenticated;
  perform public.remove_unlisted_account(u_self2);
  reset role;
  select count(*) into n from public.profiles where user_id=u_self2;
  res := res || format('E7 profile left after removal=%s (expect 0)%s', n, E'\n');
  select count(*) into n from auth.users where id=u_self2;
  res := res || format('E8 login left after removal=%s (expect 0)%s', n, E'\n');
  select count(*) into n from public.audit_log where action='REMOVE_ACCOUNT' and entity_id=u_self2::text;
  res := res || format('E9 removal audit rows=%s (expect 1)%s', n, E'\n');
  insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,email) values ('990202','student','Late Add','2005-01-01','male',v_prog,'late@t.test');
  res := res || E'F2 ok after removal the GR can be added to the list\n';

  -- G: program rename reaches listed people only
  update public.programs set name = 'Renamed Program X' where id = v_prog;
  select program_name into t from public.profiles where user_id=u_stud;
  res := res || format('G1 listed person program after rename=%s (expect Renamed Program X)%s', t, E'\n');
  select program_name into t from public.profiles where user_id=u_self;
  res := res || format('G2 unlisted person program after rename=%s (expect Edited Program)%s', t, E'\n');

  raise exception E'TEST RESULTS (rolled back)\n%', res;
end $$;
