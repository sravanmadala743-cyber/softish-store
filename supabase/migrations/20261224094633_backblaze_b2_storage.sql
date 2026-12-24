-- Add Backblaze B2 for new private distribution binaries while preserving
-- existing Supabase Storage paths, public artwork and all purchase records.

alter table public.submission_files
  add column if not exists storage_provider text not null default 'supabase',
  add column if not exists storage_etag text;

alter table public.submission_files
  drop constraint if exists submission_files_byte_size_check,
  drop constraint if exists submission_files_kind_size_check,
  drop constraint if exists submission_files_sha256_check,
  add constraint submission_files_kind_size_check check (
    (file_kind = 'distribution' and byte_size between 1 and 5497558138880)
    or (file_kind = 'banner' and byte_size between 1 and 8388608)
    or (file_kind = 'icon' and byte_size between 1 and 2097152)
    or (file_kind = 'screenshot' and byte_size between 1 and 8388608)
  ),
  add constraint submission_files_sha256_check check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  add constraint submission_files_storage_provider_check check (storage_provider in ('supabase', 'b2')),
  add constraint submission_files_storage_integrity_check check (
    (storage_provider = 'supabase' and sha256 is not null and storage_etag is null)
    or (storage_provider = 'b2' and file_kind = 'distribution' and sha256 is null and storage_etag is not null)
  );

create table if not exists public.b2_upload_sessions (
  id uuid primary key,
  submission_id uuid not null,
  owner_id uuid not null,
  object_key text not null unique,
  upload_id text not null,
  original_filename text not null check (length(original_filename) between 1 and 240),
  expected_size bigint not null check (expected_size between 1 and 5497558138880),
  part_size bigint not null check (part_size between 5242880 and 5368709120),
  last_modified_ms bigint not null check (last_modified_ms >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  completed_at timestamptz,
  constraint b2_upload_sessions_submission_owner_fkey
    foreign key (submission_id, owner_id)
    references public.product_submissions(id, owner_id) on delete cascade
);

create index if not exists b2_upload_sessions_owner_submission_idx
  on public.b2_upload_sessions(owner_id, submission_id, expires_at);
create index if not exists b2_upload_sessions_expiration_idx
  on public.b2_upload_sessions(expires_at) where completed_at is null;
create unique index if not exists b2_upload_sessions_resume_identity_idx
  on public.b2_upload_sessions(owner_id, submission_id, original_filename, expected_size, last_modified_ms)
  where completed_at is null;

alter table public.b2_upload_sessions enable row level security;
revoke all on public.b2_upload_sessions from anon, authenticated;
grant all on public.b2_upload_sessions to service_role;

create or replace function public.prevent_client_b2_file_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    if tg_op = 'DELETE' and old.storage_provider = 'b2' then
      raise exception 'B2 files must be removed through the authorized storage service' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (old.storage_provider = 'b2' or new.storage_provider = 'b2') then
      raise exception 'B2 storage metadata can only be changed through the authorized storage service' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.prevent_client_b2_file_mutation() from public, anon, authenticated, service_role;
drop trigger if exists submission_files_guard_client_b2_mutation on public.submission_files;
drop trigger if exists submission_files_guard_client_b2_delete on public.submission_files;
create trigger submission_files_guard_client_b2_mutation
  before update of owner_id, submission_id, storage_path, storage_provider, storage_etag, sha256, byte_size, content_type
  on public.submission_files
  for each row execute function public.prevent_client_b2_file_mutation();
create trigger submission_files_guard_client_b2_delete
  before delete on public.submission_files
  for each row execute function public.prevent_client_b2_file_mutation();

-- Reserve quota and session metadata atomically, serializing reservations per
-- submission so concurrent requests cannot exceed the server-configured total.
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
  _expires_at timestamptz
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_total bigint;
  submission_status text;
  disclosure_at timestamptz;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted upload service required' using errcode = '42501';
  end if;
  if _expected_size < 1 or _expected_size > _max_file_bytes or _max_submission_bytes < _expected_size then
    raise exception 'Upload size exceeds the configured limit' using errcode = '22023';
  end if;
  if pg_catalog.ceil(_expected_size::numeric / _part_size::numeric) > 10000 then
    raise exception 'The selected part size would exceed the B2 multipart limit' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(_submission_id::text, 0));
  select ps.status, ps.unscanned_upload_confirmed_at
    into submission_status, disclosure_at
    from public.product_submissions ps
    where ps.id = _submission_id and ps.owner_id = _owner_id
    for update;
  if not found or submission_status not in ('draft', 'uploading', 'rejected') or disclosure_at is null then
    raise exception 'This publisher submission cannot accept a B2 upload' using errcode = '42501';
  end if;

  select
    coalesce((select pg_catalog.sum(sf.byte_size) from public.submission_files sf where sf.submission_id = _submission_id), 0)
    + coalesce((select pg_catalog.sum(s.expected_size) from public.b2_upload_sessions s
      where s.submission_id = _submission_id and s.expires_at > now()
        and (s.completed_at is null or not exists (
          select 1 from public.submission_files sf
          where sf.submission_id = s.submission_id and sf.storage_provider = 'b2' and sf.storage_path = s.object_key
        ))), 0)
    into current_total;
  if current_total + _expected_size > _max_submission_bytes then
    raise exception 'The submission exceeds its configured combined upload limit' using errcode = '22023';
  end if;

  insert into public.b2_upload_sessions(
    id, submission_id, owner_id, object_key, upload_id, original_filename,
    expected_size, part_size, last_modified_ms, expires_at
  ) values (
    _id, _submission_id, _owner_id, _object_key, _upload_id, _original_filename,
    _expected_size, _part_size, _last_modified_ms, _expires_at
  );
  return _id;
