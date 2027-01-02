-- Phase 4a: registration engine.
-- The rules live here, in the database: who may register, seats, waiting list, teams, form answers, holds, cancellation.
-- Users never write to the registration tables directly. Every change goes through the functions below, and each one
-- locks the event's settings row first, so two people can never take the same last seat.

-- ------------------------------------------------------------------ admin-controlled settings
create table public.event_registration (
  event_id uuid primary key references public.events (id) on delete cascade,
  mode text not null default 'info' check (mode in ('info', 'pass', 'form', 'external')),
  external_url text check (external_url ~ '^https://[^[:space:]]+$'),
  allow_students boolean not null default true,
  allow_faculty boolean not null default true,
  allow_guests boolean not null default false,
  -- people who typed their own details because their GR number is not on the university list
  allow_self_entered boolean not null default true,
  capacity integer check (capacity between 1 and 100000),        -- empty = no limit
  capacity_unit text not null default 'person' check (capacity_unit in ('person', 'team')),
  waitlist_enabled boolean not null default true,
  team_enabled boolean not null default false,
  team_min integer not null default 1 check (team_min between 1 and 20),  -- sizes include the leader
  team_max integer not null default 1 check (team_max between 1 and 20),
  cancel_until timestamptz,                                      -- empty = until the event starts
  hold_hours integer check (hold_hours between 1 and 168),       -- empty = site setting payment_hold_hours
  updated_at timestamptz not null default now(),
  constraint event_registration_external_needs_link check (mode <> 'external' or external_url is not null),
  constraint event_registration_team_sizes check (team_min <= team_max and (not team_enabled or team_max >= 2))
);

create table public.pass_tiers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 40),
  benefits text[] not null default '{}'
    check (cardinality(benefits) <= 10 and length(array_to_string(benefits, '')) <= 1000),
  price_inr integer not null default 0 check (price_inr between 0 and 100000),  -- per registration: a team pays once
  is_active boolean not null default true,
  sort integer not null default 100
);
create unique index pass_tiers_name_unique on public.pass_tiers (event_id, lower(btrim(name)));

create table public.event_form_fields (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  label text not null check (length(btrim(label)) between 1 and 120),
  field_type text not null check (field_type in ('text', 'textarea', 'number', 'dropdown', 'radio', 'checkbox')),
  help_text text check (length(help_text) <= 200),
  options text[] not null default '{}' check (
    cardinality(options) <= 30 and length(array_to_string(options, '')) <= 2000 and array_position(options, '') is null),
  is_required boolean not null default false,
  is_active boolean not null default true,
  sort integer not null default 100,
  constraint event_form_fields_need_options check (field_type not in ('dropdown', 'radio') or cardinality(options) >= 2)
);
create index event_form_fields_event_idx on public.event_form_fields (event_id, sort);

-- ------------------------------------------------------------------ registrations (written only by functions)
create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                       -- short reference shown to people, e.g. EH-7K3QX9MD
  queue_no bigint generated always as identity,    -- the order of the waiting line
  event_id uuid not null references public.events (id) on delete restrict,
  user_id uuid references auth.users (id) on delete set null,
  status text not null check (status in ('confirmed', 'waitlisted', 'payment_pending', 'cancelled', 'expired')),
  tier_id uuid references public.pass_tiers (id) on delete restrict,
  tier_name text,
  amount_inr integer not null default 0 check (amount_inr >= 0),
  team_name text,
  party_size integer not null default 1 check (party_size between 1 and 20),
  answers jsonb not null default '[]'::jsonb,
  -- A copy of the profile, so registration admins can see attendees without access to every profile.
  attendee_name text not null,
  attendee_email text,
  attendee_phone text,
  account_type text not null check (account_type in ('student', 'faculty', 'guest')),
  gr_number text,
  gender text,
  program_name text,
  self_entered boolean not null default false,
  hold_expires_at timestamptz,
  ended_reason text,
  ended_at timestamptz,
  ended_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index registrations_one_active on public.registrations (event_id, user_id)
  where status in ('confirmed', 'waitlisted', 'payment_pending');
create index registrations_event_idx on public.registrations (event_id, status, queue_no);
create index registrations_user_idx on public.registrations (user_id);
create index registrations_tier_idx on public.registrations (tier_id);
create index registrations_hold_idx on public.registrations (hold_expires_at) where status = 'payment_pending';

