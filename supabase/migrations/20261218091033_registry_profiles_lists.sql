-- Phase 2a: programs, departments, student/faculty registry, profiles, verification and correction requests.

-- ------------------------------------------------------------------ lookup lists (admin managed)
create table public.programs (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort integer not null default 100,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.programs enable row level security;
alter table public.departments enable row level security;
revoke all on public.programs, public.departments from anon;
grant select, insert, update on public.programs, public.departments to authenticated;

insert into public.programs (name, sort) values
  ('MBBS',10),('BDS',20),('BAMS',30),('BHMS',40),('BPT',50),('B.Pharm',60),('B.Sc Nursing',70),('GNM',75),
  ('B.Tech CSE',100),('B.Tech IT',110),('B.Tech AI & ML',120),('B.Tech Mechanical',130),('B.Tech Civil',140),
  ('B.Tech Electrical',150),('B.Tech Electronics & Communication',160),('B.Tech',199),
  ('BCA',200),('BBA',210),('B.Com',220),('B.Sc',230),('BA',240),('LLB',250),('BA LLB',260),('B.Arch',270),('B.Ed',280),('B.Des',290),
  ('M.Tech',300),('MBA',310),('MCA',320),('M.Sc',330),('M.Com',340),('MA',350),('LLM',360),('M.Pharm',370),('MD',380),('MS',390),('MPT',400),
  ('Ph.D',500),('Diploma',600);
insert into public.departments (name, sort) values
  ('Computer Science & Engineering',10),('Information Technology',20),('Artificial Intelligence & Machine Learning',30),
  ('Mechanical Engineering',40),('Civil Engineering',50),('Electrical Engineering',60),('Electronics & Communication',70),
  ('Medicine',100),('Dentistry',110),('Ayurveda',120),('Homeopathy',130),('Physiotherapy',140),('Pharmacy',150),('Nursing',160),
  ('Law',200),('Management',210),('Commerce',220),('Science',230),('Arts & Humanities',240),('Education',250),
  ('Architecture',260),('Design',270),('Computer Applications',280),('Physics',300),('Chemistry',310),('Mathematics',320),
  ('Administration',400),('Library',410),('Sports',420),('Training & Placement',430);

-- ------------------------------------------------------------------ registry (data, not accounts)
create table public.registry_people (
  id uuid primary key default gen_random_uuid(),
  gr_number text not null,
  kind text not null check (kind in ('student','faculty')),
  full_name text not null check (length(btrim(full_name)) between 2 and 120),
  date_of_birth date not null,
  gender text not null check (gender in ('male','female','other')),
  program_id uuid references public.programs (id) on delete restrict,
  department_id uuid not null references public.departments (id) on delete restrict,
  email text not null,
  phone text,
  is_active boolean not null default true,
  claimed_by uuid unique references auth.users (id) on delete set null,
  claimed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint registry_gr_format check (gr_number ~ '^[A-Z0-9][A-Z0-9._-]{1,29}$'),
  constraint registry_email_format check (email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  constraint registry_student_needs_program check (kind = 'faculty' or program_id is not null)
);
create unique index registry_people_gr_unique on public.registry_people (gr_number);
create index registry_people_name_idx on public.registry_people (lower(full_name));
alter table public.registry_people enable row level security;
revoke all on public.registry_people from anon;
grant select, delete on public.registry_people to authenticated;
grant insert (gr_number, kind, full_name, date_of_birth, gender, program_id, department_id, email, phone, is_active) on public.registry_people to authenticated;
grant update (gr_number, kind, full_name, date_of_birth, gender, program_id, department_id, email, phone, is_active) on public.registry_people to authenticated;

-- ------------------------------------------------------------------ profiles (one per account, read-only for the user)
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  account_type text not null check (account_type in ('student','faculty','guest')),
  registry_id uuid unique references public.registry_people (id) on delete set null,
  gr_number text,
  full_name text not null,
  email text,
  phone text,
  date_of_birth date,
  gender text check (gender in ('male','female','other')),
  program_name text,
  department_name text,
  organization text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from anon;
grant select on public.profiles to authenticated;
grant update (full_name, email, phone, date_of_birth, gender, organization, is_active) on public.profiles to authenticated;

-- ------------------------------------------------------------------ requests
create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  gr_number text not null,
  full_name text not null,
  email text not null,
  phone text,
  message text,
  status text not null default 'open' check (status in ('open','approved','rejected')),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index verification_requests_status_idx on public.verification_requests (status, created_at desc);
alter table public.verification_requests enable row level security;
revoke all on public.verification_requests from anon;
grant select on public.verification_requests to authenticated;
grant update (status) on public.verification_requests to authenticated;

create table public.profile_correction_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  message text not null check (length(btrim(message)) between 5 and 500),
  status text not null default 'open' check (status in ('open','resolved')),
  handled_by uuid references auth.users (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index profile_correction_requests_status_idx on public.profile_correction_requests (status, created_at desc);
alter table public.profile_correction_requests enable row level security;
revoke all on public.profile_correction_requests from anon;
grant select, insert (message) on public.profile_correction_requests to authenticated;
grant update (status) on public.profile_correction_requests to authenticated;

-- ------------------------------------------------------------------ trigger functions
create or replace function private.normalize_registry_person() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.gr_number := upper(regexp_replace(btrim(new.gr_number), '\s+', '', 'g'));
  new.email := lower(btrim(new.email));
  new.full_name := btrim(new.full_name);
  new.phone := nullif(btrim(coalesce(new.phone, '')), '');
  if new.date_of_birth > current_date or new.date_of_birth < date '1940-01-01' then
    raise exception 'Date of birth is not valid.';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := (select auth.uid());
  elsif old.claimed_by is not null and new.gr_number <> old.gr_number then
    raise exception 'GR number cannot be changed after the person has signed up.';
  end if;
  return new;
end $$;

create or replace function private.sync_registry_to_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles p set
    gr_number = new.gr_number, full_name = new.full_name, email = new.email, phone = new.phone,
    date_of_birth = new.date_of_birth, gender = new.gender,
    program_name = (select name from public.programs where id = new.program_id),
    department_name = (select name from public.departments where id = new.department_id),
    is_active = new.is_active, updated_at = now()
  where p.registry_id = new.id;
  return null;
end $$;

create or replace function private.sync_list_rename() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'programs' then
    update public.profiles set program_name = new.name, updated_at = now()
    where registry_id in (select id from public.registry_people where program_id = new.id);
  else
    update public.profiles set department_name = new.name, updated_at = now()
    where registry_id in (select id from public.registry_people where department_id = new.id);
  end if;
  return null;
end $$;

create or replace function private.stamp_handled() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.handled_by := (select auth.uid());
    new.handled_at := now();
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ triggers
create trigger registry_normalize before insert or update on public.registry_people
  for each row execute function private.normalize_registry_person();
create trigger registry_touch before update on public.registry_people
  for each row execute function private.touch_updated_at();
create trigger registry_sync_profile after update on public.registry_people
  for each row execute function private.sync_registry_to_profile();
create trigger registry_audit after insert or update or delete on public.registry_people
  for each row execute function private.audit_row_change('id');
create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger programs_rename after update of name on public.programs
  for each row execute function private.sync_list_rename();
create trigger departments_rename after update of name on public.departments
  for each row execute function private.sync_list_rename();
create trigger programs_audit after insert or update on public.programs
  for each row execute function private.audit_row_change('id');
create trigger departments_audit after insert or update on public.departments
  for each row execute function private.audit_row_change('id');
create trigger verification_requests_stamp before update on public.verification_requests
  for each row execute function private.stamp_handled();
create trigger correction_requests_stamp before update on public.profile_correction_requests
  for each row execute function private.stamp_handled();

-- ------------------------------------------------------------------ RLS policies
create policy "staff read programs" on public.programs for select to authenticated using (private.is_staff());
create policy "student admins add programs" on public.programs for insert to authenticated with check (private.has_permission('students.manage'));
create policy "student admins edit programs" on public.programs for update to authenticated
  using (private.has_permission('students.manage')) with check (private.has_permission('students.manage'));
create policy "staff read departments" on public.departments for select to authenticated using (private.is_staff());
create policy "student admins add departments" on public.departments for insert to authenticated with check (private.has_permission('students.manage'));
create policy "student admins edit departments" on public.departments for update to authenticated
  using (private.has_permission('students.manage')) with check (private.has_permission('students.manage'));

create policy "student admins read registry" on public.registry_people for select to authenticated using (private.has_permission('students.manage'));
create policy "student admins add to registry" on public.registry_people for insert to authenticated with check (private.has_permission('students.manage'));
create policy "student admins edit registry" on public.registry_people for update to authenticated
  using (private.has_permission('students.manage')) with check (private.has_permission('students.manage'));
create policy "student admins delete unclaimed registry rows" on public.registry_people for delete to authenticated
  using (private.has_permission('students.manage') and claimed_by is null);

create policy "people read their own profile" on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy "user admins read profiles" on public.profiles for select to authenticated
  using (private.has_permission('users.manage') or private.has_permission('students.manage'));
create policy "user admins edit guest profiles" on public.profiles for update to authenticated
  using (private.has_permission('users.manage') and account_type = 'guest')
  with check (private.has_permission('users.manage') and account_type = 'guest');

create policy "student admins read verification requests" on public.verification_requests for select to authenticated using (private.has_permission('students.manage'));
create policy "student admins handle verification requests" on public.verification_requests for update to authenticated
  using (private.has_permission('students.manage')) with check (private.has_permission('students.manage'));

create policy "people read their own correction requests" on public.profile_correction_requests for select to authenticated using (user_id = (select auth.uid()));
create policy "user admins read correction requests" on public.profile_correction_requests for select to authenticated using (private.has_permission('users.manage'));
create policy "people send correction requests" on public.profile_correction_requests for insert to authenticated with check (user_id = (select auth.uid()));
create policy "user admins handle correction requests" on public.profile_correction_requests for update to authenticated
  using (private.has_permission('users.manage')) with check (private.has_permission('users.manage'));
