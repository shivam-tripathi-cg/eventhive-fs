-- Phase 2b: one-time codes, rate limits, account creation helpers and account blocking.

-- ------------------------------------------------------------------ server-only tables
-- RLS on with NO policies: browsers can never read or write these. Only Edge Functions (service role) use them.
create table public.signup_codes (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('signup','guest','reset')),
  target text not null,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index signup_codes_target_idx on public.signup_codes (purpose, target, created_at desc);
alter table public.signup_codes enable row level security;
revoke all on public.signup_codes from anon, authenticated;
grant select, insert, update, delete on public.signup_codes to service_role;

create table public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (bucket, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- ------------------------------------------------------------------ server-only functions
-- Counts one hit in a fixed time window. Returns false once the limit is passed.
create or replace function public.hit_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql set search_path = ''
as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into public.rate_limits as r (bucket, window_start) values (p_bucket, v_start)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if random() < 0.01 then
    delete from public.rate_limits where window_start < now() - interval '2 days';
  end if;
  return v_hits <= p_limit;
end $$;

-- Stores a new code. Returns 0 when stored, or the seconds to wait if one was sent very recently.
create or replace function public.issue_code(p_purpose text, p_target text, p_code_hash text,
  p_ttl_seconds integer default 600, p_cooldown_seconds integer default 60)
returns integer language plpgsql set search_path = ''
as $$
declare v_last timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_purpose || '|' || p_target, 0));
  select max(created_at) into v_last from public.signup_codes where purpose = p_purpose and target = p_target;
  if v_last is not null and v_last > now() - make_interval(secs => p_cooldown_seconds) then
    return greatest(1, ceil(extract(epoch from (v_last + make_interval(secs => p_cooldown_seconds) - now())))::integer);
  end if;
  delete from public.signup_codes where (purpose = p_purpose and target = p_target) or created_at < now() - interval '1 day';
  insert into public.signup_codes (purpose, target, code_hash, expires_at)
  values (p_purpose, p_target, p_code_hash, now() + make_interval(secs => p_ttl_seconds));
  return 0;
end $$;

-- Checks a code once. The row is locked so parallel guesses are counted one by one.
create or replace function public.check_code(p_purpose text, p_target text, p_code_hash text, p_max_attempts integer default 5)
returns text language plpgsql set search_path = ''
as $$
declare v public.signup_codes%rowtype;
begin
  select * into v from public.signup_codes
   where purpose = p_purpose and target = p_target
   order by created_at desc limit 1 for update;
  if not found or v.consumed_at is not null then return 'none'; end if;
  if v.expires_at <= now() then return 'expired'; end if;
  if v.attempts >= p_max_attempts then return 'locked'; end if;
  if v.code_hash <> p_code_hash then
    update public.signup_codes set attempts = attempts + 1 where id = v.id;
    return case when v.attempts + 1 >= p_max_attempts then 'locked' else 'wrong' end;
  end if;
  update public.signup_codes set consumed_at = now(), attempts = attempts + 1 where id = v.id;
  return 'ok';
end $$;

-- Links a new auth user to a registry row. All checks and writes happen in one transaction.
create or replace function public.complete_registry_signup(p_user_id uuid, p_gr text)
returns void language plpgsql set search_path = ''
as $$
declare r public.registry_people%rowtype;
begin
  select * into r from public.registry_people where gr_number = p_gr for update;
  if not found then raise exception 'GR_NOT_FOUND'; end if;
  if not r.is_active then raise exception 'GR_INACTIVE'; end if;
  if r.claimed_by is not null then raise exception 'GR_CLAIMED'; end if;
  insert into public.profiles (user_id, account_type, registry_id, gr_number, full_name, email, phone,
                               date_of_birth, gender, program_name, department_name)
  values (p_user_id, r.kind, r.id, r.gr_number, r.full_name, r.email, r.phone, r.date_of_birth, r.gender,
          (select name from public.programs where id = r.program_id),
          (select name from public.departments where id = r.department_id));
  update public.registry_people set claimed_by = p_user_id, claimed_at = now() where id = r.id;
end $$;

create or replace function public.create_guest_profile(p_user_id uuid, p_full_name text, p_email text,
  p_phone text, p_date_of_birth date, p_gender text)
returns void language plpgsql set search_path = ''
as $$
begin
  if p_phone is null or p_date_of_birth is null or p_gender is null then raise exception 'MISSING_DETAILS'; end if;
  insert into public.profiles (user_id, account_type, full_name, email, phone, date_of_birth, gender)
  values (p_user_id, 'guest', p_full_name, lower(btrim(p_email)), p_phone, p_date_of_birth, p_gender);
end $$;

create or replace function public.submit_verification_request(p_gr text, p_full_name text, p_email text, p_phone text, p_message text)
returns void language plpgsql set search_path = ''
as $$
declare v_email text := lower(btrim(p_email));
begin
  if p_gr !~ '^[0-9]{6}$' or length(btrim(p_full_name)) < 2 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'BAD_REQUEST';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('verification|' || p_gr, 0));
  if exists (select 1 from public.verification_requests where gr_number = p_gr and email = v_email and status = 'open') then
    return;
  end if;
  insert into public.verification_requests (gr_number, full_name, email, phone, message)
  values (p_gr, left(btrim(p_full_name), 120), left(v_email, 200),
          nullif(left(btrim(coalesce(p_phone, '')), 20), ''), nullif(left(btrim(coalesce(p_message, '')), 500), ''));
