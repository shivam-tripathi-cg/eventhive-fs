-- DEV only. Rolls itself back; results are in the error text.
do $$
declare u uuid := gen_random_uuid(); res text := '';
begin
  insert into auth.users (id,email,aud,role) values (u,'m@t.test','authenticated','authenticated');
  insert into public.admin_staff (user_id,role,permissions) values (u,'admin','{events.manage}');
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub',u,'aal','aal1')::text, true);
  set local role authenticated;
  begin insert into storage.objects (bucket_id,name) values ('event-media','zz1.webp'); res := 'M1 FAIL';
  exception when insufficient_privilege then res := 'M1 ok'; end;
  perform set_config('request.jwt.claims', json_build_object('sub',u,'aal','aal2')::text, true);
  insert into storage.objects (bucket_id,name) values ('event-media','zz2.webp'); res := res || ', M2 ok';
  reset role;
  raise exception 'TEST RESULTS (rolled back) %', res;
end $$;