end;
$$;

revoke all on function public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz) to service_role;

-- Extend the existing automatic publisher check for the B2 storage provider.
-- Supabase-hosted legacy files still require the verified SHA-256 and old path;
-- B2 files require a verified owner-scoped key, object size, magic signature,
-- canonical content type and stable B2 ETag before this RPC is called.
create or replace function public.publish_unscanned_submission(
  _submission_id uuid,
  _banner_path text default null,
  _icon_path text default null,
  _screenshot_paths text[] default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  submission public.product_submissions%rowtype;
  product_id uuid;
  candidate_slug text;
  expected_screenshots integer;
  submission_prefix text;
  b2_prefix text;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted publishing service required' using errcode = '42501';
  end if;
  select * into submission from public.product_submissions where id = _submission_id for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if submission.status <> 'pending_review' then raise exception 'Submission is not ready to publish'; end if;
  if not submission.rights_confirmed or submission.unscanned_upload_confirmed_at is null then
    raise exception 'Distribution rights and unscanned-file disclosure are required';
  end if;
  if submission.pricing_status = 'paid' and (
    submission.external_checkout_url is null
    or submission.external_checkout_url !~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$'
  ) then raise exception 'Paid products require a valid external Gumroad checkout page'; end if;

  submission_prefix := submission.owner_id::text || '/' || _submission_id::text || '/';
  b2_prefix := 'publishers/' || submission.owner_id::text || '/' || _submission_id::text || '/';
  if not exists (
    select 1 from public.submission_files sf
    where sf.submission_id = _submission_id and sf.file_kind = 'distribution'
  ) then raise exception 'At least one distribution file is required'; end if;
  if exists (
    select 1 from public.submission_files sf
    where sf.submission_id = _submission_id and (
      sf.owner_id <> submission.owner_id
      or (sf.storage_provider = 'supabase' and pg_catalog.left(sf.storage_path, pg_catalog.length(submission_prefix)) <> submission_prefix)
      or (sf.storage_provider = 'b2' and (sf.file_kind <> 'distribution'
        or pg_catalog.left(sf.storage_path, pg_catalog.length(b2_prefix)) <> b2_prefix
        or sf.sha256 is not null or sf.storage_etag is null))
      or (sf.storage_provider = 'supabase' and (sf.sha256 !~ '^[0-9a-f]{64}$' or sf.byte_size > 52428800))
      or sf.byte_size < 1 or sf.byte_size > 5497558138880
      or not ((sf.malware_scan_status = 'not_configured' and sf.safety_status = 'unverified')
        or (sf.malware_scan_status = 'clean' and sf.safety_status = 'scanned'))
    )
  ) then raise exception 'Every file must pass server-side ownership, format, size, integrity and metadata validation'; end if;

  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'banner') is distinct from (_banner_path is not null) then
    raise exception 'Validated banner artwork must be promoted before publication';
  end if;
  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'icon') is distinct from (_icon_path is not null) then
    raise exception 'Validated product icon must be promoted before publication';
  end if;
  select count(*)::integer into expected_screenshots from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'screenshot';
  if expected_screenshots <> coalesce(pg_catalog.cardinality(_screenshot_paths), 0) or expected_screenshots > 8 then
    raise exception 'All validated screenshots must be promoted before publication';
  end if;
  if _banner_path is not null and _banner_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then raise exception 'The public banner path is invalid'; end if;
  if _icon_path is not null and _icon_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then raise exception 'The public icon path is invalid'; end if;
  if exists (
    select 1 from pg_catalog.unnest(coalesce(_screenshot_paths, '{}'::text[])) as p(path)
    where p.path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$')
  ) then raise exception 'A public screenshot path is invalid'; end if;

  candidate_slug := pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(submission.product_name), '[^a-z0-9]+', '-', 'g'), '-');
  if candidate_slug = '' then candidate_slug := 'product'; end if;
  candidate_slug := candidate_slug || '-' || pg_catalog.right(pg_catalog.replace(_submission_id::text, '-', ''), 8);
  insert into public.products(
    submission_id, owner_id, slug, name, developer, category, type, genres,
    operating_systems, license, license_type, official_website, short_description,
    description, version, banner_path, icon_path, screenshot_paths, pricing_status,
    price_amount_minor, pricing_currency, external_checkout_url
  ) values (
    _submission_id, submission.owner_id, candidate_slug, submission.product_name,
    submission.publisher_name, submission.category, submission.product_type,
    case when submission.product_type = 'game' then array[submission.category] else '{}'::text[] end,
    submission.operating_systems, submission.license, submission.license_type,
    submission.official_website, submission.short_description, submission.description,
    submission.version, _banner_path, _icon_path, coalesce(_screenshot_paths, '{}'::text[]),
    submission.pricing_status, submission.price_amount_minor, submission.pricing_currency,
    submission.external_checkout_url
  ) returning id into product_id;
  update public.product_submissions set status = 'approved', reviewed_by = null, reviewed_at = now(), rejection_reason = null where id = _submission_id;
  insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason, details)
    values (_submission_id, product_id, null, 'auto_published',
      'Server-side file format, signature, size, integrity and product metadata checks passed. Softish did not scan files for malware.',
      jsonb_build_object('provider', 'server_validation', 'malware_scanned', false));
  return product_id;
end;
$$;

revoke all on function public.publish_unscanned_submission(uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.publish_unscanned_submission(uuid, text, text, text[]) to service_role;