create table public.registration_members (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations (id) on delete cascade,
  position integer not null,
  full_name text not null check (length(btrim(full_name)) between 2 and 80),
  phone text not null check (phone ~ '^\+?[0-9][0-9 -]{7,18}$'),
  gr_number text check (gr_number ~ '^[0-9]{6}$'),
  unique (registration_id, position)
);
create index registration_members_gr_idx on public.registration_members (gr_number) where gr_number is not null;

-- ------------------------------------------------------------------ grants (nothing is open unless listed here)
alter table public.event_registration enable row level security;
alter table public.pass_tiers enable row level security;
alter table public.event_form_fields enable row level security;
alter table public.registrations enable row level security;
alter table public.registration_members enable row level security;
revoke all on public.event_registration, public.pass_tiers, public.event_form_fields,
  public.registrations, public.registration_members from anon, authenticated;

grant select on public.event_registration, public.pass_tiers, public.event_form_fields to anon, authenticated;
-- No delete on event_registration: set mode to 'info' to switch registration off.
grant insert, update on public.event_registration to authenticated;
grant insert, update, delete on public.pass_tiers, public.event_form_fields to authenticated;

grant select (id, code, queue_no, event_id, user_id, status, tier_id, tier_name, amount_inr, team_name, party_size,
  answers, attendee_name, attendee_email, attendee_phone, account_type, gr_number, gender, program_name, self_entered,
  hold_expires_at, ended_reason, ended_at, created_at, updated_at) on public.registrations to authenticated;
grant select on public.registration_members to authenticated;

