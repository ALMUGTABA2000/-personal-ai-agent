insert into auth.users(id) values
('11111111-1111-4111-8111-111111111111'),
('33333333-3333-4333-8333-333333333333');
insert into public.projects(id, owner_id, name) values
('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','Owner project'),
('44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','Other project');

-- Simulate a successful Storage upload before metadata finalization.
insert into storage.objects(bucket_id, name)
values ('project-artifacts','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/v2/README.md');

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);

do $$
declare v integer; result jsonb; docs integer;
begin
  v := public.reserve_project_artifact_version('22222222-2222-4222-8222-222222222222');
  if v <> 1 then raise exception 'first version should be 1, got %', v; end if;
  v := public.reserve_project_artifact_version('22222222-2222-4222-8222-222222222222');
  if v <> 2 then raise exception 'second version should be 2, got %', v; end if;

  result := public.finalize_project_artifact_version(
    '22222222-2222-4222-8222-222222222222', 2,
    '[{"path":"README.md","object_key":"11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/v2/README.md","mime_type":"text/markdown","size_bytes":5,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"documentation"}]'::jsonb
  );
  if result ->> 'version' <> '2' then raise exception 'finalize returned wrong version'; end if;
  begin
    perform public.finalize_project_artifact_version(
      '22222222-2222-4222-8222-222222222222', 2,
      '[{"path":"README.md","object_key":"11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/v2/README.md","mime_type":"text/markdown","size_bytes":5,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"documentation"}]'::jsonb
    );
    raise exception 'completed version unexpectedly finalized twice';
  exception when object_not_in_prerequisite_state then
    if sqlerrm <> 'VERSION_NOT_RESERVED' then raise; end if;
  end;
  select count(*) into docs from public.documents where source_type = 'project_artifact';
  if docs <> 1 then raise exception 'expected one document row, got %', docs; end if;

  begin
    perform public.reserve_project_artifact_version('44444444-4444-4444-8444-444444444444');
    raise exception 'cross-owner reservation unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;

  v := public.reserve_project_artifact_version('22222222-2222-4222-8222-222222222222');
  begin
    perform public.finalize_project_artifact_version(
      '22222222-2222-4222-8222-222222222222', v,
      '[{"path":"bad.bin","object_key":"11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/v3/bad.bin","mime_type":"application/octet-stream","size_bytes":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"backend"}]'::jsonb
    );
    raise exception 'unsupported MIME type unexpectedly succeeded';
  exception when invalid_parameter_value then
    if sqlerrm <> 'INVALID_ARTIFACT_MIME_TYPE' then raise; end if;
  end;

  v := public.reserve_project_artifact_version('22222222-2222-4222-8222-222222222222');
  begin
    perform public.finalize_project_artifact_version(
      '22222222-2222-4222-8222-222222222222', v,
      '[{"path":"missing.txt","object_key":"11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/v4/missing.txt","mime_type":"text/plain","size_bytes":1,"sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","kind":"documentation"}]'::jsonb
    );
    raise exception 'missing Storage object unexpectedly succeeded';
  exception when invalid_parameter_value then
    if sqlerrm <> 'ARTIFACT_OBJECT_NOT_FOUND' then raise; end if;
  end;
end $$;

-- The authenticated owner may upload only into their own first-level folder.
insert into storage.objects(bucket_id, name)
values ('project-artifacts','11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/v5/notes.txt');

do $$
begin
  begin
    insert into storage.objects(bucket_id, name)
    values ('project-artifacts','33333333-3333-4333-8333-333333333333/44444444-4444-4444-8444-444444444444/v1/secret.txt');
    raise exception 'cross-owner Storage write unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
