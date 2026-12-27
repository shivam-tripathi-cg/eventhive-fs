-- An event that has ended cannot be featured, and stops being featured by itself (checked every 10 minutes).
create or replace function private.check_featured_event() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.value := coalesce(new.value, 'null'::jsonb);
  if new.key = 'featured_event_id' and new.value <> 'null'::jsonb then
    if jsonb_typeof(new.value) <> 'string' or not exists (
         select 1 from public.events e
         where e.id::text = new.value #>> '{}' and e.status = 'published' and e.ends_at > now()) then
      raise exception 'FEATURED_EVENT_NOT_PUBLISHED' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

create function private.expire_featured_event() returns void
language sql set search_path = ''
as $$
  update public.site_settings s set value = 'null'::jsonb
  where s.key = 'featured_event_id'
    and exists (select 1 from public.events e where to_jsonb(e.id::text) = s.value and e.ends_at <= now());
$$;
revoke execute on function private.expire_featured_event() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('expire-featured-event', '*/10 * * * *', 'select private.expire_featured_event()');
  end if;
end $$;
