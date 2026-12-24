-- 1) Departments are removed everywhere. 2) People whose GR number is not on the university list can create their own account.

-- ------------------------------------------------------------------ 1. remove departments
-- Functions that mention department columns are replaced first, so nothing breaks while the columns go away.
create or replace function private.sync_registry_to_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles p set
    gr_number = new.gr_number, full_name = new.full_name, email = new.email, phone = new.phone,
    date_of_birth = new.date_of_birth, gender = new.gender,
    program_name = (select name from public.programs where id = new.program_id),
    is_active = new.is_active, updated_at = now()
  where p.registry_id = new.id;
  return null;
end $$;

create or replace function private.sync_list_rename() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set program_name = new.name, updated_at = now()
  where registry_id in (select id from public.registry_people where program_id = new.id);
  return null;
end $$;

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
                               date_of_birth, gender, program_name)
  values (p_user_id, r.kind, r.id, r.gr_number, r.full_name, r.email, r.phone, r.date_of_birth, r.gender,
          (select name from public.programs where id = r.program_id));
  update public.registry_people set claimed_by = p_user_id, claimed_at = now() where id = r.id;
end $$;

drop table public.departments cascade;
alter table public.registry_people drop column department_id;
alter table public.profiles drop column department_name;

-- ------------------------------------------------------------------ 2. accounts for people who are not on the list
-- "Unlisted" = a student or faculty profile with no registry row. Their details are what they typed, so the admin can see
-- them as such, edit them, or remove them.
alter table public.signup_codes drop constraint signup_codes_purpose_check;
alter table public.signup_codes add constraint signup_codes_purpose_check check (purpose in ('signup', 'guest', 'reset', 'self'));

-- One account per GR number, enforced by the database (the internal login address already does this too).
create unique index profiles_gr_unique on public.profiles (gr_number) where gr_number is not null;

-- Visitors need the program list on the create-account page. Only active programs, only these columns.
grant select (id, name, sort) on public.programs to anon;
create policy "visitors read active programs" on public.programs for select to anon, authenticated using (is_active);

create or replace function public.create_unlisted_profile(p_user_id uuid, p_gr text, p_kind text, p_full_name text, p_email text,
  p_phone text, p_date_of_birth date, p_gender text, p_program_id uuid)
returns void language plpgsql set search_path = ''
as $$
declare v_program text;
begin
  if p_gr !~ '^[0-9]{6}$' or p_kind not in ('student', 'faculty') or p_phone is null or p_date_of_birth is null or p_gender is null then
    raise exception 'BAD_REQUEST';
  end if;
  if exists (select 1 from public.registry_people where gr_number = p_gr) then raise exception 'GR_LISTED'; end if;
  if p_kind = 'student' then
    select name into v_program from public.programs where id = p_program_id and is_active;
    if v_program is null then raise exception 'PROGRAM_REQUIRED'; end if;
  end if;
  insert into public.profiles (user_id, account_type, gr_number, full_name, email, phone, date_of_birth, gender, program_name)
  values (p_user_id, p_kind, p_gr, p_full_name, lower(btrim(p_email)), p_phone, p_date_of_birth, p_gender, v_program);
end $$;
revoke execute on function public.create_unlisted_profile(uuid, text, text, text, text, text, date, text, uuid) from public, anon, authenticated;
grant execute on function public.create_unlisted_profile(uuid, text, text, text, text, text, date, text, uuid) to service_role;

-- Same checks as for guests now also apply to unlisted people (name, phone, date of birth rules).
create or replace function private.validate_guest_profile() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.registry_id is not null then return new; end if;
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

drop trigger profiles_guest_audit on public.profiles;
create trigger profiles_guest_audit after update on public.profiles
  for each row
  when (old.registry_id is null and (old.full_name, old.phone, old.date_of_birth, old.gender, old.program_name)
        is distinct from (new.full_name, new.phone, new.date_of_birth, new.gender, new.program_name))
  execute function private.audit_row_change('user_id');

-- Admins with the users permission can edit guests and unlisted people. Registry people are edited in the registry.
drop policy "user admins edit guest profiles" on public.profiles;
create policy "user admins edit unlisted profiles" on public.profiles for update to authenticated
  using (private.has_permission('users.manage') and registry_id is null)
  with check (private.has_permission('users.manage') and registry_id is null);
grant update (program_name) on public.profiles to authenticated;

-- Removes an unlisted account, for example when someone used another person's GR number.
create or replace function public.remove_unlisted_account(p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_permission('users.manage') then
    raise exception 'Not allowed. You need the users permission and 2-step login.' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then raise exception 'You cannot remove your own account.'; end if;
  if exists (select 1 from public.admin_staff where user_id = p_user_id) then
    raise exception 'Admin accounts are managed by the super admin.';
  end if;
  if not exists (select 1 from public.profiles where user_id = p_user_id and registry_id is null and account_type <> 'guest') then
    raise exception 'Only accounts that are not on the university list can be removed here.';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id) values ((select auth.uid()), 'REMOVE_ACCOUNT', 'profiles', p_user_id::text);
  delete from auth.users where id = p_user_id;
end $$;
revoke execute on function public.remove_unlisted_account(uuid) from public, anon;
grant execute on function public.remove_unlisted_account(uuid) to authenticated;

-- An admin cannot add a GR number to the list while an unlisted account still uses it: remove or check that account first.
create or replace function private.registry_gr_free() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where gr_number = new.gr_number and registry_id is null) then
    raise exception 'Someone already created their own account with GR number %. Open Users, check that account, remove it if it is wrong, then add the person here.', new.gr_number;
  end if;
  return new;
end $$;
create trigger registry_zz_gr_free before insert or update of gr_number on public.registry_people
  for each row execute function private.registry_gr_free();
