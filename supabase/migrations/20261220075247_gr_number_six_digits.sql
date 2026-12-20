-- GR numbers are exactly 6 digits. The registry is still empty, so the stricter rule is safe to add.
alter table public.registry_people drop constraint registry_gr_format;
alter table public.registry_people add constraint registry_gr_format check (gr_number ~ '^[0-9]{6}$');