end $$;

-- The service role cannot read the auth schema through the API, so these two small helpers do it.
create or replace function public.server_find_account(p_email text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', u.id,
    'has_profile', exists (select 1 from public.profiles p where p.user_id = u.id),
    'is_staff', exists (select 1 from public.admin_staff s where s.user_id = u.id))
  from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1
$$;

create or replace function public.server_revoke_sessions(p_user_id uuid)
returns void language sql security definer set search_path = ''
as $$ delete from auth.sessions where user_id = p_user_id $$;

-- Functions are callable by everyone by default. Lock these to the server.
do $$
declare f regprocedure;
begin
  foreach f in array array[
    'public.hit_rate_limit(text,integer,integer)', 'public.issue_code(text,text,text,integer,integer)',
    'public.check_code(text,text,text,integer)', 'public.complete_registry_signup(uuid,text)',
    'public.create_guest_profile(uuid,text,text,text,date,text)',
    'public.submit_verification_request(text,text,text,text,text)',
    'public.server_find_account(text)', 'public.server_revoke_sessions(uuid)']::regprocedure[]
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ guest profile rules
create or replace function private.validate_guest_profile() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.account_type <> 'guest' then return new; end if;
  new.full_name := btrim(new.full_name);
  new.phone := nullif(btrim(coalesce(new.phone, '')), '');
  if length(new.full_name) < 2 or length(new.full_name) > 120 then raise exception 'Name must be 2 to 120 characters.'; end if;
  if new.phone is not null and new.phone !~ '^\+?[0-9][0-9 -]{7,18}$' then raise exception 'Phone number is not valid.'; end if;
  if new.date_of_birth is not null and (new.date_of_birth > current_date or new.date_of_birth < date '1940-01-01') then
    raise exception 'Date of birth is not valid.';
  end if;
  if tg_op = 'UPDATE' and ((old.phone is not null and new.phone is null)
      or (old.date_of_birth is not null and new.date_of_birth is null)
      or (old.gender is not null and new.gender is null)) then
    raise exception 'Phone, date of birth and gender cannot be left empty.';
  end if;
  return new;
end $$;
create trigger profiles_validate_guest before insert or update on public.profiles
  for each row execute function private.validate_guest_profile();

create trigger profiles_guest_audit after update on public.profiles
  for each row
  when (old.account_type = 'guest' and (old.full_name, old.phone, old.date_of_birth, old.gender)
        is distinct from (new.full_name, new.phone, new.date_of_birth, new.gender))
  execute function private.audit_row_change('user_id');

-- ------------------------------------------------------------------ blocking accounts
-- is_active follows the student registry; blocked_at is the admin's own block. Either one stops login.
alter table public.profiles add column blocked_at timestamptz;
alter table public.profiles add column blocked_by uuid references auth.users (id) on delete set null;

-- A guest's email is their login, and is_active belongs to the registry: neither is editable directly.
revoke update (email, is_active) on public.profiles from authenticated;

create or replace function private.sync_account_access() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_blocked boolean := (not new.is_active) or new.blocked_at is not null;
begin
  if tg_op = 'UPDATE' then
    if old.is_active = new.is_active and old.blocked_at is not distinct from new.blocked_at then return null; end if;
  elsif not v_blocked then
    return null;
  end if;
  if exists (select 1 from public.admin_staff where user_id = new.user_id) then return null; end if;
  update auth.users set banned_until = case when v_blocked then now() + interval '100 years' end where id = new.user_id;
  if v_blocked then delete from auth.sessions where user_id = new.user_id; end if;
  return null;
end $$;
create trigger profiles_access after insert or update of is_active, blocked_at on public.profiles
  for each row execute function private.sync_account_access();

create or replace function public.set_account_blocked(p_user_id uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_permission('users.manage') then
    raise exception 'Not allowed. You need the users permission and 2-step login.' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then raise exception 'You cannot block your own account.'; end if;
  if exists (select 1 from public.admin_staff where user_id = p_user_id) then
    raise exception 'Admin accounts are managed by the super admin.';
  end if;
  update public.profiles
     set blocked_at = case when p_blocked then now() end,
         blocked_by = case when p_blocked then (select auth.uid()) end
   where user_id = p_user_id;
  if not found then raise exception 'Account not found.'; end if;
  insert into public.audit_log (actor_id, action, entity, entity_id)
  values ((select auth.uid()), case when p_blocked then 'BLOCK_ACCOUNT' else 'UNBLOCK_ACCOUNT' end, 'profiles', p_user_id::text);
end $$;
revoke execute on function public.set_account_blocked(uuid, boolean) from public, anon;
grant execute on function public.set_account_blocked(uuid, boolean) to authenticated;

-- ------------------------------------------------------------------ correction request spam guard
create or replace function private.limit_correction_requests() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (select count(*) from public.profile_correction_requests where user_id = new.user_id and status = 'open') >= 3 then
    raise exception 'You already have 3 open requests. Please wait for the admin to reply.';
  end if;
  return new;
end $$;
create trigger correction_requests_limit before insert on public.profile_correction_requests
  for each row execute function private.limit_correction_requests();
