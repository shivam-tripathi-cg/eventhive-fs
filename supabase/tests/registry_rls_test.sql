-- Run on the DEV database only. Rolls itself back and prints results in the error text.
-- Every line must say "ok" or show the expected number.
do $$
declare
  u_stud uuid := gen_random_uuid(); u_plain uuid := gen_random_uuid(); u_uadm uuid := gen_random_uuid();
  u_user uuid := gen_random_uuid(); u_guest uuid := gen_random_uuid(); u_super uuid := gen_random_uuid();
  v_prog uuid; v_dept uuid; v_reg uuid; v_reg2 uuid; v_corr uuid;
  res text := ''; n int; t text;
begin
  insert into auth.users (id,email,aud,role) values
    (u_stud,'stud@t.test','authenticated','authenticated'),(u_plain,'plain@t.test','authenticated','authenticated'),
    (u_uadm,'uadm@t.test','authenticated','authenticated'),(u_user,'user@t.test','authenticated','authenticated'),
    (u_guest,'guest@t.test','authenticated','authenticated'),(u_super,'super2@t.test','authenticated','authenticated');
  -- the test swaps the real super admin for a fake one inside this transaction (rolled back at the end)
  alter table public.admin_staff disable trigger admin_staff_guard;
  delete from public.admin_staff where role='super_admin';
  alter table public.admin_staff enable trigger admin_staff_guard;
  insert into public.admin_staff (user_id,role,permissions) values
    (u_super,'super_admin','{}'),(u_stud,'admin','{students.manage}'),(u_plain,'admin','{}'),(u_uadm,'admin','{users.manage}');
  select id into v_prog from public.programs where name='B.Tech CSE';
  select id into v_dept from public.departments where name='Computer Science & Engineering';

  set local role anon;
  begin perform 1 from public.registry_people; res := res || E'R1a FAIL\n'; exception when insufficient_privilege then res := res || E'R1a ok anon blocked from registry\n'; end;
  begin perform 1 from public.profiles; res := res || E'R1b FAIL\n'; exception when insufficient_privilege then res := res || E'R1b ok anon blocked from profiles\n'; end;
  begin perform 1 from public.admin_staff; res := res || E'R1c FAIL\n'; exception when insufficient_privilege then res := res || E'R1c ok anon blocked from admin_staff\n'; end;
  select count(*) into n from public.site_settings; res := res || format('R1d anon sees %s public settings (expect 8)%s', n, E'\n');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub',u_user,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_user::text, true);
  set local role authenticated;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,department_id,email) values ('X1','student','Test User','2005-01-01','male',v_prog,v_dept,'a@b.co'); res := res || E'R2a FAIL\n'; exception when insufficient_privilege then res := res || E'R2a ok user cannot add to registry\n'; end;
  begin insert into public.verification_requests(gr_number,full_name,email) values ('X1','T','a@b.co'); res := res || E'R2b FAIL\n'; exception when insufficient_privilege then res := res || E'R2b ok verification requests only via server\n'; end;
  begin insert into public.audit_log(actor_id,action,entity) values (u_user,'FAKE','x'); res := res || E'R2c FAIL\n'; exception when insufficient_privilege then res := res || E'R2c ok audit log is write-protected\n'; end;
  begin delete from public.audit_log; res := res || E'R2d FAIL\n'; exception when insufficient_privilege then res := res || E'R2d ok audit log cannot be deleted\n'; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub',u_stud,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_stud::text, true);
  set local role authenticated;
  insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,department_id,email,phone)
    values (' 123 456 ','student','  Asha Patel ','2005-03-04','female',v_prog,v_dept,'  Asha@Example.COM ','  ') returning id into v_reg;
  select gr_number||'|'||email||'|'||coalesce(phone,'null')||'|'||full_name into t from public.registry_people where id=v_reg;
  res := res || format('R5a normalised = %s (expect 123456|asha@example.com|null|Asha Patel)%s', t, E'\n');
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,program_id,department_id,email) values ('123456','student','Dup','2005-01-01','male',v_prog,v_dept,'d@e.fg'); res := res || E'R5b FAIL\n'; exception when unique_violation then res := res || E'R5b ok duplicate GR refused\n'; end;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('123457','student','No Program','2005-01-01','male',v_dept,'d@e.fg'); res := res || E'R5c FAIL\n'; exception when check_violation then res := res || E'R5c ok student needs a program\n'; end;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('12345','faculty','Bad Gr','1980-01-01','male',v_dept,'d@e.fg'); res := res || E'R5d FAIL\n'; exception when check_violation then res := res || E'R5d ok 5-digit GR refused\n'; end;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('AB1234','faculty','Letters','1980-01-01','male',v_dept,'d@e.fg'); res := res || E'R5j FAIL\n'; exception when check_violation then res := res || E'R5j ok GR with letters refused\n'; end;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('1234567','faculty','Seven','1980-01-01','male',v_dept,'d@e.fg'); res := res || E'R5k FAIL\n'; exception when check_violation then res := res || E'R5k ok 7-digit GR refused\n'; end;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('123458','faculty','Future Baby','2999-01-01','male',v_dept,'d@e.fg'); res := res || E'R5e FAIL\n'; exception when others then res := res || E'R5e ok future date of birth refused\n'; end;
  begin insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('123459','faculty','Bad Mail','1980-01-01','male',v_dept,'not-an-email'); res := res || E'R5f FAIL\n'; exception when check_violation then res := res || E'R5f ok bad email refused\n'; end;
  insert into public.registry_people(gr_number,kind,full_name,date_of_birth,gender,department_id,email) values ('123460','faculty','Prof Rao','1975-05-05','male',v_dept,'rao@example.com') returning id into v_reg2;
  begin update public.registry_people set claimed_by = u_user where id = v_reg; res := res || E'R5h FAIL\n'; exception when insufficient_privilege then res := res || E'R5h ok admin cannot set claimed_by\n'; end;
  begin update public.registry_people set created_by = u_user where id = v_reg; res := res || E'R5i FAIL\n'; exception when insufficient_privilege then res := res || E'R5i ok admin cannot rewrite created_by\n'; end;
  reset role;

  update public.registry_people set claimed_by = u_user, claimed_at = now() where id = v_reg;
  insert into public.profiles (user_id,account_type,registry_id,gr_number,full_name,email,date_of_birth,gender,program_name,department_name)
    values (u_user,'student',v_reg,'123456','Asha Patel','asha@example.com','2005-03-04','female','B.Tech CSE','Computer Science & Engineering');
  insert into public.profiles (user_id,account_type,full_name,email,organization) values (u_guest,'guest','Guest One','guest@example.com','Other College');
  perform set_config('request.jwt.claims', json_build_object('sub',u_stud,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_stud::text, true);
  set local role authenticated;
  begin update public.registry_people set gr_number='999999' where id=v_reg; res := res || E'R6a FAIL\n'; exception when others then res := res || E'R6a ok GR locked after signup\n'; end;
  update public.registry_people set full_name='Asha R Patel', is_active=false where id=v_reg;
  delete from public.registry_people where id=v_reg; get diagnostics n = row_count; res := res || format('R6b deleted %s claimed rows (expect 0)%s', n, E'\n');
  delete from public.registry_people where id=v_reg2; get diagnostics n = row_count; res := res || format('R6c deleted %s unclaimed rows (expect 1)%s', n, E'\n');
  update public.programs set name='B.Tech Computer Science' where id=v_prog;
  reset role;
  select full_name||'|'||is_active::text||'|'||program_name into t from public.profiles where user_id=u_user;
  res := res || format('R6d profile follows registry = %s (expect Asha R Patel|false|B.Tech Computer Science)%s', t, E'\n');

  perform set_config('request.jwt.claims', json_build_object('sub',u_user,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_user::text, true);
  set local role authenticated;
  select count(*) into n from public.profiles; res := res || format('R7a user sees %s profiles (expect 1)%s', n, E'\n');
  update public.profiles set full_name='Hacked' where user_id=u_user; get diagnostics n = row_count; res := res || format('R7b user edited own profile rows=%s (expect 0)%s', n, E'\n');
  begin update public.profiles set account_type='guest' where user_id=u_user; res := res || E'R7c FAIL\n'; exception when insufficient_privilege then res := res || E'R7c ok account type is locked\n'; end;
  insert into public.profile_correction_requests (message) values ('My date of birth is wrong, please fix') returning id into v_corr;
  res := res || E'R7d ok user can send a correction request\n';
  begin insert into public.profile_correction_requests (user_id, message) values (u_guest, 'Pretending to be someone else'); res := res || E'R7e FAIL\n'; exception when insufficient_privilege then res := res || E'R7e ok cannot send a request as someone else\n'; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub',u_uadm,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_uadm::text, true);
  set local role authenticated;
  update public.profiles set full_name='Guest One Fixed' where user_id=u_guest; get diagnostics n = row_count; res := res || format('R8a admin edited guest profile rows=%s (expect 1)%s', n, E'\n');
  update public.profiles set full_name='Edited' where user_id=u_user; get diagnostics n = row_count; res := res || format('R8b admin edited student profile rows=%s (expect 0)%s', n, E'\n');
  update public.profile_correction_requests set status='resolved' where id=v_corr;
  reset role;
  select (handled_by = u_uadm)::text into t from public.profile_correction_requests where id=v_corr; res := res || format('R8c handled_by stamped = %s (expect true)%s', t, E'\n');

  raise exception E'TEST RESULTS (rolled back)\n%', res;
end $$;
