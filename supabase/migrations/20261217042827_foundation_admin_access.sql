-- Phase 1 foundation: admin roles, permissions, site settings, audit log.
-- Security model: RLS deny-by-default; admin writes need an active staff row AND MFA (aal2).

create schema if not exists private;
grant usage on schema private to authenticated;
revoke all on schema private from anon;

-- ---------------------------------------------------------------- permission catalog
create table public.admin_permissions (
  key text primary key,
  description text not null,
  sort integer not null default 100
);
alter table public.admin_permissions enable row level security;
revoke all on public.admin_permissions from anon;
grant select on public.admin_permissions to authenticated;
create policy "staff can read the permission catalog" on public.admin_permissions
  for select to authenticated using (true);

insert into public.admin_permissions (key, description, sort) values
  ('events.manage',        'Create, edit and publish events', 10),
  ('registrations.manage', 'View and manage registrations, waiting lists and attendees', 20),
  ('payments.approve',     'Verify and approve payments', 30),
  ('students.manage',      'Manage the student and faculty registry', 40),
  ('users.manage',         'View users and disable accounts', 50),
  ('content.manage',       'Edit site settings, pages and the featured event', 60),
  ('media.moderate',       'Approve user-submitted media and applications', 70),
  ('notifications.send',   'Send announcements', 80),
  ('audit.view',           'View the audit log', 90);

-- ---------------------------------------------------------------- staff
create table public.admin_staff (
  user_id uuid primary key references auth.users (id) on delete restrict,
  role text not null check (role in ('super_admin', 'admin')),
  permissions text[] not null default '{}',
  is_active boolean not null default true,
  display_name text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Exactly one super admin can exist.
create unique index admin_staff_single_super_admin on public.admin_staff ((role)) where role = 'super_admin';
alter table public.admin_staff enable row level security;
revoke all on public.admin_staff from anon;
grant select, insert, update, delete on public.admin_staff to authenticated;

-- ---------------------------------------------------------------- site settings
create table public.site_settings (
  key text primary key,
  value jsonb not null default 'null'::jsonb,
  is_public boolean not null default false,
  description text,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
revoke all on public.site_settings from anon;
grant select on public.site_settings to anon;
grant select, insert, update, delete on public.site_settings to authenticated;

insert into public.site_settings (key, value, is_public, description) values
  ('brand_name',        '"EventHive"',                  true,  'Site name'),
  ('university_name',   '"Swaminarayan University"',    true,  'University shown in the footer and on passes'),
  ('tagline',           '"Find it. Book it. Walk in."', true,  'Home page tagline'),
  ('logo_url',          'null',                         true,  'Logo image (placeholder until provided)'),
  ('favicon_url',       'null',                         true,  'Favicon image (placeholder until provided)'),
  ('support_email',     'null',                         true,  'Support email shown to users'),
  ('helpline',          'null',                         true,  'Helpline number shown to users'),
  ('featured_event_id', 'null',                         true,  'Event shown as Trending now and in the navbar'),
  ('payment_qr_url',    'null',                         false, 'Owner payment QR image (shown only while paying)'),
  ('payment_upi_id',    'null',                         false, 'Owner UPI id'),
  ('payment_payee_name','null',                         false, 'Name shown on the payment screen'),
  ('payment_hold_hours','24',                           false, 'Hours a seat is held while payment is pending');

-- ---------------------------------------------------------------- audit log
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_at_idx on public.audit_log (created_at desc);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon;
grant select on public.audit_log to authenticated;

-- ---------------------------------------------------------------- helper functions (private)
create or replace function private.is_aal2() returns boolean
language sql stable set search_path = ''
as $$ select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2' $$;

create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.admin_staff s where s.user_id = (select auth.uid()) and s.is_active)
$$;

create or replace function private.is_super_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_aal2() and exists (
    select 1 from public.admin_staff s
    where s.user_id = (select auth.uid()) and s.is_active and s.role = 'super_admin')
$$;

create or replace function private.has_permission(perm text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_aal2() and exists (
    select 1 from public.admin_staff s
    where s.user_id = (select auth.uid()) and s.is_active
      and (s.role = 'super_admin' or perm = any (s.permissions)))
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_aal2(), private.is_staff(), private.is_super_admin(), private.has_permission(text) to authenticated;

-- ---------------------------------------------------------------- trigger functions (private)
create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;

create or replace function private.touch_site_setting() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); new.updated_by := (select auth.uid()); return new; end $$;

create or replace function private.audit_row_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb; v_new jsonb; v_id text;
begin
  if tg_op = 'INSERT' then v_new := to_jsonb(new); v_id := v_new ->> tg_argv[0];
  elsif tg_op = 'UPDATE' then v_old := to_jsonb(old); v_new := to_jsonb(new); v_id := v_new ->> tg_argv[0];
  else v_old := to_jsonb(old); v_id := v_old ->> tg_argv[0];
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values ((select auth.uid()), tg_op, tg_table_name, v_id,
          jsonb_strip_nulls(jsonb_build_object('old', v_old, 'new', v_new)));
  return null;
end $$;

create or replace function private.validate_staff_permissions() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from unnest(new.permissions) p where p not in (select key from public.admin_permissions)) then
    raise exception 'Unknown permission in list';
  end if;
  return new;
