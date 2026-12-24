-- Add immutable product release history, named release channels, and optional
-- Butler/Wharf patch pairs. Existing product files become the first stable
-- release; no existing object or entitlement is moved or deleted.

alter table public.submission_files
  drop constraint if exists submission_files_file_kind_check,
  drop constraint if exists submission_files_kind_size_check,
  drop constraint if exists submission_files_storage_integrity_check,
  drop constraint if exists submission_files_submission_id_original_filename_key,
  add constraint submission_files_file_kind_check
    check (file_kind in ('distribution', 'banner', 'icon', 'screenshot', 'patch')),
  add constraint submission_files_kind_size_check check (
    (file_kind in ('distribution', 'patch') and byte_size between 1 and 5497558138880)
    or (file_kind = 'banner' and byte_size between 1 and 8388608)
    or (file_kind = 'icon' and byte_size between 1 and 2097152)
    or (file_kind = 'screenshot' and byte_size between 1 and 8388608)
  ),
  add constraint submission_files_storage_integrity_check check (
    (storage_provider = 'supabase' and sha256 is not null and storage_etag is null)
    or (storage_provider = 'b2' and file_kind in ('distribution', 'patch') and sha256 is null and storage_etag is not null)
  );

alter table public.b2_upload_sessions
  add column if not exists file_kind text not null default 'distribution';

alter table public.b2_upload_sessions
  drop constraint if exists b2_upload_sessions_file_kind_check,
  add constraint b2_upload_sessions_file_kind_check
    check (file_kind in ('distribution', 'patch'));

drop index if exists public.b2_upload_sessions_resume_identity_idx;
create unique index b2_upload_sessions_resume_identity_idx
  on public.b2_upload_sessions(owner_id, submission_id, original_filename, file_kind, expected_size, last_modified_ms)
  where completed_at is null;

create table if not exists public.product_releases (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  submission_id uuid not null references public.product_submissions(id) on delete restrict,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  channel text not null check (channel ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(channel) <= 32),
  version text not null check (length(trim(version)) between 1 and 80),
  release_notes text not null default '' check (length(release_notes) <= 12000),
  published_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (product_id, channel, version),
  unique (id, product_id, submission_id, owner_id)
);

