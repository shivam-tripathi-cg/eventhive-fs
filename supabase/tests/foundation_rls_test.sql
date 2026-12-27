-- Run on the DEV database only. The block rolls itself back and reports results in the error text.
-- Expected: every line says "ok" or shows the expected number.
do $$
declare
  u_super uuid := gen_random_uuid(); u_admin uuid := gen_random_uuid(); u_admin2 uuid := gen_random_uuid();
  u_user uuid := gen_random_uuid(); u_new uuid := gen_random_uuid();
  res text := ''; n int; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (u_super,'super@t.test','authenticated','authenticated'),
    (u_admin,'admin@t.test','authenticated','authenticated'),
    (u_admin2,'admin2@t.test','authenticated','authenticated'),
    (u_user,'user@t.test','authenticated','authenticated'),
    (u_new,'new@t.test','authenticated','authenticated');
  insert into public.admin_staff (user_id, role, permissions) values
    (u_super,'super_admin','{}'), (u_admin,'admin','{content.manage}'), (u_admin2,'admin','{}');

  -- T1 anonymous visitor
  set local role anon;
  select count(*) into n from public.site_settings;
  res := res || format('T1  anon sees %s settings (expect 11 public)%s', n, E'\n');
  begin perform 1 from public.admin_staff; res := res || E'T1b FAIL anon read admin_staff\n';
  exception when insufficient_privilege then res := res || E'T1b ok anon blocked from admin_staff\n'; end;
  begin perform 1 from public.audit_log; res := res || E'T1c FAIL anon read audit_log\n';
  exception when insufficient_privilege then res := res || E'T1c ok anon blocked from audit_log\n'; end;
  reset role;

  -- T2 normal signed-in user
  perform set_config('request.jwt.claims', json_build_object('sub',u_user,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_user::text, true);
  set local role authenticated;
  select count(*) into n from public.admin_staff;   res := res || format('T2a user sees %s staff rows (expect 0)%s', n, E'\n');
  select count(*) into n from public.audit_log;     res := res || format('T2b user sees %s audit rows (expect 0)%s', n, E'\n');
  select count(*) into n from public.site_settings; res := res || format('T2c user sees %s settings (expect 11)%s', n, E'\n');
  begin insert into public.site_settings(key,value) values ('hack','1'); res := res || E'T2d FAIL user inserted a setting\n';
  exception when insufficient_privilege then res := res || E'T2d ok user cannot insert settings\n'; end;
  j := public.my_admin_access(); res := res || format('T2e my_admin_access for user = %s%s', j, E'\n');
  reset role;

  -- T3 admin with content.manage but no 2-step (aal1)
  perform set_config('request.jwt.claims', json_build_object('sub',u_admin,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_admin::text, true);
  set local role authenticated;
  update public.site_settings set value='"Hacked"' where key='brand_name'; get diagnostics n = row_count;
  res := res || format('T3  aal1 admin updated %s rows (expect 0)%s', n, E'\n');
  reset role;

  -- T4 same admin with 2-step (aal2)
  perform set_config('request.jwt.claims', json_build_object('sub',u_admin,'role','authenticated','aal','aal2')::text, true);
  set local role authenticated;
  update public.site_settings set value='"EventHive Test"' where key='brand_name'; get diagnostics n = row_count;
  res := res || format('T4a aal2 admin updated %s rows (expect 1)%s', n, E'\n');
  select count(*) into n from public.site_settings where not is_public; res := res || format('T4b content admin sees %s private settings (expect 4)%s', n, E'\n');
  begin insert into public.admin_staff(user_id,role) values (u_new,'admin'); res := res || E'T4c FAIL plain admin added staff\n';
  exception when insufficient_privilege then res := res || E'T4c ok plain admin cannot add staff\n'; end;
  reset role;

  -- T5 admin with no permissions (aal2)
  perform set_config('request.jwt.claims', json_build_object('sub',u_admin2,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_admin2::text, true);
  set local role authenticated;
  update public.site_settings set value='"X"' where key='brand_name'; get diagnostics n = row_count;
  res := res || format('T5a no-permission admin updated %s rows (expect 0)%s', n, E'\n');
  select count(*) into n from public.site_settings where not is_public; res := res || format('T5b no-permission admin sees %s private settings (expect 0)%s', n, E'\n');
  select count(*) into n from public.admin_staff; res := res || format('T5c admin2 sees %s staff rows (expect 1 = self)%s', n, E'\n');
  reset role;

  -- T6 super admin without, then with 2-step
  perform set_config('request.jwt.claims', json_build_object('sub',u_super,'role','authenticated','aal','aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_super::text, true);
  set local role authenticated;
  begin insert into public.admin_staff(user_id,role,permissions) values (u_new,'admin','{events.manage}'); res := res || E'T6a FAIL super admin without 2-step added staff\n';
  exception when insufficient_privilege then res := res || E'T6a ok super admin blocked without 2-step\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub',u_super,'role','authenticated','aal','aal2')::text, true);
  set local role authenticated;
  insert into public.admin_staff(user_id,role,permissions) values (u_new,'admin','{events.manage,payments.approve}');
  res := res || E'T6b ok super admin with 2-step added an admin\n';
  begin insert into public.admin_staff(user_id,role) values (u_user,'super_admin'); res := res || E'T6c FAIL second super admin created\n';
  exception when others then res := res || E'T6c ok second super admin refused\n'; end;
  begin update public.admin_staff set permissions='{hack.everything}' where user_id=u_new; res := res || E'T6d FAIL unknown permission accepted\n';
  exception when others then res := res || E'T6d ok unknown permission refused\n'; end;
  j := public.my_admin_access(); res := res || format('T6e super admin access role=%s perms=%s%s', j->>'role', jsonb_array_length(j->'permissions'), E'\n');
  reset role;

  -- T7 guard triggers (project owner, no JWT)
  perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  begin delete from public.admin_staff where user_id=u_super; res := res || E'T7a FAIL super admin deleted\n';
  exception when others then res := res || E'T7a ok super admin cannot be deleted\n'; end;
  begin update public.admin_staff set is_active=false where user_id=u_super; res := res || E'T7b FAIL super admin disabled\n';
  exception when others then res := res || E'T7b ok super admin cannot be disabled\n'; end;
  begin update public.admin_staff set role='super_admin' where user_id=u_admin; res := res || E'T7c FAIL admin promoted directly\n';
  exception when others then res := res || E'T7c ok direct promotion refused\n'; end;
  begin delete from auth.users where id=u_super; res := res || E'T7d FAIL auth user of a staff member deleted\n';
  exception when foreign_key_violation then res := res || E'T7d ok staff login cannot be deleted\n'; end;

  -- T8 transfer of the super admin role
  perform set_config('request.jwt.claims', json_build_object('sub',u_super,'role','authenticated','aal','aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_super::text, true);
  set local role authenticated;
  perform public.transfer_super_admin(u_admin);
  reset role;
  select count(*) into n from public.admin_staff where role='super_admin'; res := res || format('T8a super admins after transfer = %s (expect 1)%s', n, E'\n');
  select count(*) into n from public.admin_staff where role='super_admin' and user_id=u_admin; res := res || format('T8b new super admin is the chosen admin = %s (expect 1)%s', n, E'\n');

  -- T9 audit trail
  select count(*) into n from public.audit_log where entity='site_settings' and action='UPDATE'; res := res || format('T9a audit rows for settings update = %s (expect 1)%s', n, E'\n');
  select count(*) into n from public.audit_log where action='TRANSFER_SUPER_ADMIN'; res := res || format('T9b audit rows for transfer = %s (expect 1)%s', n, E'\n');

  raise exception E'TEST RESULTS (rolled back)\n%', res;
end $$;
