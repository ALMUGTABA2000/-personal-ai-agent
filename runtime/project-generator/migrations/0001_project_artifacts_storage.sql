-- Draft only. Review before applying to any Supabase project.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-artifacts', 'project-artifacts', false, 1048576,
  array['text/html','text/css','text/javascript','application/json','text/markdown','text/plain','application/sql'])
on conflict (id) do nothing;

create policy "project_artifacts_select_own" on storage.objects for select to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "project_artifacts_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "project_artifacts_update_own" on storage.objects for update to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "project_artifacts_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'project-artifacts' and (storage.foldername(name))[1] = (select auth.uid())::text);