create table if not exists public.product_release_files (
  release_id uuid not null references public.product_releases(id) on delete restrict,
  file_id uuid not null references public.submission_files(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (release_id, file_id)
);

create table if not exists public.product_release_patches (
  id uuid primary key default gen_random_uuid(),
  from_release_id uuid not null references public.product_releases(id) on delete restrict,
  to_release_id uuid not null references public.product_releases(id) on delete restrict,
  patch_file_id uuid not null unique references public.submission_files(id) on delete restrict,
  signature_file_id uuid not null unique references public.submission_files(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (from_release_id <> to_release_id),
  unique (from_release_id, to_release_id)
);

create index if not exists product_releases_latest_channel_idx
  on public.product_releases (product_id, channel, published_at desc);
create index if not exists product_release_files_release_idx
  on public.product_release_files (release_id, file_id);
create index if not exists product_release_patches_target_idx
  on public.product_release_patches (to_release_id, from_release_id);

alter table public.product_releases enable row level security;
alter table public.product_release_files enable row level security;
alter table public.product_release_patches enable row level security;

grant select on public.product_releases, public.product_release_files, public.product_release_patches to anon, authenticated;
grant all on public.product_releases, public.product_release_files, public.product_release_patches to service_role;

create policy "active product releases are public" on public.product_releases
  for select to anon, authenticated using (
    exists (select 1 from public.products p where p.id = product_id and p.status = 'active')
  );

create policy "active release files are public" on public.product_release_files
  for select to anon, authenticated using (
    exists (
      select 1 from public.product_releases r join public.products p on p.id = r.product_id
      where r.id = release_id and p.status = 'active'
    )
  );

create policy "active release patches are public" on public.product_release_patches
  for select to anon, authenticated using (
    exists (
      select 1 from public.product_releases r join public.products p on p.id = r.product_id
      where r.id = to_release_id and p.status = 'active'
    )
  );

-- Preserve current live files as release 1 on the stable channel.
with seeded as (
  insert into public.product_releases(product_id, submission_id, owner_id, channel, version, release_notes, published_at)
  select p.id, p.submission_id, p.owner_id, 'stable', p.version, 'Initial Softish release', coalesce(p.approved_at, p.created_at)
  from public.products p
  where p.status = 'active' and p.pricing_status = 'free'
    and exists (select 1 from public.submission_files sf where sf.submission_id = p.submission_id and sf.file_kind = 'distribution')
  on conflict (product_id, channel, version) do nothing
  returning id, product_id, submission_id, owner_id
)
insert into public.product_release_files(release_id, file_id)
select r.id, sf.id
from public.product_releases r
join public.products p on p.id = r.product_id and p.submission_id = r.submission_id and p.owner_id = r.owner_id
join public.submission_files sf on sf.submission_id = r.submission_id and sf.owner_id = r.owner_id and sf.file_kind = 'distribution'
where r.channel = 'stable'
  and r.release_notes = 'Initial Softish release'
  and not exists (select 1 from public.product_release_files rf where rf.release_id = r.id and rf.file_id = sf.id)
on conflict do nothing;

-- This service-role-only transaction atomically publishes a release and binds
-- its complete download set plus an optional Butler patch/signature pair.
create or replace function public.publish_product_release(
  _owner_id uuid,
  _product_id uuid,
  _channel text,
  _version text,
  _release_notes text,
  _file_ids uuid[],
  _from_release_id uuid default null,
  _patch_file_id uuid default null,
  _signature_file_id uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  product_row public.products%rowtype;
  release_id uuid;
  file_count integer;
begin
  select * into product_row from public.products p
  where p.id = _product_id and p.owner_id = _owner_id and p.status = 'active' and p.pricing_status = 'free';
  if not found then raise exception 'Active publisher product not found' using errcode = '42501'; end if;
  if not exists (
    select 1 from public.product_submissions ps
    where ps.id = product_row.submission_id and ps.owner_id = _owner_id and ps.status = 'approved'
  ) then raise exception 'An approved product submission is required' using errcode = '42501'; end if;
  if _channel is null or _channel !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(_channel) > 32 then
    raise exception 'Channel must use lowercase letters, numbers, and dashes' using errcode = '22023';
  end if;
  if _version is null or length(trim(_version)) not between 1 and 80
    or _release_notes is null or length(_release_notes) > 12000 then
    raise exception 'Release version or notes are invalid' using errcode = '22023';
  end if;
  if _file_ids is null or cardinality(_file_ids) < 1 or cardinality(_file_ids) > 64 then
    raise exception 'Choose between 1 and 64 full release files' using errcode = '22023';
  end if;
  select count(distinct selected.file_id) into file_count from unnest(_file_ids) as selected(file_id);
  if file_count <> cardinality(_file_ids) then raise exception 'Release file IDs must be unique' using errcode = '22023'; end if;
  if (select count(*) from public.submission_files sf
      where sf.id = any(_file_ids) and sf.submission_id = product_row.submission_id
        and sf.owner_id = _owner_id and sf.file_kind = 'distribution') <> cardinality(_file_ids) then
    raise exception 'Every full release file must belong to this publisher and product' using errcode = '42501';
  end if;
  if (_patch_file_id is null) <> (_signature_file_id is null)
    or (_patch_file_id is null) <> (_from_release_id is null) then
    raise exception 'A Butler patch requires its source release, .pwr file, and .sig file' using errcode = '22023';
  end if;
  if _patch_file_id is not null then
    if not exists (
      select 1 from public.product_releases old
      where old.id = _from_release_id and old.product_id = _product_id and old.channel = _channel
    ) then raise exception 'Choose an earlier release from the same channel' using errcode = '22023'; end if;
    if (select count(*) from public.submission_files sf
        where sf.id in (_patch_file_id, _signature_file_id)
          and sf.submission_id = product_row.submission_id and sf.owner_id = _owner_id
          and sf.file_kind = 'patch') <> 2 then
      raise exception 'Patch and signature files must belong to this publisher and product' using errcode = '42501';
    end if;
    if not exists (select 1 from public.submission_files where id = _patch_file_id and lower(original_filename) like '%.pwr')
      or not exists (select 1 from public.submission_files where id = _signature_file_id and lower(original_filename) like '%.sig') then
      raise exception 'Upload a Butler .pwr patch and its .sig file' using errcode = '22023';
    end if;
  end if;

  insert into public.product_releases(product_id, submission_id, owner_id, channel, version, release_notes)
  values (_product_id, product_row.submission_id, _owner_id, _channel, trim(_version), _release_notes)
  returning id into release_id;
  insert into public.product_release_files(release_id, file_id)
  select release_id, selected.file_id from unnest(_file_ids) as selected(file_id);
  if _patch_file_id is not null then
    insert into public.product_release_patches(from_release_id, to_release_id, patch_file_id, signature_file_id)
    values (_from_release_id, release_id, _patch_file_id, _signature_file_id);
  end if;
  return release_id;
end;
$$;

revoke all on function public.publish_product_release(uuid, uuid, text, text, text, uuid[], uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.publish_product_release(uuid, uuid, text, text, text, uuid[], uuid, uuid, uuid) to service_role;

-- Upgrade the trusted B2 reservation path to permit new private release files
-- on approved products while keeping submission and per-release quota checks.
drop function if exists public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz);
create function public.reserve_b2_upload_session(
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
  disclosure_at timestamptz;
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
  select ps.status, ps.unscanned_upload_confirmed_at
    into submission_status, disclosure_at
    from public.product_submissions ps where ps.id = _submission_id and ps.owner_id = _owner_id for update;
  is_release_upload := submission_status = 'approved' and exists (
    select 1 from public.products p where p.submission_id = _submission_id and p.owner_id = _owner_id and p.status = 'active'
  );
  if submission_status is null or (not is_release_upload and (submission_status not in ('draft', 'uploading', 'rejected') or disclosure_at is null)) then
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
revoke all on function public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz, text) from public, anon, authenticated;
grant execute on function public.reserve_b2_upload_session(uuid, uuid, uuid, text, text, text, bigint, bigint, bigint, bigint, bigint, timestamptz, text) to service_role;
