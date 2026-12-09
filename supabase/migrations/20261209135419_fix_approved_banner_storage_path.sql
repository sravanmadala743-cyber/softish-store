-- A product stores the promoted public-bucket object path, never the private quarantine path.
drop function public.moderate_submission(uuid, uuid, text, text, text);

create function public.moderate_submission(
  _submission_id uuid,
  _admin_id uuid,
  _action text,
  _reason text default null,
  _banner_path text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  submission public.product_submissions%rowtype;
  product_id uuid;
  candidate_slug text;
  expected_banner_path text;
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
    select sf.storage_path into expected_banner_path from public.submission_files sf
      where sf.submission_id = _submission_id and sf.file_kind = 'banner';
    if (expected_banner_path is null) is distinct from (_banner_path is null) then
      raise exception 'The validated banner artwork must be promoted before approval';
    end if;
    if _banner_path is not null and _banner_path !~ ('^' || _submission_id::text || '/[0-9a-f-]{36}\.(png|jpg|jpeg|webp)$') then
      raise exception 'The public banner path is invalid';
    end if;
    candidate_slug := trim(both '-' from regexp_replace(lower(submission.product_name), '[^a-z0-9]+', '-', 'g'));
    if candidate_slug = '' then candidate_slug := 'product'; end if;
    if exists (select 1 from public.products p where p.slug = candidate_slug) then
      candidate_slug := candidate_slug || '-' || right(replace(_submission_id::text, '-', ''), 8);
    end if;
    insert into public.products(submission_id, owner_id, slug, name, developer, category, type, genres,
      operating_systems, license, license_type, official_website, short_description, description, version, banner_path)
    values (_submission_id, submission.owner_id, candidate_slug, submission.product_name, submission.publisher_name,
      submission.category, submission.product_type, case when submission.product_type = 'game' then array[submission.category] else '{}'::text[] end,
      submission.operating_systems, submission.license, submission.license_type, submission.official_website,
      submission.short_description, submission.description, submission.version, _banner_path)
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
    update public.products
      set status = case when _action = 'suspend' then 'suspended' else 'removed' end,
          banner_path = null
      where id = product_id;
    insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason)
      values (_submission_id, product_id, _admin_id, case when _action = 'suspend' then 'suspended' else 'removed' end, nullif(trim(coalesce(_reason, '')), ''));
  else
    raise exception 'Unsupported moderation action';
  end if;
  return product_id;
end;
$$;

revoke all on function public.moderate_submission(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.moderate_submission(uuid, uuid, text, text, text) to service_role;
