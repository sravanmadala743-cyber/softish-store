-- Keep B2 upload reservations aligned with the consent field written by the
-- current publisher flow. The prior function checked the retired
-- unscanned_upload_confirmed_at field and rejected otherwise valid uploads.
create or replace function public.reserve_b2_upload_session(
  _id uuid,
  _submission_id uuid,
  _owner_id uuid,
  _object_key text,
  _upload_id text,
  _original_filename text,
  _expected_size bigint,
  _part_size bigint,
  _last_modified_ms bigint,
  _max_file_bytes bigint,
  _max_submission_bytes bigint,
  _expires_at timestamptz,
  _file_kind text default 'distribution'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_total bigint;
  submission_status text;
  scan_consent_at timestamptz;
  is_release_upload boolean;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Trusted upload service required' using errcode = '42501';
  end if;
  if _file_kind not in ('distribution', 'patch')
    or _expected_size < 1 or _expected_size > _max_file_bytes or _max_submission_bytes < _expected_size then
    raise exception 'Upload size or file kind exceeds the configured limit' using errcode = '22023';
  end if;
  if pg_catalog.ceil(_expected_size::numeric / _part_size::numeric) > 10000 then
    raise exception 'The selected part size would exceed the B2 multipart limit' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(_submission_id::text, 0));
  select ps.status, ps.private_scan_consent_at
    into submission_status, scan_consent_at
    from public.product_submissions ps
    where ps.id = _submission_id and ps.owner_id = _owner_id
    for update;

  is_release_upload := submission_status = 'approved' and exists (
    select 1 from public.products p
    where p.submission_id = _submission_id and p.owner_id = _owner_id and p.status = 'active'
  );
  if submission_status is null or (not is_release_upload and (
    submission_status not in ('draft', 'uploading', 'rejected') or scan_consent_at is null
  )) then
    raise exception 'This publisher submission cannot accept a B2 upload' using errcode = '42501';
  end if;

  if is_release_upload then
    select
      coalesce((select pg_catalog.sum(sf.byte_size) from public.submission_files sf
        where sf.submission_id = _submission_id
          and not exists (select 1 from public.product_release_files rf where rf.file_id = sf.id)
          and not exists (select 1 from public.product_release_patches rp where rp.patch_file_id = sf.id or rp.signature_file_id = sf.id)), 0)
      + coalesce((select pg_catalog.sum(s.expected_size) from public.b2_upload_sessions s
        where s.submission_id = _submission_id and s.expires_at > now()
          and (s.completed_at is null or not exists (select 1 from public.submission_files sf where sf.storage_provider = 'b2' and sf.storage_path = s.object_key))), 0)
      into current_total;
  else
    select
      coalesce((select pg_catalog.sum(sf.byte_size) from public.submission_files sf where sf.submission_id = _submission_id), 0)
      + coalesce((select pg_catalog.sum(s.expected_size) from public.b2_upload_sessions s
        where s.submission_id = _submission_id and s.expires_at > now()
          and (s.completed_at is null or not exists (select 1 from public.submission_files sf where sf.submission_id = s.submission_id and sf.storage_provider = 'b2' and sf.storage_path = s.object_key))), 0)
      into current_total;
  end if;

  if current_total + _expected_size > _max_submission_bytes then
    raise exception 'The submission exceeds its configured combined upload limit' using errcode = '22023';
  end if;

  insert into public.b2_upload_sessions(
    id, submission_id, owner_id, object_key, upload_id, original_filename,
    expected_size, part_size, last_modified_ms, expires_at, file_kind
  ) values (
    _id, _submission_id, _owner_id, _object_key, _upload_id, _original_filename,
    _expected_size, _part_size, _last_modified_ms, _expires_at, _file_kind
  );
  return _id;
end;
$$;

revoke all on function public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz, text)
  to service_role;
