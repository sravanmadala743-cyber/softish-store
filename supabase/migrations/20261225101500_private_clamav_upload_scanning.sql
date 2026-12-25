-- Re-enable private ClamAV screening for new publisher distribution files.
-- Historical products and old storage objects are left intact; a clean verdict
-- is a risk reduction, not a promise that software is harmless.

alter table public.submission_files
  add column if not exists scan_sha256 text,
  add column if not exists scan_request_id uuid;

alter table public.submission_files
  drop constraint if exists submission_files_scan_sha256_check,
  add constraint submission_files_scan_sha256_check
    check (scan_sha256 is null or scan_sha256 ~ '^[0-9a-f]{64}$');

drop trigger if exists product_submissions_guard_unscanned_upload_confirmation on public.product_submissions;
drop function if exists public.guard_unscanned_upload_confirmation();

create or replace function public.guard_private_scan_consent()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.private_scan_consent_at is distinct from old.private_scan_consent_at
     and auth.role() is distinct from 'service_role' then
    raise exception 'Private scan consent can only be recorded by the trusted submission service'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_private_scan_consent() from public, anon, authenticated, service_role;
drop trigger if exists product_submissions_guard_scan_consent on public.product_submissions;
create trigger product_submissions_guard_scan_consent
  before update of private_scan_consent_at on public.product_submissions
  for each row execute function public.guard_private_scan_consent();

drop trigger if exists submission_files_guard_backend_insert on public.submission_files;
drop trigger if exists submission_files_guard_backend_scan_fields on public.submission_files;
drop function if exists public.guard_submission_file_backend_writes();

create or replace function public.guard_submission_file_scan_results()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only the trusted upload and scan services can register files or write scan results'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.file_kind in ('distribution', 'patch') and (new.malware_scan_status <> 'pending' or new.safety_status <> 'quarantined') then
      raise exception 'New distribution files must enter quarantine pending a scan';
    end if;
    if new.file_kind not in ('distribution', 'patch') and (new.malware_scan_status <> 'not_configured' or new.safety_status <> 'unverified') then
      raise exception 'Artwork files must pass their separate image validation';
    end if;
  end if;

  if new.malware_scan_status = 'pending' and (
    new.safety_status <> 'quarantined' or new.scan_completed_at is not null or
    new.scan_engine_version is not null or new.scan_engine_count is not null or
    new.scan_detected_count is not null or new.scan_sha256 is not null
    or (new.scan_started_at is null and new.scan_request_id is not null)
    or (new.scan_started_at is not null and new.scan_request_id is null)
  ) then
    raise exception 'Pending distribution files must remain quarantined and contain no final verdict';
  end if;
  if new.malware_scan_status = 'clean' and (
    new.file_kind not in ('distribution', 'patch') or new.scan_started_at is null or new.scan_completed_at is null or
    nullif(trim(new.scan_engine_version), '') is null or new.scan_engine_count is distinct from 1 or
    new.scan_detected_count is distinct from 0 or new.scan_sha256 is null or new.scan_sha256 !~ '^[0-9a-f]{64}$' or new.safety_status <> 'scanned'
  ) then
    raise exception 'A clean distribution verdict requires a complete ClamAV result';
  end if;
  if new.malware_scan_status = 'infected' and (
    new.file_kind not in ('distribution', 'patch') or new.scan_started_at is null or new.scan_completed_at is null or
    nullif(trim(new.scan_engine_version), '') is null or new.scan_engine_count is distinct from 1 or
    new.scan_detected_count is null or new.scan_detected_count < 1 or
    new.scan_sha256 is null or new.scan_sha256 !~ '^[0-9a-f]{64}$' or new.safety_status <> 'rejected'
  ) then
    raise exception 'A threat verdict must remain rejected and quarantined';
  end if;
  if new.malware_scan_status = 'error' and (
    new.file_kind not in ('distribution', 'patch') or new.scan_started_at is null or new.scan_completed_at is null or
    new.safety_status <> 'quarantined'
  ) then
    raise exception 'An incomplete scan must remain quarantined';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_submission_file_scan_results() from public, anon, authenticated, service_role;
drop trigger if exists submission_files_guard_scan_insert on public.submission_files;
drop trigger if exists submission_files_guard_scan_update on public.submission_files;
create trigger submission_files_guard_scan_insert
  before insert on public.submission_files
  for each row execute function public.guard_submission_file_scan_results();
create trigger submission_files_guard_scan_update
  before update on public.submission_files
  for each row execute function public.guard_submission_file_scan_results();

create index if not exists submission_files_pending_scan_idx
  on public.submission_files (created_at)
  where file_kind = 'distribution' and malware_scan_status = 'pending';