end $$;

create or replace function private.guard_super_admin() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if coalesce(current_setting('app.allow_super_admin_change', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    if old.role = 'super_admin' then
      raise exception 'The super admin cannot be removed. Transfer the role first.';
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if old.role = 'super_admin' and (new.role <> 'super_admin' or new.is_active = false or new.user_id <> old.user_id) then
      raise exception 'The super admin cannot be changed or disabled. Transfer the role first.';
    end if;
    if old.role <> 'super_admin' and new.role = 'super_admin' then
      raise exception 'Use transfer_super_admin to change the super admin.';
    end if;
    return new;
  else
    if new.role = 'super_admin' and (select auth.uid()) is not null then
      raise exception 'The super admin can only be created by the project owner.';
    end if;
    return new;
  end if;
end $$;

-- ---------------------------------------------------------------- triggers
create trigger admin_staff_guard before insert or update or delete on public.admin_staff
  for each row execute function private.guard_super_admin();
create trigger admin_staff_validate before insert or update on public.admin_staff
  for each row execute function private.validate_staff_permissions();
create trigger admin_staff_touch before update on public.admin_staff
  for each row execute function private.touch_updated_at();
create trigger admin_staff_audit after insert or update or delete on public.admin_staff
  for each row execute function private.audit_row_change('user_id');

create trigger site_settings_touch before insert or update on public.site_settings
  for each row execute function private.touch_site_setting();
create trigger site_settings_audit after insert or update or delete on public.site_settings
  for each row execute function private.audit_row_change('key');

-- ---------------------------------------------------------------- RLS policies
create policy "staff read own row, super admin reads all" on public.admin_staff
  for select to authenticated
  using (user_id = (select auth.uid()) or private.is_super_admin());
create policy "super admin adds admins" on public.admin_staff
  for insert to authenticated
  with check (private.is_super_admin() and role = 'admin');
create policy "super admin edits admins" on public.admin_staff
  for update to authenticated
  using (private.is_super_admin() and role = 'admin')
  with check (private.is_super_admin() and role = 'admin');
create policy "super admin removes admins" on public.admin_staff
  for delete to authenticated
  using (private.is_super_admin() and role = 'admin');

create policy "public settings are readable by everyone" on public.site_settings
  for select to anon using (is_public);
create policy "settings readable by signed-in users and content admins" on public.site_settings
  for select to authenticated using (is_public or private.has_permission('content.manage'));
create policy "content admins add settings" on public.site_settings
  for insert to authenticated with check (private.has_permission('content.manage'));
create policy "content admins edit settings" on public.site_settings
  for update to authenticated
  using (private.has_permission('content.manage'))
  with check (private.has_permission('content.manage'));
create policy "content admins delete settings" on public.site_settings
  for delete to authenticated using (private.has_permission('content.manage'));

create policy "audit viewers read the log" on public.audit_log
  for select to authenticated using (private.has_permission('audit.view'));

-- ---------------------------------------------------------------- public RPCs
create or replace function public.my_admin_access() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
        'is_staff', true,
        'role', s.role,
        'is_active', s.is_active,
        'aal2', private.is_aal2(),
        'permissions', case when s.role = 'super_admin'
            then (select coalesce(jsonb_agg(p.key order by p.sort), '[]'::jsonb) from public.admin_permissions p)
            else to_jsonb(s.permissions) end)
     from public.admin_staff s where s.user_id = (select auth.uid())),
    jsonb_build_object('is_staff', false))
$$;

create or replace function public.transfer_super_admin(new_super_admin uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if not private.is_super_admin() then
    raise exception 'Only the super admin can do this, after 2-step verification.';
  end if;
  if me = new_super_admin then
    raise exception 'Choose a different admin.';
  end if;
  if not exists (select 1 from public.admin_staff where user_id = new_super_admin and role = 'admin' and is_active) then
    raise exception 'The new super admin must be an active admin.';
  end if;
  perform set_config('app.allow_super_admin_change', 'on', true);
  update public.admin_staff set role = 'admin' where user_id = me;
  update public.admin_staff set role = 'super_admin', permissions = '{}' where user_id = new_super_admin;
  perform set_config('app.allow_super_admin_change', 'off', true);
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (me, 'TRANSFER_SUPER_ADMIN', 'admin_staff', new_super_admin::text,
          jsonb_build_object('from', me, 'to', new_super_admin));
end $$;

revoke execute on function public.my_admin_access(), public.transfer_super_admin(uuid) from public, anon;
grant execute on function public.my_admin_access(), public.transfer_super_admin(uuid) to authenticated;
