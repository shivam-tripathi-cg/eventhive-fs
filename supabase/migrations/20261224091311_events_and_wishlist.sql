-- Phase 3a: events, public event content, wishlist and the featured event.
-- Public visitors see published events only. Admin writes need events.manage AND 2-step (aal2).

-- ------------------------------------------------------------------ tables
create table public.event_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 2 and 40),
  sort integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 80),
  title text not null check (length(btrim(title)) between 3 and 120),
  tagline text check (length(tagline) <= 160),
  summary text check (length(summary) <= 400),
  category_id uuid references public.event_categories (id) on delete restrict,
  event_type text check (length(event_type) <= 40),
  status text not null default 'draft' check (status in ('draft', 'published', 'cancelled')),
  starts_at timestamptz,
  ends_at timestamptz,
  registration_opens_at timestamptz,
  registration_closes_at timestamptz,
  venue text check (length(btrim(venue)) between 1 and 160),
  address text check (length(address) <= 300),
  map_url text check (map_url ~ '^https://[^[:space:]]+$'),
  card_image_url text check (card_image_url ~ '^https://[^[:space:]]+$'),
  banner_url text check (banner_url ~ '^https://[^[:space:]]+$'),
  organizer text check (length(organizer) <= 120),
  key_features text[] not null default '{}'
    check (cardinality(key_features) <= 6 and length(array_to_string(key_features, '')) <= 600),
  featured_headline text check (length(featured_headline) <= 160),
  published_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_end_after_start check (ends_at > starts_at),
  constraint events_registration_window check (registration_closes_at > registration_opens_at),
  constraint events_registration_before_end check (registration_closes_at <= ends_at),
  constraint events_complete_before_publish check (
    status = 'draft' or (starts_at is not null and ends_at is not null and category_id is not null
                         and venue is not null and summary is not null))
);
create index events_status_starts_idx on public.events (status, starts_at);
create index events_status_ends_idx on public.events (status, ends_at);
create index events_category_idx on public.events (category_id);

create table public.event_sections (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  kind text not null check (kind in ('about','schedule','rules','perks','amenities','prizes','sponsors','faqs','custom')),
  title text check (length(title) <= 120),
  body text check (length(body) <= 8000),
  items jsonb not null default '[]'::jsonb check (
    case when jsonb_typeof(items) = 'array' then jsonb_array_length(items) <= 100 else false end
    and octet_length(items::text) <= 20000),
  sort integer not null default 100
);

create table public.event_media (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  kind text not null check (kind in ('image', 'video', 'youtube')),
  url text not null check (url ~ '^https://[^[:space:]]+$'),
  caption text check (length(caption) <= 160),
  sort integer not null default 100
);

create table public.event_people (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 80),
  role text check (length(role) <= 80),
  photo_url text check (photo_url ~ '^https://[^[:space:]]+$'),
  sort integer not null default 100
);

create table public.event_modules (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  module text not null check (module in ('media_contributions', 'volunteer_applications', 'student_voice')),
  is_enabled boolean not null default false,
  unique (event_id, module)
);

create index event_sections_event_idx on public.event_sections (event_id, sort);
create index event_media_event_idx on public.event_media (event_id, sort);
create index event_people_event_idx on public.event_people (event_id, sort);