create index if not exists submission_files_pending_private_scan_idx
  on public.submission_files (created_at)
  where file_kind in ('distribution', 'patch') and malware_scan_status = 'pending';

drop function if exists public.claim_submission_file_scan(uuid, uuid);
create or replace function public.claim_submission_file_scan(_file_id uuid, _scan_request_id uuid, _force_retry boolean default false)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Only the trusted scanning service can claim a file scan' using errcode = '42501';
  end if;
  update public.submission_files
    set malware_scan_status = 'pending', safety_status = 'quarantined',
      scan_started_at = now(), scan_completed_at = null,
      scan_engine_count = null, scan_detected_count = null, scan_engine_version = null,
      scan_sha256 = null, scan_request_id = _scan_request_id
    where id = _file_id and file_kind in ('distribution', 'patch')
      and malware_scan_status in ('pending', 'not_configured', 'error')
      and (_force_retry or scan_started_at is null or scan_started_at < now() - interval '2 hours');
  return found;
end;
$$;
revoke all on function public.claim_submission_file_scan(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_submission_file_scan(uuid, uuid, boolean) to service_role;

create or replace function public.require_clean_distribution_before_approval()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    if not new.rights_confirmed or new.private_scan_consent_at is null then
      raise exception 'Distribution rights and private scan consent are required';
    end if;
    if not exists (
      select 1 from public.submission_files sf
      where sf.submission_id = new.id and sf.file_kind = 'distribution'
    ) then
      raise exception 'At least one distribution file is required';
    end if;
    if exists (
      select 1 from public.submission_files sf
      where sf.submission_id = new.id and sf.file_kind = 'distribution'
        and (sf.malware_scan_status <> 'clean' or sf.safety_status <> 'scanned'
          or sf.scan_engine_count is distinct from 1 or nullif(trim(sf.scan_engine_version), '') is null
          or sf.scan_detected_count is distinct from 0 or sf.scan_sha256 is null or sf.scan_sha256 !~ '^[0-9a-f]{64}$'
          or sf.scan_started_at is null or sf.scan_completed_at is null)
    ) then
      raise exception 'Every distribution file must pass private malware screening before publication';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.require_clean_distribution_before_approval() from public, anon, authenticated, service_role;
drop trigger if exists product_submissions_require_clean_distribution on public.product_submissions;
create trigger product_submissions_require_clean_distribution
  before update of status on public.product_submissions
  for each row execute function public.require_clean_distribution_before_approval();

create or replace function public.publish_verified_submission(
  _submission_id uuid,
  _banner_path text default null,
  _icon_path text default null,
  _screenshot_paths text[] default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  submission public.product_submissions%rowtype;
  product_id uuid;
  candidate_slug text;
  expected_screenshots integer;
  submission_prefix text;
  b2_prefix text;
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted publishing service required' using errcode = '42501'; end if;
  select * into submission from public.product_submissions where id = _submission_id for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if submission.status <> 'pending_review' then raise exception 'Submission is not ready to publish'; end if;
  if not submission.rights_confirmed or submission.private_scan_consent_at is null then
    raise exception 'Distribution rights and private scan consent are required';
  end if;
  if submission.pricing_status = 'paid' and (
    submission.external_checkout_url is null
    or submission.external_checkout_url !~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$'
  ) then raise exception 'Paid products require a valid external Gumroad checkout page'; end if;

  submission_prefix := submission.owner_id::text || '/' || _submission_id::text || '/';
  b2_prefix := 'publishers/' || submission.owner_id::text || '/' || _submission_id::text || '/';
  if not exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'distribution') then
    raise exception 'At least one distribution file is required';
  end if;
  if exists (
    select 1 from public.submission_files sf where sf.submission_id = _submission_id and (
      sf.owner_id <> submission.owner_id
      or (sf.storage_provider = 'supabase' and pg_catalog.left(sf.storage_path, pg_catalog.length(submission_prefix)) <> submission_prefix)
      or (sf.storage_provider = 'b2' and (sf.file_kind <> 'distribution'
        or pg_catalog.left(sf.storage_path, pg_catalog.length(b2_prefix)) <> b2_prefix
        or sf.sha256 is not null or sf.storage_etag is null))
      or (sf.storage_provider = 'supabase' and (sf.sha256 !~ '^[0-9a-f]{64}$' or sf.byte_size > 52428800))
      or sf.byte_size < 1 or sf.byte_size > 5497558138880
      or (sf.file_kind = 'distribution' and (sf.malware_scan_status <> 'clean' or sf.safety_status <> 'scanned'
        or sf.scan_engine_count is distinct from 1 or sf.scan_detected_count is distinct from 0
        or nullif(trim(sf.scan_engine_version), '') is null or sf.scan_sha256 is null or sf.scan_sha256 !~ '^[0-9a-f]{64}$'
        or sf.scan_started_at is null or sf.scan_completed_at is null))
      or (sf.file_kind <> 'distribution' and not (
        (sf.malware_scan_status = 'not_configured' and sf.safety_status = 'unverified')
        or (sf.malware_scan_status = 'clean' and sf.safety_status = 'scanned')))
    )
  ) then raise exception 'Every file must pass ownership, format, size, integrity and private malware-screening checks'; end if;

  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'banner') is distinct from (_banner_path is not null) then
    raise exception 'Validated banner artwork must be promoted before publication';
  end if;
  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'icon') is distinct from (_icon_path is not null) then
    raise exception 'Validated product icon must be promoted before publication';
  end if;
  select count(*)::integer into expected_screenshots from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'screenshot';
  if expected_screenshots <> coalesce(pg_catalog.cardinality(_screenshot_paths), 0) or expected_screenshots > 8 then raise exception 'All validated screenshots must be promoted before publication'; end if;
  if _banner_path is not null and _banner_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then raise exception 'The public banner path is invalid'; end if;
  if _icon_path is not null and _icon_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then raise exception 'The public icon path is invalid'; end if;
  if exists (select 1 from pg_catalog.unnest(coalesce(_screenshot_paths, '{}'::text[])) as p(path)
      where p.path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$')) then
    raise exception 'A public screenshot path is invalid';
  end if;

  candidate_slug := pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(submission.product_name), '[^a-z0-9]+', '-', 'g'), '-');
  if candidate_slug = '' then candidate_slug := 'product'; end if;
  candidate_slug := candidate_slug || '-' || pg_catalog.right(pg_catalog.replace(_submission_id::text, '-', ''), 8);
  insert into public.products(submission_id, owner_id, slug, name, developer, category, type, genres,
    operating_systems, license, license_type, official_website, short_description, description, version,
    banner_path, icon_path, screenshot_paths, pricing_status, price_amount_minor, pricing_currency, external_checkout_url)
  values (_submission_id, submission.owner_id, candidate_slug, submission.product_name, submission.publisher_name,
    submission.category, submission.product_type, case when submission.product_type = 'game' then array[submission.category] else '{}'::text[] end,
    submission.operating_systems, submission.license, submission.license_type, submission.official_website,
    submission.short_description, submission.description, submission.version, _banner_path, _icon_path,
    coalesce(_screenshot_paths, '{}'::text[]), submission.pricing_status, submission.price_amount_minor,
    submission.pricing_currency, submission.external_checkout_url)
  returning id into product_id;
  update public.product_submissions set status = 'approved', reviewed_by = null, reviewed_at = now(), rejection_reason = null where id = _submission_id;
  insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason, details)
    values (_submission_id, product_id, null, 'auto_published',
      'ClamAV completed the required private scan with no detections. A clean result is not a safety guarantee.',
      jsonb_build_object('provider', 'clamav', 'malware_scanned', true, 'scan_engine_count', 1));
  return product_id;
