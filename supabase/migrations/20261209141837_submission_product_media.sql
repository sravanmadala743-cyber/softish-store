-- Publishers may attach an icon and a small gallery to a listing. All source files remain
-- in private quarantine until the existing admin approval path validates and promotes them.
alter table public.submission_files
  drop constraint submission_files_file_kind_check,
  drop constraint submission_files_kind_size_check,
  add constraint submission_files_file_kind_check
    check (file_kind in ('distribution', 'banner', 'icon', 'screenshot')),
  add constraint submission_files_kind_size_check
    check (
      (file_kind = 'distribution' and byte_size <= 52428800)
      or (file_kind = 'banner' and byte_size <= 8388608)
      or (file_kind = 'icon' and byte_size <= 2097152)
      or (file_kind = 'screenshot' and byte_size <= 8388608)
    );

create unique index submission_files_one_icon_per_submission_idx
  on public.submission_files(submission_id)
  where file_kind = 'icon';

alter table public.products
  add column icon_path text,
  add column screenshot_paths text[] not null default '{}'::text[];

create or replace function public.enforce_submission_screenshot_limit()
returns trigger language plpgsql set search_path = '' as $$
declare
  current_screenshots integer;
begin
  if new.file_kind <> 'screenshot' then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.submission_id::text, 0));
  select count(*)::integer into current_screenshots
  from public.submission_files sf
  where sf.submission_id = new.submission_id and sf.file_kind = 'screenshot' and sf.id is distinct from new.id;
  if current_screenshots >= 8 then raise exception 'A listing can include up to eight screenshots'; end if;
  return new;
end;
$$;

revoke all on function public.enforce_submission_screenshot_limit() from public, anon, authenticated, service_role;
create trigger submission_files_limit_screenshots
  before insert on public.submission_files
  for each row execute function public.enforce_submission_screenshot_limit();

drop function public.moderate_submission(uuid, uuid, text, text, text);

create function public.moderate_submission(
  _submission_id uuid,
  _admin_id uuid,
  _action text,
  _reason text default null,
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
  if not exists (select 1 from public.admin_roles ar where ar.user_id = _admin_id and ar.role = 'admin') then
    raise exception 'Administrator role required' using errcode = '42501';
  end if;
  select * into submission from public.product_submissions where id = _submission_id for update;
  if not found then raise exception 'Submission not found' using errcode = 'P0002'; end if;

  if _action = 'under_review' then
    if submission.status <> 'pending_review' then raise exception 'Only pending submissions can enter review'; end if;
    update public.product_submissions set status = 'under_review', reviewed_by = _admin_id, reviewed_at = now(), rejection_reason = null where id = _submission_id;
    insert into public.moderation_logs(submission_id, admin_id, action, reason) values (_submission_id, _admin_id, 'under_review', null);
  elsif _action = 'approve' then
    if submission.status not in ('pending_review','under_review') then raise exception 'Submission is not awaiting review'; end if;
    if not submission.rights_confirmed then raise exception 'Distribution-rights declaration is required'; end if;
    if not exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'distribution') then
      raise exception 'At least one validated distribution file is required';
    end if;
    if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'banner') is distinct from (_banner_path is not null) then
      raise exception 'Validated banner artwork must be promoted before approval';
    end if;
    if exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'icon') is distinct from (_icon_path is not null) then
      raise exception 'Validated product icon must be promoted before approval';
    end if;
    select count(*)::integer into expected_screenshots
      from public.submission_files sf where sf.submission_id = _submission_id and sf.file_kind = 'screenshot';
    if expected_screenshots <> coalesce(pg_catalog.cardinality(_screenshot_paths), 0) then
      raise exception 'All validated screenshots must be promoted before approval';
    end if;
    if expected_screenshots > 8 then raise exception 'A listing can include up to eight screenshots'; end if;
    if _banner_path is not null and _banner_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$') then
      raise exception 'The public banner path is invalid';
    end if;
    if _icon_path is not null and _icon_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$') then
      raise exception 'The public icon path is invalid';
    end if;
    if exists (
      select 1 from pg_catalog.unnest(coalesce(_screenshot_paths, '{}'::text[])) as path(value)
      where path.value !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$')
    ) then raise exception 'A public screenshot path is invalid'; end if;

    candidate_slug := trim(both '-' from regexp_replace(lower(submission.product_name), '[^a-z0-9]+', '-', 'g'));
    if candidate_slug = '' then candidate_slug := 'product'; end if;
    if exists (select 1 from public.products p where p.slug = candidate_slug) then
      candidate_slug := candidate_slug || '-' || right(replace(_submission_id::text, '-', ''), 8);
    end if;
    insert into public.products(submission_id, owner_id, slug, name, developer, category, type, genres,
      operating_systems, license, license_type, official_website, short_description, description, version,
      banner_path, icon_path, screenshot_paths)
    values (_submission_id, submission.owner_id, candidate_slug, submission.product_name, submission.publisher_name,
      submission.category, submission.product_type, case when submission.product_type = 'game' then array[submission.category] else '{}'::text[] end,
      submission.operating_systems, submission.license, submission.license_type, submission.official_website,
      submission.short_description, submission.description, submission.version,
      _banner_path, _icon_path, coalesce(_screenshot_paths, '{}'::text[]))
    returning id into product_id;
    update public.product_submissions set status = 'approved', reviewed_by = _admin_id, reviewed_at = now(), rejection_reason = null where id = _submission_id;
    insert into public.moderation_logs(submission_id, product_id, admin_id, action) values (_submission_id, product_id, _admin_id, 'approved');
  elsif _action = 'reject' then
    if submission.status not in ('pending_review','under_review') then raise exception 'Submission is not awaiting review'; end if;
    if length(trim(coalesce(_reason, ''))) < 5 then raise exception 'A rejection reason of at least five characters is required'; end if;
    update public.product_submissions set status = 'rejected', reviewed_by = _admin_id, reviewed_at = now(), rejection_reason = trim(_reason) where id = _submission_id;
    insert into public.moderation_logs(submission_id, admin_id, action, reason) values (_submission_id, _admin_id, 'rejected', trim(_reason));
  elsif _action in ('suspend','remove') then
    select id into product_id from public.products where submission_id = _submission_id for update;
    if product_id is null then raise exception 'Approved listing not found'; end if;
    update public.products set status = case when _action = 'suspend' then 'suspended' else 'removed' end,
      banner_path = null, icon_path = null, screenshot_paths = '{}'::text[] where id = product_id;
    insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason)
      values (_submission_id, product_id, _admin_id, case when _action = 'suspend' then 'suspended' else 'removed' end, nullif(trim(coalesce(_reason, '')), ''));
  else
    raise exception 'Unsupported moderation action';
  end if;
  return product_id;
end;
$$;

revoke all on function public.moderate_submission(uuid, uuid, text, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.moderate_submission(uuid, uuid, text, text, text, text, text[]) to service_role;
