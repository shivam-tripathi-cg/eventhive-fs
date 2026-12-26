-- DEV only. Rolls itself back; results are in the error text.
do $$
declare u uuid := gen_random_uuid(); n int; res text := '';
begin
  insert into auth.users (id,email,aud,role) values (u,'s@t.test','authenticated','authenticated');
  insert into public.admin_staff (user_id,role,permissions) values (u,'admin','{content.manage}');
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub',u,'aal','aal2')::text, true);
  set local role authenticated;
  update public.site_settings set value = null where key = 'featured_event_id';
  get diagnostics n = row_count;
  res := case when n = 1 then 'S1 ok' else 'S1 FAIL' end;
  select count(*) into n from public.site_settings where key = 'featured_event_id' and value = 'null'::jsonb;
  res := res || case when n = 1 then ', S2 ok' else ', S2 FAIL' end;
  reset role;
  set local role anon;
  select count(*) into n from public.site_settings where key like 'home\_step\_%';
  res := res || case when n = 3 then ', S3 ok' else ', S3 FAIL' end;
  reset role;
  raise exception 'TEST RESULTS (rolled back) %', res;
end $$;
