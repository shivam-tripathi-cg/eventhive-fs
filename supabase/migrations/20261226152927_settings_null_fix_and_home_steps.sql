create or replace function private.check_featured_event() returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- The API sends JSON null as SQL NULL; the column stores JSON null instead.
  new.value := coalesce(new.value, 'null'::jsonb);
  if new.key = 'featured_event_id' and new.value <> 'null'::jsonb then
    if jsonb_typeof(new.value) <> 'string' or not exists (
         select 1 from public.events e where e.id::text = new.value #>> '{}' and e.status = 'published') then
      raise exception 'FEATURED_EVENT_NOT_PUBLISHED' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;

insert into public.site_settings (key, value, is_public, description) values
  ('home_step_1', '"Create your account | Students use their GR number, guests use their email."', true, 'Home card 1 (Title | text)'),
  ('home_step_2', '"Explore events | See what is coming up and save the ones you like."', true, 'Home card 2 (Title | text)'),
  ('home_step_3', '"Join in | Check the date, time and venue on the event page."', true, 'Home card 3 (Title | text)');
