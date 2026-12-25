-- Public bucket for event images. Anyone can open a file by its URL; only event admins with 2-step can add or remove.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-media', 'event-media', true, 3145728, '{image/jpeg,image/png,image/webp}');
create policy "event admins list event media" on storage.objects for select to authenticated
  using (bucket_id = 'event-media' and (select private.has_permission('events.manage')));
create policy "event admins upload event media" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-media' and (select private.has_permission('events.manage')));
create policy "event admins remove event media" on storage.objects for delete to authenticated
  using (bucket_id = 'event-media' and (select private.has_permission('events.manage')));
