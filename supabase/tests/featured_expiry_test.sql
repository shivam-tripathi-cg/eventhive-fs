-- DEV only. Rolls itself back; results are in the error text.
do $$
declare u uuid := gen_random_uuid(); c uuid; past uuid; soon uuid; n int; res text := '';
begin
  insert into auth.users (id,email,aud,role) values (u,'f@t.test','authenticated','authenticated');
  insert into public.admin_staff (user_id,role,permissions) values (u,'admin','{content.manage}');
  select id into c from public.event_categories limit 1;
  insert into public.events (slug,title,summary,venue,category_id,status,starts_at,ends_at)
    values ('zz-past','Past one','x','Hall',c,'published',now()-interval '2 day',now()-interval '1 day') returning id into past;
  insert into public.events (slug,title,summary,venue,category_id,status,starts_at,ends_at)
    values ('zz-soon','Soon one','x','Hall',c,'published',now()+interval '1 day',now()+interval '2 day') returning id into soon;
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub',u,'aal','aal2')::text, true);
  set local role authenticated;
  begin update public.site_settings set value = to_jsonb(past::text) where key='featured_event_id'; res := 'F1 FAIL';
  exception when check_violation then res := 'F1 ok'; end;
  update public.site_settings set value = to_jsonb(soon::text) where key='featured_event_id';
  get diagnostics n = row_count;
  res := res || case when n = 1 then ', F2 ok' else ', F2 FAIL' end;
  reset role;
  perform private.expire_featured_event();
  select count(*) into n from public.site_settings where key='featured_event_id' and value = to_jsonb(soon::text);
  res := res || case when n = 1 then ', F3 ok' else ', F3 FAIL' end;
  update public.events set starts_at = now()-interval '2 hour', ends_at = now()-interval '1 hour' where id = soon;
  perform private.expire_featured_event();
  select count(*) into n from public.site_settings where key='featured_event_id' and value = 'null'::jsonb;
  res := res || case when n = 1 then ', F4 ok' else ', F4 FAIL' end;
  select count(*) into n from cron.job where jobname = 'expire-featured-event' and active;
  res := res || case when n = 1 then ', F5 ok' else ', F5 FAIL' end;
  raise exception 'TEST RESULTS (rolled back) %', res;
end $$;