-- ------------------------------------------------------------------ policies
do $$
declare t text;
begin
  foreach t in array array['event_registration', 'pass_tiers', 'event_form_fields'] loop
    execute format('create policy "visitors read published" on public.%I for select to anon
      using (exists (select 1 from public.events e where e.id = event_id and e.status = ''published''))', t);
    execute format('create policy "signed-in read published, admins read all" on public.%I for select to authenticated
      using (exists (select 1 from public.events e where e.id = event_id and e.status = ''published'')
        or (select private.has_permission(''events.manage''))
        or (select private.has_permission(''registrations.manage'')))', t);
    execute format('create policy "event admins add" on public.%I for insert to authenticated
      with check ((select private.has_permission(''events.manage'')))', t);
    execute format('create policy "event admins edit" on public.%I for update to authenticated
      using ((select private.has_permission(''events.manage'')))
      with check ((select private.has_permission(''events.manage'')))', t);
  end loop;
  foreach t in array array['pass_tiers', 'event_form_fields'] loop
    execute format('create policy "event admins delete" on public.%I for delete to authenticated
      using ((select private.has_permission(''events.manage'')))', t);
  end loop;
end $$;

create policy "own registrations, or registration admins" on public.registrations for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_permission('registrations.manage')));
create policy "members of a visible registration" on public.registration_members for select to authenticated
  using (exists (select 1 from public.registrations r where r.id = registration_id));

-- ------------------------------------------------------------------ helpers
-- Paid registrations stay closed until there is a way to pay. The payments phase replaces this function.
create function private.payments_ready() returns boolean
language sql stable set search_path = ''
as $$ select false $$;

create function private.seats_used(p_event_id uuid) returns integer
language sql stable set search_path = ''
as $$
  select coalesce(sum(case when s.capacity_unit = 'team' then 1 else r.party_size end), 0)::integer
  from public.registrations r
  join public.event_registration s on s.event_id = r.event_id
  where r.event_id = p_event_id and r.status in ('confirmed', 'payment_pending')
$$;

-- How long a seat waits for payment: never longer than the time left before the deadline.
create function private.hold_until(p_hours integer, p_deadline timestamptz) returns timestamptz
language sql stable set search_path = ''
as $$
  select least(p_deadline, now() + make_interval(hours => coalesce(p_hours,
    (select case when value #>> '{}' ~ '^[0-9]{1,3}$' then nullif((value #>> '{}')::integer, 0) end
       from public.site_settings where key = 'payment_hold_hours'), 24)))
$$;

-- 8 characters without look-alikes (no 0/O, 1/I). The random bytes of a v4 uuid are used, skipping its fixed bits.
create function private.new_registration_code() returns text
language sql volatile set search_path = ''
as $$
  with b as (select uuid_send(gen_random_uuid()) as bytes)
  select 'EH-' || string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(b.bytes, i) % 32 + 1, 1), '' order by i)
  from b, unnest(array[0, 1, 2, 3, 4, 5, 10, 11]) i
$$;

-- Checks the form answers ({field id: value}) and returns them with their labels, so they stay readable
-- even if the admin later renames or removes a question.
create function private.clean_answers(p_event_id uuid, p_answers jsonb) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  f public.event_form_fields%rowtype;
  v jsonb;
  v_ok boolean;
  v_result jsonb := '[]'::jsonb;
  v_answers jsonb := coalesce(p_answers, '{}'::jsonb);
begin
  if jsonb_typeof(v_answers) <> 'object' or octet_length(v_answers::text) > 20000 then
    raise exception 'BAD_REQUEST';
  end if;
  for f in select * from public.event_form_fields where event_id = p_event_id and is_active order by sort, label loop
    v := v_answers -> (f.id::text);
    if v is null or v in ('null'::jsonb, '[]'::jsonb)
       or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '')
       or (f.field_type = 'checkbox' and cardinality(f.options) = 0 and v = 'false'::jsonb) then
      if f.is_required then raise exception 'ANSWER_REQUIRED' using detail = f.label; end if;
      continue;
    end if;
    -- Nested CASE: the type is checked before anything that would fail on the wrong type.
    v_ok := case
      when f.field_type = 'text' then jsonb_typeof(v) = 'string' and length(v #>> '{}') <= 200
      when f.field_type = 'textarea' then jsonb_typeof(v) = 'string' and length(v #>> '{}') <= 2000
      when f.field_type = 'number' then
        case when jsonb_typeof(v) = 'number' then abs((v #>> '{}')::numeric) <= 1000000000000 else false end
      when f.field_type in ('dropdown', 'radio') then jsonb_typeof(v) = 'string' and (v #>> '{}') = any (f.options)
      when f.field_type = 'checkbox' and cardinality(f.options) = 0 then v = 'true'::jsonb
      else
        case when jsonb_typeof(v) = 'array' then
          (select bool_and(jsonb_typeof(x.item) = 'string' and (x.item #>> '{}') = any (f.options))
                  and count(*) = count(distinct x.item)
             from jsonb_array_elements(v) as x(item))
        else false end
    end;
    if not coalesce(v_ok, false) then raise exception 'ANSWER_INVALID' using detail = f.label; end if;
    v_result := v_result || jsonb_build_object('field_id', f.id, 'label', f.label,
      'value', case when jsonb_typeof(v) = 'string' then to_jsonb(btrim(v #>> '{}')) else v end);
  end loop;
  return v_result;
end $$;

-- The only place that hands out seats. Takes people strictly in line order.
create function private.promote_waitlist(p_event_id uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  s public.event_registration%rowtype;
  e public.events%rowtype;
  w record;
  v_deadline timestamptz;
  v_used integer;
  v_need integer;
  v_count integer := 0;
begin
  select * into s from public.event_registration where event_id = p_event_id for update;
  if not found then return 0; end if;
  select * into e from public.events where id = p_event_id;
  v_deadline := greatest(e.starts_at, coalesce(e.registration_closes_at, e.starts_at));
  if e.status <> 'published' or v_deadline <= now() then return 0; end if;

  v_used := private.seats_used(p_event_id);
  for w in
    select r.id, r.party_size, r.amount_inr
    from public.registrations r
    join public.profiles p on p.user_id = r.user_id and p.is_active and p.blocked_at is null
    where r.event_id = p_event_id and r.status = 'waitlisted'
    order by r.queue_no
  loop
    v_need := case when s.capacity_unit = 'team' then 1 else w.party_size end;
    -- A team that can never fit (capacity was lowered) must not block everyone behind it.
    continue when s.capacity is not null and v_need > s.capacity;
    exit when s.capacity is not null and v_used + v_need > s.capacity;
    update public.registrations set
      status = case when w.amount_inr > 0 then 'payment_pending' else 'confirmed' end,
      hold_expires_at = case when w.amount_inr > 0 then private.hold_until(s.hold_hours, v_deadline) end
    where id = w.id;
    v_used := v_used + v_need;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- ------------------------------------------------------------------ user functions
create function public.register_for_event(
  p_event_id uuid,
  p_tier_id uuid default null,
  p_answers jsonb default '{}'::jsonb,
  p_team_name text default null,
  p_members jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  p public.profiles%rowtype;
  e public.events%rowtype;
  s public.event_registration%rowtype;
  t public.pass_tiers%rowtype;
  r public.registrations%rowtype;
  v_members jsonb := coalesce(p_members, '[]'::jsonb);
  v_team text := nullif(btrim(coalesce(p_team_name, '')), '');
  v_answers jsonb;
  v_party integer;
  v_amount integer := 0;
  v_gr text;
begin
  if me is null then raise exception 'LOGIN_REQUIRED' using errcode = '42501'; end if;
  select * into p from public.profiles where user_id = me;
  if not found then raise exception 'NO_PROFILE'; end if;
  if not p.is_active or p.blocked_at is not null then raise exception 'ACCOUNT_BLOCKED'; end if;

  -- One registration at a time per event: everyone else waits here until this one is finished.
  select * into s from public.event_registration where event_id = p_event_id for update;
  if not found or s.mode not in ('pass', 'form') then raise exception 'REGISTRATION_NOT_AVAILABLE'; end if;
  select * into e from public.events where id = p_event_id;
  if e.status <> 'published' then raise exception 'REGISTRATION_NOT_AVAILABLE'; end if;
  if now() < e.registration_opens_at then raise exception 'REGISTRATION_NOT_OPEN'; end if;
  if now() >= coalesce(e.registration_closes_at, e.starts_at) then raise exception 'REGISTRATION_CLOSED'; end if;

  if not (case p.account_type when 'student' then s.allow_students
                              when 'faculty' then s.allow_faculty
                              else s.allow_guests end) then
    raise exception 'NOT_ELIGIBLE';
  end if;
  if p.account_type <> 'guest' and p.registry_id is null and not s.allow_self_entered then
    raise exception 'NOT_ELIGIBLE_SELF_ENTERED';
  end if;

  if exists (select 1 from public.registrations where event_id = p_event_id and user_id = me
             and status in ('confirmed', 'waitlisted', 'payment_pending')) then
    raise exception 'ALREADY_REGISTERED';
  end if;
  if (select count(*) from public.registrations where event_id = p_event_id and user_id = me) >= 10 then
    raise exception 'TOO_MANY_ATTEMPTS';
  end if;
  if exists (select 1 from public.registration_members m join public.registrations x on x.id = m.registration_id
             where x.event_id = p_event_id and x.status in ('confirmed', 'waitlisted', 'payment_pending')
               and m.gr_number = p.gr_number) then
    raise exception 'ALREADY_IN_A_TEAM';
  end if;

  if exists (select 1 from public.pass_tiers where event_id = p_event_id and is_active) then
    select * into t from public.pass_tiers where id = p_tier_id and event_id = p_event_id and is_active;
    if not found then raise exception 'CHOOSE_PASS'; end if;
    v_amount := t.price_inr;
  elsif p_tier_id is not null then
    raise exception 'CHOOSE_PASS';
  end if;
  if v_amount > 0 and not private.payments_ready() then raise exception 'PAYMENTS_NOT_OPEN'; end if;

  if jsonb_typeof(v_members) <> 'array' then raise exception 'BAD_REQUEST'; end if;
  v_party := jsonb_array_length(v_members) + 1;
  if not s.team_enabled then
    if v_party > 1 then raise exception 'TEAMS_NOT_ALLOWED'; end if;
    v_team := null;
  else
    if v_party < s.team_min or v_party > s.team_max then
      raise exception 'TEAM_SIZE' using detail = s.team_min || '-' || s.team_max;
    end if;
    if (v_party > 1 and v_team is null) or length(v_team) not between 2 and 60 then
      raise exception 'TEAM_NAME_REQUIRED';
    end if;
  end if;

  if exists (select 1 from jsonb_array_elements(v_members) as m(item)
             where jsonb_typeof(m.item) <> 'object'
                or length(btrim(coalesce(m.item ->> 'name', ''))) not between 2 and 80
                or btrim(coalesce(m.item ->> 'phone', '')) !~ '^\+?[0-9][0-9 -]{7,18}$'
                or coalesce(nullif(btrim(m.item ->> 'gr'), ''), '000000') !~ '^[0-9]{6}$') then
    raise exception 'BAD_MEMBER';
  end if;
  -- the same GR number twice in one team, or the leader listed again
  select g.gr into v_gr
    from (select nullif(btrim(m.item ->> 'gr'), '') as gr from jsonb_array_elements(v_members) as m(item)) g
    where g.gr is not null
    group by g.gr
    having count(*) > 1 or g.gr = p.gr_number
    limit 1;
  if v_gr is not null then raise exception 'DUPLICATE_MEMBER' using detail = v_gr; end if;
  -- a member who already takes part in this event, as a leader or in another team
  select g.gr into v_gr
    from (select nullif(btrim(m.item ->> 'gr'), '') as gr from jsonb_array_elements(v_members) as m(item)) g
    where exists (
      select 1 from public.registrations x
      where x.event_id = p_event_id and x.status in ('confirmed', 'waitlisted', 'payment_pending')
        and (x.gr_number = g.gr
             or exists (select 1 from public.registration_members m where m.registration_id = x.id and m.gr_number = g.gr)))
    limit 1;
  if v_gr is not null then raise exception 'MEMBER_ALREADY_REGISTERED' using detail = v_gr; end if;

  if s.capacity is not null and (case when s.capacity_unit = 'team' then 1 else v_party end) > s.capacity then
    raise exception 'TEAM_BIGGER_THAN_CAPACITY';
  end if;
  v_answers := private.clean_answers(p_event_id, p_answers);

  -- Join the end of the line, then let promote_waitlist decide. There is only one rule for who gets a seat.
  insert into public.registrations (code, event_id, user_id, status, tier_id, tier_name, amount_inr, team_name,
    party_size, answers, attendee_name, attendee_email, attendee_phone, account_type, gr_number, gender,
    program_name, self_entered)
  values (private.new_registration_code(), p_event_id, me, 'waitlisted', t.id, t.name, v_amount, v_team,
    v_party, v_answers, p.full_name, p.email, p.phone, p.account_type, p.gr_number, p.gender,
    p.program_name, p.account_type <> 'guest' and p.registry_id is null)
  returning * into r;

  insert into public.registration_members (registration_id, position, full_name, phone, gr_number)
  select r.id, m.n, btrim(m.item ->> 'name'), btrim(m.item ->> 'phone'), nullif(btrim(m.item ->> 'gr'), '')
  from jsonb_array_elements(v_members) with ordinality as m(item, n);

  perform private.promote_waitlist(p_event_id);
  select * into r from public.registrations where id = r.id;
  if r.status = 'waitlisted' and not s.waitlist_enabled then raise exception 'EVENT_FULL'; end if;

  return jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status, 'amount_inr', r.amount_inr,
    'hold_expires_at', r.hold_expires_at,
    'waitlist_position', case when r.status = 'waitlisted' then
      (select count(*) from public.registrations x
        where x.event_id = p_event_id and x.status = 'waitlisted' and x.queue_no <= r.queue_no) end);
end $$;

create function public.cancel_registration(p_registration_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  s public.event_registration%rowtype;
  e public.events%rowtype;
  r public.registrations%rowtype;
  v_event uuid;
  v_deadline timestamptz;
begin
  select event_id into v_event from public.registrations where id = p_registration_id and user_id = me;
  if not found then raise exception 'NOT_FOUND'; end if;
  select * into s from public.event_registration where event_id = v_event for update;
  select * into r from public.registrations where id = p_registration_id for update;  -- read again, now locked
  if r.status not in ('confirmed', 'waitlisted', 'payment_pending') then raise exception 'NOT_ACTIVE'; end if;
  select * into e from public.events where id = v_event;
  -- Leaving the waiting line is allowed as long as the line is alive.
  v_deadline := case when r.status = 'waitlisted'
    then greatest(e.starts_at, coalesce(e.registration_closes_at, e.starts_at))
    else coalesce(s.cancel_until, e.starts_at) end;
  if now() >= v_deadline then raise exception 'CANCEL_CLOSED'; end if;

  update public.registrations
    set status = 'cancelled', ended_reason = 'by_user', ended_at = now(), ended_by = me, hold_expires_at = null
    where id = r.id;
  perform private.promote_waitlist(v_event);
  return jsonb_build_object('id', r.id, 'status', 'cancelled');
end $$;

-- Everything the "Registered" page needs in one call, including events that are no longer public.
create function public.my_registrations() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'code', r.code, 'status', r.status, 'tier_name', r.tier_name, 'amount_inr', r.amount_inr,
      'team_name', r.team_name, 'party_size', r.party_size, 'answers', r.answers,
      'hold_expires_at', r.hold_expires_at, 'ended_reason', r.ended_reason, 'created_at', r.created_at,
      'members', (select coalesce(jsonb_agg(jsonb_build_object('name', m.full_name, 'phone', m.phone, 'gr', m.gr_number)
                    order by m.position), '[]'::jsonb) from public.registration_members m where m.registration_id = r.id),
      'waitlist_position', case when r.status = 'waitlisted' then
        (select count(*) from public.registrations x
          where x.event_id = r.event_id and x.status = 'waitlisted' and x.queue_no <= r.queue_no) end,
      'can_cancel', r.status in ('confirmed', 'waitlisted', 'payment_pending') and coalesce(now() < case
          when r.status = 'waitlisted' then greatest(e.starts_at, coalesce(e.registration_closes_at, e.starts_at))
          else coalesce(s.cancel_until, e.starts_at) end, true),
      'event', jsonb_build_object('id', e.id, 'slug', e.slug, 'title', e.title, 'status', e.status,
        'starts_at', e.starts_at, 'ends_at', e.ends_at, 'venue', e.venue, 'card_image_url', e.card_image_url)
    ) order by r.created_at desc, r.queue_no desc), '[]'::jsonb)
  from public.registrations r
  join public.events e on e.id = r.event_id
  left join public.event_registration s on s.event_id = r.event_id
  where r.user_id = (select auth.uid())
$$;

-- Public seat counts for published events. Numbers only, never names.
create function public.event_availability(p_event_ids uuid[])
returns table (event_id uuid, capacity integer, capacity_unit text, seats_left integer, attending integer, waiting integer)
language sql stable security definer set search_path = ''
as $$
  select s.event_id, s.capacity, s.capacity_unit,
    case when s.capacity is not null then greatest(s.capacity - private.seats_used(s.event_id), 0) end,
    coalesce((select sum(r.party_size) from public.registrations r
      where r.event_id = s.event_id and r.status = 'confirmed'), 0)::integer,
    (select count(*) from public.registrations r where r.event_id = s.event_id and r.status = 'waitlisted')::integer
  from public.event_registration s
  join public.events e on e.id = s.event_id and e.status = 'published'
  where s.event_id = any (p_event_ids[1:100]) and s.mode in ('pass', 'form')
$$;

-- ------------------------------------------------------------------ admin function
create function public.admin_cancel_registration(p_registration_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.registrations%rowtype;
  v_event uuid;
begin
  if not private.has_permission('registrations.manage') then
    raise exception 'Not allowed. You need the registrations permission and 2-step login.' using errcode = '42501';
  end if;
  select event_id into v_event from public.registrations where id = p_registration_id;
  if not found then raise exception 'NOT_FOUND'; end if;
  perform 1 from public.event_registration where event_id = v_event for update;
  select * into r from public.registrations where id = p_registration_id for update;
  if r.status not in ('confirmed', 'waitlisted', 'payment_pending') then raise exception 'NOT_ACTIVE'; end if;
  update public.registrations
    set status = 'cancelled', ended_at = now(), ended_by = (select auth.uid()), hold_expires_at = null,
        ended_reason = coalesce(left(nullif(btrim(p_reason), ''), 200), 'by_admin')
    where id = r.id;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values ((select auth.uid()), 'CANCEL_REGISTRATION', 'registrations', r.id::text,
          jsonb_strip_nulls(jsonb_build_object('code', r.code, 'was', r.status, 'reason', p_reason)));
  perform private.promote_waitlist(v_event);
end $$;

-- ------------------------------------------------------------------ automatic jobs and triggers
-- Every minute: free seats whose payment time is over, close dead waiting lines, move people up.
create function private.registration_tick() returns void
language plpgsql security definer set search_path = ''
as $$
declare v_event uuid;
begin
  for v_event in
    select distinct r.event_id from public.registrations r
    where (r.status = 'payment_pending' and r.hold_expires_at <= now()) or r.status = 'waitlisted'
    order by r.event_id
  loop
    perform 1 from public.event_registration where event_id = v_event for update;
    update public.registrations set status = 'expired', ended_at = now(), ended_reason = 'payment_time_over'
      where event_id = v_event and status = 'payment_pending' and hold_expires_at <= now();
    update public.registrations r set status = 'expired', ended_at = now(), ended_reason = 'waitlist_closed'
      from public.events e
      where e.id = r.event_id and r.event_id = v_event and r.status = 'waitlisted'
        and greatest(e.starts_at, coalesce(e.registration_closes_at, e.starts_at)) <= now();
    perform private.promote_waitlist(v_event);
  end loop;
end $$;

-- More seats added by the admin: move the line up at once.
create function private.capacity_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.promote_waitlist(new.event_id);
  return null;
end $$;

-- A removed account gives up its seat (the next tick hands it to the line).
create function private.release_orphaned_registration() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.user_id is null and old.user_id is not null and new.status in ('confirmed', 'waitlisted', 'payment_pending') then
    new.status := 'cancelled';
    new.ended_reason := 'account_removed';
    new.ended_at := now();
    new.hold_expires_at := null;
  end if;
  return new;
end $$;

-- Corrections made to a profile show up on its live registrations too.
create function private.sync_profile_to_registrations() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.registrations set
    attendee_name = new.full_name, attendee_email = new.email, attendee_phone = new.phone,
    gr_number = new.gr_number, gender = new.gender, program_name = new.program_name
  where user_id = new.user_id and status in ('confirmed', 'waitlisted', 'payment_pending');
  return null;
end $$;

create trigger event_registration_touch before update on public.event_registration
  for each row execute function private.touch_updated_at();
create trigger event_registration_capacity after update of capacity, capacity_unit on public.event_registration
  for each row execute function private.capacity_changed();
create trigger event_registration_audit after insert or update or delete on public.event_registration
  for each row execute function private.audit_row_change('event_id');
create trigger pass_tiers_audit after insert or update or delete on public.pass_tiers
  for each row execute function private.audit_row_change('id');
create trigger event_form_fields_audit after insert or update or delete on public.event_form_fields
  for each row execute function private.audit_row_change('id');
create trigger registrations_orphan before update of user_id on public.registrations
  for each row execute function private.release_orphaned_registration();
create trigger registrations_touch before update on public.registrations
  for each row execute function private.touch_updated_at();
create trigger profiles_sync_registrations
  after update of full_name, email, phone, gr_number, gender, program_name on public.profiles
  for each row execute function private.sync_profile_to_registrations();

-- ------------------------------------------------------------------ who may call what
-- Functions are callable by everyone by default, so close each one and open only what is needed.
revoke execute on function private.payments_ready(), private.seats_used(uuid), private.hold_until(integer, timestamptz),
  private.new_registration_code(), private.clean_answers(uuid, jsonb), private.promote_waitlist(uuid),
  private.registration_tick(), private.capacity_changed(), private.release_orphaned_registration(),
  private.sync_profile_to_registrations() from public, anon, authenticated;

revoke execute on function public.register_for_event(uuid, uuid, jsonb, text, jsonb), public.cancel_registration(uuid),
  public.my_registrations(), public.admin_cancel_registration(uuid, text), public.event_availability(uuid[])
  from public, anon, authenticated;
grant execute on function public.register_for_event(uuid, uuid, jsonb, text, jsonb), public.cancel_registration(uuid),
  public.my_registrations(), public.admin_cancel_registration(uuid, text) to authenticated;
grant execute on function public.event_availability(uuid[]) to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('registration-tick', '* * * * *', 'select private.registration_tick()');
    -- A job that runs every minute writes a lot of history; keep one week of it (free plan has 500 MB).
    perform cron.schedule('cron-history-cleanup', '23 2 * * *',
      'delete from cron.job_run_details where end_time < now() - interval ''7 days''');
  end if;
end $$;
