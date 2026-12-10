-- Private bucket for the shared rules library. Only people Codecii lets in can read it;
-- uploads come from the private codecii-library repo's workflow with the service key (which bypasses RLS).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('codecii-library', 'codecii-library', false, 52428800, array['application/json'])
on conflict (id) do update set public = false;

drop policy if exists codecii_library_read on storage.objects;
create policy codecii_library_read on storage.objects for select to authenticated
  using (bucket_id = 'codecii-library' and (select public.codecii_my_role()) is not null);
