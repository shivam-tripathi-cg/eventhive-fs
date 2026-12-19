-- Supabase gives signed-in users full rights on every new table by default. Keep only what each table needs.
-- RLS still decides which rows; these grants decide which columns and actions exist at all.

revoke all on public.admin_permissions, public.admin_staff, public.site_settings, public.audit_log,
  public.programs, public.departments, public.registry_people, public.profiles,
  public.verification_requests, public.profile_correction_requests from anon, authenticated;

grant select on public.admin_permissions to authenticated;

grant select, delete on public.admin_staff to authenticated;
grant insert (user_id, role, permissions, is_active, display_name, created_by) on public.admin_staff to authenticated;
grant update (role, permissions, is_active, display_name) on public.admin_staff to authenticated;

grant select on public.site_settings to anon;
grant select, delete on public.site_settings to authenticated;
grant insert (key, value, is_public, description) on public.site_settings to authenticated;
grant update (value, is_public, description) on public.site_settings to authenticated;

grant select on public.audit_log to authenticated;

grant select on public.programs, public.departments to authenticated;
grant insert (name, sort, is_active) on public.programs, public.departments to authenticated;
grant update (name, sort, is_active) on public.programs, public.departments to authenticated;

grant select, delete on public.registry_people to authenticated;
grant insert (gr_number, kind, full_name, date_of_birth, gender, program_id, department_id, email, phone, is_active) on public.registry_people to authenticated;
grant update (gr_number, kind, full_name, date_of_birth, gender, program_id, department_id, email, phone, is_active) on public.registry_people to authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, email, phone, date_of_birth, gender, organization, is_active) on public.profiles to authenticated;

grant select on public.verification_requests to authenticated;
grant update (status) on public.verification_requests to authenticated;

grant select on public.profile_correction_requests to authenticated;
grant insert (message) on public.profile_correction_requests to authenticated;
grant update (status) on public.profile_correction_requests to authenticated;

-- New tables are private by default: every future migration must grant explicitly.
alter default privileges in schema public revoke all on tables from anon, authenticated;
do $$
begin
  execute 'alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated';
exception when others then null;
end $$;