end;
$$;
revoke all on function public.publish_verified_submission(uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.publish_verified_submission(uuid, text, text, text[]) to service_role;
drop function if exists public.publish_unscanned_submission(uuid, text, text, text[]);

create or replace function public.reject_unsafe_release_file()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.submission_files sf where sf.id = new.file_id
      and sf.file_kind = 'distribution' and sf.malware_scan_status = 'clean'
      and sf.safety_status = 'scanned' and sf.scan_engine_count = 1
      and sf.scan_detected_count = 0 and sf.scan_sha256 is not null and sf.scan_sha256 ~ '^[0-9a-f]{64}$'
      and sf.scan_completed_at is not null
  ) then
    raise exception 'Every release package must pass private malware screening first';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_unsafe_release_file() from public, anon, authenticated, service_role;
drop trigger if exists product_release_files_require_clean_scan on public.product_release_files;
create trigger product_release_files_require_clean_scan
  before insert or update on public.product_release_files
  for each row execute function public.reject_unsafe_release_file();

create or replace function public.reject_unsafe_release_patch()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.submission_files sf
      where sf.id in (new.patch_file_id, new.signature_file_id)
        and sf.file_kind = 'patch' and sf.malware_scan_status = 'clean'
        and sf.safety_status = 'scanned' and sf.scan_engine_count = 1
        and sf.scan_detected_count = 0 and sf.scan_sha256 is not null and sf.scan_sha256 ~ '^[0-9a-f]{64}$'
        and sf.scan_completed_at is not null) <> 2 then
    raise exception 'The Butler patch and signature must pass private malware screening first';
  end if;
  return new;
