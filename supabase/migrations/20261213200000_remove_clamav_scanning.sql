-- Disable Softish malware scanning without deleting historical scan data.
-- New uploads remain private and explicitly unverified; publication requires
-- server-side format, signature, size, hash, ownership, and metadata checks.

alter table public.product_submissions
  add column if not exists unscanned_upload_confirmed_at timestamptz;

drop trigger if exists product_submissions_guard_scan_consent on public.product_submissions;
drop trigger if exists product_submissions_require_clean_scan on public.product_submissions;
drop trigger if exists submission_files_guard_scan_insert on public.submission_files;
drop trigger if exists submission_files_guard_scan_update on public.submission_files;

drop function if exists public.guard_private_scan_consent();
drop function if exists public.require_clean_scan_before_approval();
drop function if exists public.guard_submission_file_scan_results();
drop function if exists public.claim_submission_file_scan(uuid);
drop function if exists public.auto_reject_scanned_submission(uuid, uuid, boolean);
drop function if exists public.auto_approve_scanned_submission(uuid, text, text, text[]);

create or replace function public.guard_unscanned_upload_confirmation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.unscanned_upload_confirmed_at is distinct from old.unscanned_upload_confirmed_at
     and current_user <> 'service_role' then
    raise exception 'The unscanned-file disclosure can only be recorded by the trusted submission service'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_unscanned_upload_confirmation() from public, anon, authenticated, service_role;
drop trigger if exists product_submissions_guard_unscanned_upload_confirmation on public.product_submissions;
create trigger product_submissions_guard_unscanned_upload_confirmation
  before update of unscanned_upload_confirmed_at on public.product_submissions
  for each row execute function public.guard_unscanned_upload_confirmation();

create or replace function public.guard_submission_file_backend_writes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'service_role' then
    raise exception 'Only the trusted submission service can register or update uploaded files'
      using errcode = '42501';
  end if;
  if tg_op = 'INSERT' and (
    new.malware_scan_status <> 'not_configured' or new.safety_status <> 'unverified'
  ) then
    raise exception 'New submissions are recorded as unscanned and unverified';
  end if;
  if tg_op = 'UPDATE' and (
    new.malware_scan_status is distinct from old.malware_scan_status or
    new.safety_status is distinct from old.safety_status or
    new.scan_engine_count is distinct from old.scan_engine_count or
    new.scan_detected_count is distinct from old.scan_detected_count or
    new.scan_engine_version is distinct from old.scan_engine_version or
    new.scan_started_at is distinct from old.scan_started_at or
    new.scan_completed_at is distinct from old.scan_completed_at
  ) then
    raise exception 'Softish malware scanning is disabled; historical scan fields cannot be changed'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_submission_file_backend_writes() from public, anon, authenticated, service_role;
drop trigger if exists submission_files_guard_backend_insert on public.submission_files;
drop trigger if exists submission_files_guard_backend_scan_fields on public.submission_files;
create trigger submission_files_guard_backend_insert
  before insert on public.submission_files
  for each row execute function public.guard_submission_file_backend_writes();
create trigger submission_files_guard_backend_scan_fields
  before update of malware_scan_status, safety_status, scan_engine_count, scan_detected_count,
    scan_engine_version, scan_started_at, scan_completed_at on public.submission_files
  for each row execute function public.guard_submission_file_backend_writes();

alter table public.moderation_logs drop constraint if exists moderation_logs_action_check;
alter table public.moderation_logs add constraint moderation_logs_action_check
  check (action in ('under_review', 'approved', 'rejected', 'suspended', 'removed', 'auto_approved', 'auto_rejected', 'auto_published'));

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
begin
  if current_user <> 'service_role' then
    raise exception 'Trusted publishing service required' using errcode = '42501';
  end if;

  select * into submission
    from public.product_submissions
    where id = _submission_id
    for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if submission.status <> 'pending_review' then raise exception 'Submission is not ready to publish'; end if;
  if not submission.rights_confirmed or submission.unscanned_upload_confirmed_at is null then
    raise exception 'Distribution rights and unscanned-file disclosure are required';
  end if;
  if submission.pricing_status = 'paid' and (
    submission.external_checkout_url is null
    or submission.external_checkout_url !~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$'
  ) then
    raise exception 'Paid products require a valid external Gumroad checkout page';
  end if;

  submission_prefix := submission.owner_id::text || '/' || _submission_id::text || '/';
  if not exists (
    select 1 from public.submission_files sf
    where sf.submission_id = _submission_id and sf.file_kind = 'distribution'
  ) then raise exception 'At least one distribution file is required'; end if;
  if exists (
    select 1 from public.submission_files sf
    where sf.submission_id = _submission_id
      and (sf.owner_id <> submission.owner_id
        or pg_catalog.left(sf.storage_path, pg_catalog.length(submission_prefix)) <> submission_prefix
        or sf.sha256 !~ '^[0-9a-f]{64}$'
        or sf.byte_size < 1 or sf.byte_size > 52428800
        or not ((sf.malware_scan_status = 'not_configured' and sf.safety_status = 'unverified')
          or (sf.malware_scan_status = 'clean' and sf.safety_status = 'scanned')))
  ) then raise exception 'Every file must pass server-side ownership, format, size, hash and metadata validation'; end if;

  if exists (
    select 1 from public.submission_files sf
    where sf.submission_id = _submission_id and sf.file_kind = 'banner'
  ) is distinct from (_banner_path is not null) then
    raise exception 'Validated banner artwork must be promoted before publication';
  end if;
  if exists (
    select 1 from public.submission_files sf
    where sf.submission_id = _submission_id and sf.file_kind = 'icon'
  ) is distinct from (_icon_path is not null) then
    raise exception 'Validated product icon must be promoted before publication';
  end if;
  select count(*)::integer into expected_screenshots
    from public.submission_files sf
    where sf.submission_id = _submission_id and sf.file_kind = 'screenshot';
  if expected_screenshots <> coalesce(pg_catalog.cardinality(_screenshot_paths), 0) or expected_screenshots > 8 then
    raise exception 'All validated screenshots must be promoted before publication';
  end if;
  if _banner_path is not null and _banner_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then
    raise exception 'The public banner path is invalid';
  end if;
  if _icon_path is not null and _icon_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then
    raise exception 'The public icon path is invalid';
  end if;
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

  update public.product_submissions
    set status = 'approved', reviewed_by = null, reviewed_at = now(), rejection_reason = null
    where id = _submission_id;
  insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason, details)
    values (
      _submission_id, product_id, null, 'auto_published',
      'Server-side file format, signature, size, hash and product metadata checks passed. Softish did not scan files for malware.',
      jsonb_build_object('provider', 'server_validation', 'malware_scanned', false)
    );
  return product_id;
end;
$$;

revoke all on function public.publish_unscanned_submission(uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.publish_unscanned_submission(uuid, text, text, text[]) to service_role;
