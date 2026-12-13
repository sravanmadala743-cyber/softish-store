-- External seller checkout only. Gumroad receives and fulfills each sale.
-- Softish does not create payment orders or entitlements for this checkout path.

alter table public.product_submissions
  add column if not exists external_checkout_url text;

alter table public.products
  add column if not exists external_checkout_url text;

alter table public.product_submissions
  drop constraint if exists product_submissions_external_checkout_check,
  drop constraint if exists product_submissions_pricing_amount_check,
  add constraint product_submissions_pricing_amount_check
    check (
      (pricing_status = 'paid' and (price_amount_minor is null or price_amount_minor between 100 and 100000000))
      or (pricing_status <> 'paid' and price_amount_minor is null)
    ),
  add constraint product_submissions_external_checkout_check
    check (
      (pricing_status = 'paid'
        and external_checkout_url is not null
        and external_checkout_url ~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$')
      or (pricing_status <> 'paid' and external_checkout_url is null)
    );

alter table public.products
  drop constraint if exists products_external_checkout_check,
  drop constraint if exists products_pricing_amount_check,
  add constraint products_pricing_amount_check
    check (
      (pricing_status = 'paid' and (price_amount_minor is null or price_amount_minor between 100 and 100000000))
      or (pricing_status <> 'paid' and price_amount_minor is null)
    ),
  add constraint products_external_checkout_check
    check (
      (pricing_status = 'paid'
        and external_checkout_url is not null
        and external_checkout_url ~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$')
      or (pricing_status <> 'paid' and external_checkout_url is null)
    );

grant update (pricing_status, price_amount_minor, pricing_currency, external_checkout_url)
  on public.product_submissions to authenticated;

create or replace function public.reject_unavailable_paid_product()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.pricing_status = 'paid' and (
    new.external_checkout_url is null
    or new.external_checkout_url !~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$'
  ) then
    raise exception 'Paid listings require a valid publisher-owned Gumroad product page'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists products_require_authorized_paid_checkout on public.products;
create trigger products_require_authorized_paid_checkout
  before insert or update of pricing_status, external_checkout_url on public.products
  for each row execute function public.reject_unavailable_paid_product();

revoke all on function public.reject_unavailable_paid_product() from public, anon, authenticated;

create or replace function public.auto_approve_scanned_submission(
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
begin
  if auth.role() is distinct from 'service_role' then raise exception 'Trusted publishing service required' using errcode = '42501'; end if;
  select * into submission from public.product_submissions where id = _submission_id for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;
  if submission.status <> 'pending_review' then raise exception 'Submission is not waiting for automated checks'; end if;
  if not submission.rights_confirmed or submission.private_scan_consent_at is null then raise exception 'Distribution and private-scan declarations are required'; end if;
  if submission.pricing_status = 'paid' and (
    submission.external_checkout_url is null
    or submission.external_checkout_url !~* '^https://([a-z0-9-]+\.)?gumroad\.com/l/[a-z0-9_-]+/?$'
  ) then raise exception 'Paid products require a valid external Gumroad checkout page'; end if;
  if not exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'distribution') then
    raise exception 'At least one distribution file is required';
  end if;
  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id
    and (sf.malware_scan_status <> 'clean' or sf.safety_status <> 'scanned' or sf.scan_engine_count is distinct from 1
      or nullif(trim(sf.scan_engine_version), '') is null or sf.scan_detected_count is distinct from 0
      or sf.scan_started_at is null or sf.scan_completed_at is null)) then raise exception 'Every file must pass private malware scanning'; end if;
  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'banner') is distinct from (_banner_path is not null) then raise exception 'Validated banner artwork must be promoted before approval'; end if;
  if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'icon') is distinct from (_icon_path is not null) then raise exception 'Validated product icon must be promoted before approval'; end if;
  select count(*)::integer into expected_screenshots from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'screenshot';
  if expected_screenshots <> coalesce(pg_catalog.cardinality(_screenshot_paths), 0) or expected_screenshots > 8 then raise exception 'All validated screenshots must be promoted before approval'; end if;
  if _banner_path is not null and _banner_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then raise exception 'The public banner path is invalid'; end if;
  if _icon_path is not null and _icon_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$') then raise exception 'The public icon path is invalid'; end if;
  if exists (select 1 from pg_catalog.unnest(coalesce(_screenshot_paths, '{}'::text[])) as path(value)
    where path.value !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}[.](png|jpg|jpeg|webp)$')) then raise exception 'A public screenshot path is invalid'; end if;

  candidate_slug := trim(both '-' from regexp_replace(lower(submission.product_name), '[^a-z0-9]+', '-', 'g'));
  if candidate_slug = '' then candidate_slug := 'product'; end if;
  candidate_slug := candidate_slug || '-' || right(replace(_submission_id::text, '-', ''), 8);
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
    values (_submission_id, product_id, null, 'auto_approved', 'ClamAV scan completed with no detections.', jsonb_build_object('provider', 'clamav'));
  return product_id;
end;
$$;
revoke all on function public.auto_approve_scanned_submission(uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.auto_approve_scanned_submission(uuid, text, text, text[]) to service_role;
