-- Run on the DEV database only. Rolls itself back and prints results in the error text. Every line must say "ok".
do $$
declare
  u_user uuid := gen_random_uuid(); u_blocked uuid := gen_random_uuid(); u_ev uuid := gen_random_uuid();
  u_content uuid := gen_random_uuid(); u_none uuid := gen_random_uuid();
  v_cat uuid; v_pub uuid; v_draft uuid; n int; res text := '';
begin
  insert into auth.users (id, email, aud, role)
  select u, u::text || '@t.test', 'authenticated', 'authenticated'
  from unnest(array[u_user, u_blocked, u_ev, u_content, u_none]) u;
  insert into public.profiles (user_id, account_type, full_name, email) values
    (u_user, 'guest', 'Test User', 'u@t.test');
  insert into public.profiles (user_id, account_type, full_name, email, blocked_at) values
    (u_blocked, 'guest', 'Blocked User', 'b@t.test', now());
  insert into public.admin_staff (user_id, role, permissions) values
    (u_ev, 'admin', '{events.manage}'), (u_content, 'admin', '{content.manage}'), (u_none, 'admin', '{}');
  select id into v_cat from public.event_categories order by sort limit 1;

  -- admins without 2-step or without the permission
  perform set_config('request.jwt.claims', json_build_object('sub', u_ev, 'aal', 'aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_ev::text, true);
  set local role authenticated;
  begin insert into public.events (slug, title) values ('zz-aal1', 'No two step'); res := res || E'A1 FAIL\n';
  exception when insufficient_privilege then res := res || E'A1 ok no write without 2-step\n'; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_none, 'aal', 'aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_none::text, true);
  set local role authenticated;
  begin insert into public.events (slug, title) values ('zz-none', 'No permission'); res := res || E'A2 FAIL\n';
  exception when insufficient_privilege then res := res || E'A2 ok no write without events.manage\n'; end;
  reset role;

  -- event admin
  perform set_config('request.jwt.claims', json_build_object('sub', u_ev, 'aal', 'aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_ev::text, true);
  set local role authenticated;
  insert into public.events (slug, title) values ('zz-main', 'Main test event') returning id into v_pub;
  insert into public.events (slug, title) values ('zz-draft', 'Draft test event') returning id into v_draft;
  res := res || E'A3 ok event admin creates drafts\n';
  begin update public.events set status = 'published' where id = v_pub; res := res || E'A4 FAIL\n';
  exception when check_violation then res := res || E'A4 ok incomplete event cannot be published\n'; end;
  begin update public.events set map_url = 'javascript:alert(1)' where id = v_pub; res := res || E'A5 FAIL\n';
  exception when check_violation then res := res || E'A5 ok only https links\n'; end;
  begin update public.events set starts_at = now() + interval '2 day', ends_at = now() + interval '1 day' where id = v_pub;
    res := res || E'A6 FAIL\n';
  exception when check_violation then res := res || E'A6 ok end must be after start\n'; end;
  begin insert into public.events (slug, title) values ('Bad Slug', 'Bad slug'); res := res || E'A7 FAIL\n';
  exception when check_violation then res := res || E'A7 ok bad slug refused\n'; end;
  update public.events set category_id = v_cat, venue = 'Main Hall', summary = 'Test',
    starts_at = now() + interval '1 day', ends_at = now() + interval '2 day', status = 'published' where id = v_pub;
  select count(*) into n from public.events where id = v_pub and status = 'published' and published_at is not null;
  res := res || case when n = 1 then E'A8 ok published and stamped\n' else E'A8 FAIL\n' end;
  insert into public.event_sections (event_id, kind, items) values (v_pub, 'rules', '["Carry your ID"]'),
    (v_draft, 'rules', '["Hidden"]');
  begin insert into public.event_sections (event_id, kind, items) values (v_pub, 'faqs', '{"a":1}'); res := res || E'A9 FAIL\n';
  exception when check_violation then res := res || E'A9 ok section items must be a list\n'; end;
  begin perform created_by from public.events; res := res || E'A10 FAIL\n';
  exception when insufficient_privilege then res := res || E'A10 ok admin ids are not readable\n'; end;
  update public.site_settings set value = to_jsonb(v_pub::text) where key = 'featured_event_id';
  get diagnostics n = row_count;
  res := res || case when n = 0 then E'A11 ok events.manage alone cannot feature\n' else E'A11 FAIL\n' end;
  delete from public.events where id = v_pub; get diagnostics n = row_count;
  res := res || case when n = 0 then E'A12 ok published event cannot be deleted\n' else E'A12 FAIL\n' end;
  reset role;

  -- visitor
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  select count(*) into n from public.events where id in (v_pub, v_draft);
  res := res || case when n = 1 then E'B1 ok visitor sees only the published event\n' else format(E'B1 FAIL %s\n', n) end;
  select count(*) into n from public.event_sections where event_id in (v_pub, v_draft);
  res := res || case when n = 1 then E'B2 ok draft content hidden\n' else format(E'B2 FAIL %s\n', n) end;
  begin insert into public.events (slug, title) values ('zz-anon', 'Anon'); res := res || E'B3 FAIL\n';
  exception when insufficient_privilege then res := res || E'B3 ok visitor cannot write\n'; end;
  begin perform 1 from public.wishlist; res := res || E'B4 FAIL\n';
  exception when insufficient_privilege then res := res || E'B4 ok visitor cannot read wishlists\n'; end;
  reset role;

  -- signed-in user
  perform set_config('request.jwt.claims', json_build_object('sub', u_user, 'aal', 'aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_user::text, true);
  set local role authenticated;
  update public.events set title = 'Hacked' where id = v_pub; get diagnostics n = row_count;
  res := res || case when n = 0 then E'C1 ok user cannot edit events\n' else E'C1 FAIL\n' end;
  insert into public.wishlist (event_id) values (v_pub); res := res || E'C2 ok user saves a published event\n';
  begin insert into public.wishlist (event_id) values (v_draft); res := res || E'C3 FAIL\n';
  exception when insufficient_privilege then res := res || E'C3 ok draft cannot be saved\n'; end;
  begin insert into public.wishlist (user_id, event_id) values (u_none, v_pub); res := res || E'C4 FAIL\n';
  exception when insufficient_privilege then res := res || E'C4 ok cannot save for someone else\n'; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u_blocked, 'aal', 'aal1')::text, true);
  perform set_config('request.jwt.claim.sub', u_blocked::text, true);
  set local role authenticated;
  begin insert into public.wishlist (event_id) values (v_pub); res := res || E'C5 FAIL\n';
  exception when insufficient_privilege then res := res || E'C5 ok blocked user cannot save\n'; end;
  select count(*) into n from public.wishlist;
  res := res || case when n = 0 then E'C6 ok others cannot see my wishlist\n' else E'C6 FAIL\n' end;
  reset role;

  -- content admin and the featured event
  perform set_config('request.jwt.claims', json_build_object('sub', u_content, 'aal', 'aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_content::text, true);
  set local role authenticated;
  begin update public.site_settings set value = to_jsonb(v_draft::text) where key = 'featured_event_id';
    res := res || E'D1 FAIL\n';
  exception when check_violation then res := res || E'D1 ok draft cannot be featured\n'; end;
  update public.site_settings set value = to_jsonb(v_pub::text) where key = 'featured_event_id';
  get diagnostics n = row_count;
  res := res || case when n = 1 then E'D2 ok published event featured\n' else E'D2 FAIL\n' end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u_ev, 'aal', 'aal2')::text, true);
  perform set_config('request.jwt.claim.sub', u_ev::text, true);
  set local role authenticated;
  update public.events set status = 'draft' where id = v_pub;
  delete from public.events where id = v_draft; get diagnostics n = row_count;
  res := res || case when n = 1 then E'E1 ok draft deleted\n' else E'E1 FAIL\n' end;
  reset role;
  select count(*) into n from public.site_settings where key = 'featured_event_id' and value = 'null'::jsonb;
  res := res || case when n = 1 then E'E2 ok unpublishing clears the featured event\n' else E'E2 FAIL\n' end;
  select count(*) into n from public.audit_log where entity = 'events' and entity_id = v_pub::text;
  res := res || case when n >= 3 then E'E3 ok changes are audited\n' else format(E'E3 FAIL %s\n', n) end;

  raise exception E'TEST RESULTS (rolled back)\n%', res;
end $$;