end;
$$;
revoke all on function public.reject_unsafe_release_patch() from public, anon, authenticated, service_role;
drop trigger if exists product_release_patches_require_clean_scan on public.product_release_patches;
create trigger product_release_patches_require_clean_scan
  before insert or update on public.product_release_patches
  for each row execute function public.reject_unsafe_release_patch();

-- Release metadata must survive the asynchronous GitHub Actions scan queue.
-- It stays owner-only until every package and optional Butler pair is clean.
create table if not exists public.product_release_scan_jobs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  submission_id uuid not null references public.product_submissions(id) on delete restrict,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  channel text not null check (channel ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(channel) <= 32),
  version text not null check (length(trim(version)) between 1 and 80),
  release_notes text not null default '' check (length(release_notes) <= 12000),
  file_ids uuid[] not null check (cardinality(file_ids) between 1 and 64),
  from_release_id uuid references public.product_releases(id) on delete restrict,
  patch_file_id uuid references public.submission_files(id) on delete restrict,
  signature_file_id uuid references public.submission_files(id) on delete restrict,
  status text not null default 'pending_scan' check (status in ('pending_scan','published','rejected','error')),
  release_id uuid references public.product_releases(id) on delete restrict,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((patch_file_id is null and signature_file_id is null and from_release_id is null)
    or (patch_file_id is not null and signature_file_id is not null and from_release_id is not null))
);

create unique index if not exists product_release_scan_jobs_pending_version_idx
  on public.product_release_scan_jobs(product_id, channel, version)
  where status = 'pending_scan';
create index if not exists product_release_scan_jobs_owner_created_idx
  on public.product_release_scan_jobs(owner_id, created_at desc);

alter table public.product_release_scan_jobs enable row level security;
revoke all on public.product_release_scan_jobs from public, anon, authenticated;
grant select on public.product_release_scan_jobs to authenticated;
grant all on public.product_release_scan_jobs to service_role;
create policy "publishers read their queued releases" on public.product_release_scan_jobs
  for select to authenticated using (owner_id = (select auth.uid()) or (select private.is_softish_admin()));

create or replace function public.finalize_product_release_scan_job(_job_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  job public.product_release_scan_jobs%rowtype;
  published_release_id uuid;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted release scanner required' using errcode = '42501';
  end if;
  select * into job from public.product_release_scan_jobs where id = _job_id for update;
  if not found then raise exception 'Release scan job not found' using errcode = 'P0002'; end if;
  if job.status = 'published' then return job.release_id; end if;
  if job.status <> 'pending_scan' then return null; end if;
  if exists (
    select 1 from unnest(job.file_ids) as selected(file_id)
    where not exists (
      select 1 from public.submission_files sf where sf.id = selected.file_id
        and sf.submission_id = job.submission_id and sf.owner_id = job.owner_id
        and sf.file_kind = 'distribution' and sf.malware_scan_status = 'clean'
        and sf.safety_status = 'scanned' and sf.scan_engine_count = 1 and sf.scan_detected_count = 0
        and sf.scan_sha256 ~ '^[0-9a-f]{64}$' and sf.scan_completed_at is not null
    )
  ) then return null; end if;
  if job.patch_file_id is not null and (
    select count(*) from public.submission_files sf where sf.id in (job.patch_file_id, job.signature_file_id)
      and sf.submission_id = job.submission_id and sf.owner_id = job.owner_id and sf.file_kind = 'patch'
      and sf.malware_scan_status = 'clean' and sf.safety_status = 'scanned'
      and sf.scan_engine_count = 1 and sf.scan_detected_count = 0
      and sf.scan_sha256 ~ '^[0-9a-f]{64}$' and sf.scan_completed_at is not null
  ) <> 2 then return null; end if;

  begin
    published_release_id := public.publish_product_release(
      job.owner_id, job.product_id, job.channel, job.version, job.release_notes,
      job.file_ids, job.from_release_id, job.patch_file_id, job.signature_file_id
    );
    update public.product_release_scan_jobs set status = 'published', release_id = published_release_id,
      updated_at = now(), rejection_reason = null where id = job.id;
    return published_release_id;
  exception when others then
    update public.product_release_scan_jobs set status = 'error',
      rejection_reason = 'Screening passed, but the release could not be published. Review the release details and contact support if this continues.',
      updated_at = now() where id = job.id;
    return null;
  end;
end;
$$;
revoke all on function public.finalize_product_release_scan_job(uuid) from public, anon, authenticated;
grant execute on function public.finalize_product_release_scan_job(uuid) to service_role;