create table public.wishlist (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index wishlist_event_idx on public.wishlist (event_id);

-- Starting list only; admins can rename, add or switch off.
insert into public.event_categories (name, sort) values
  ('Cultural', 10), ('Tech', 20), ('Sports', 30), ('Workshops', 40), ('Diplomatic', 50);

-- ------------------------------------------------------------------ grants (nothing is open unless listed here)
alter table public.event_categories enable row level security;
alter table public.events enable row level security;
alter table public.event_sections enable row level security;
alter table public.event_media enable row level security;
alter table public.event_people enable row level security;
alter table public.event_modules enable row level security;
alter table public.wishlist enable row level security;
revoke all on public.event_categories, public.events, public.event_sections, public.event_media,
  public.event_people, public.event_modules, public.wishlist from anon, authenticated;

-- created_by / updated_by are deliberately not readable through the API.
grant select (id, slug, title, tagline, summary, category_id, event_type, status, starts_at, ends_at,
  registration_opens_at, registration_closes_at, venue, address, map_url, card_image_url, banner_url,
  organizer, key_features, featured_headline, published_at, updated_at)
  on public.events to anon, authenticated;
grant insert (slug, title, tagline, summary, category_id, event_type, status, starts_at, ends_at,
  registration_opens_at, registration_closes_at, venue, address, map_url, card_image_url, banner_url,
  organizer, key_features, featured_headline) on public.events to authenticated;
grant update (slug, title, tagline, summary, category_id, event_type, status, starts_at, ends_at,
  registration_opens_at, registration_closes_at, venue, address, map_url, card_image_url, banner_url,
  organizer, key_features, featured_headline) on public.events to authenticated;
grant delete on public.events to authenticated;

grant select on public.event_categories, public.event_sections, public.event_media,
  public.event_people, public.event_modules to anon, authenticated;
grant insert, update, delete on public.event_categories, public.event_sections, public.event_media,
  public.event_people, public.event_modules to authenticated;

grant select, delete on public.wishlist to authenticated;
grant insert (event_id) on public.wishlist to authenticated;

-- ------------------------------------------------------------------ policies
create policy "everyone reads categories" on public.event_categories for select to anon, authenticated using (true);
create policy "everyone reads published events" on public.events for select to anon, authenticated
  using (status = 'published');
create policy "event admins read all events" on public.events for select to authenticated
  using ((select private.has_permission('events.manage')));
create policy "event admins add events" on public.events for insert to authenticated
  with check ((select private.has_permission('events.manage')));
create policy "event admins edit events" on public.events for update to authenticated
  using ((select private.has_permission('events.manage')))
  with check ((select private.has_permission('events.manage')));
-- Only drafts can be deleted; a published event is cancelled or moved back to draft first.
create policy "event admins delete drafts" on public.events for delete to authenticated
  using (status = 'draft' and (select private.has_permission('events.manage')));

do $$
declare t text;
begin
  foreach t in array array['event_categories','event_sections','event_media','event_people','event_modules'] loop
    if t <> 'event_categories' then
      execute format('create policy "everyone reads content of published events" on public.%I for select to anon, authenticated
        using (exists (select 1 from public.events e where e.id = event_id and e.status = ''published''))', t);
      execute format('create policy "event admins read all" on public.%I for select to authenticated
        using ((select private.has_permission(''events.manage'')))', t);
    end if;
    execute format('create policy "event admins add" on public.%I for insert to authenticated
      with check ((select private.has_permission(''events.manage'')))', t);
    execute format('create policy "event admins edit" on public.%I for update to authenticated
      using ((select private.has_permission(''events.manage'')))
      with check ((select private.has_permission(''events.manage'')))', t);
    execute format('create policy "event admins delete" on public.%I for delete to authenticated
      using ((select private.has_permission(''events.manage'')))', t);
    execute format('create trigger %I after insert or update or delete on public.%I
      for each row execute function private.audit_row_change(''id'')', t || '_audit', t);
  end loop;
end $$;

create policy "users read own wishlist" on public.wishlist for select to authenticated
  using (user_id = (select auth.uid()));
create policy "users save published events" on public.wishlist for insert to authenticated
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.is_active and p.blocked_at is null)
    and exists (select 1 from public.events e where e.id = event_id and e.status = 'published'));
create policy "users remove from own wishlist" on public.wishlist for delete to authenticated
  using (user_id = (select auth.uid()));

-- ------------------------------------------------------------------ triggers
create function private.stamp_event() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
    new.published_at := case when new.status = 'published' then now() end;
  else
    new.published_at := coalesce(old.published_at, case when new.status = 'published' then now() end);
  end if;
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end $$;
create trigger events_stamp before insert or update on public.events
  for each row execute function private.stamp_event();
create trigger events_audit after insert or update or delete on public.events
  for each row execute function private.audit_row_change('id');

-- The featured event must be a published event.
create function private.check_featured_event() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.key = 'featured_event_id' and new.value <> 'null'::jsonb then
    if jsonb_typeof(new.value) <> 'string' or not exists (
         select 1 from public.events e where e.id::text = new.value #>> '{}' and e.status = 'published') then
      raise exception 'FEATURED_EVENT_NOT_PUBLISHED' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end $$;
create trigger site_settings_featured_check before insert or update on public.site_settings
  for each row execute function private.check_featured_event();

-- Unpublishing, cancelling or deleting the featured event clears it. Definer: an event admin may not manage settings.
create function private.unfeature_event() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.status = 'published' then return null; end if;
  end if;
  update public.site_settings set value = 'null'::jsonb
  where key = 'featured_event_id' and value = to_jsonb(old.id::text);
  return null;
end $$;
create trigger events_unfeature after update of status or delete on public.events
  for each row execute function private.unfeature_event();

revoke execute on function private.stamp_event(), private.check_featured_event(), private.unfeature_event()
  from public, anon, authenticated;
