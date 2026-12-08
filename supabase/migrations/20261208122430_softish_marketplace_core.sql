-- Softish marketplace core. Run through Supabase migrations; never use a service key in the browser.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.publisher_profiles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  publisher_name text not null check (length(trim(publisher_name)) between 1 and 120),
  contact_email text not null,
  website text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_roles (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  role text not null check (role in ('admin')),
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Keep privileged helper functions in a schema that the Data API does not expose.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated, supabase_auth_admin;

create or replace function private.is_softish_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_roles ar where ar.user_id = (select auth.uid()) and ar.role = 'admin');
$$;
revoke all on function private.is_softish_admin() from public, anon, service_role;
grant execute on function private.is_softish_admin() to authenticated;

create table if not exists public.product_submissions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  publisher_name text not null check (length(trim(publisher_name)) between 1 and 120),
  contact_email text not null,
  product_name text not null check (length(trim(product_name)) between 1 and 160),
  product_type text not null check (product_type in ('game','software')),
  category text not null check (length(trim(category)) between 1 and 80),
  short_description text not null check (length(trim(short_description)) between 20 and 240),
  description text not null check (length(trim(description)) between 40 and 8000),
  version text not null check (length(trim(version)) between 1 and 80),
  operating_systems text[] not null check (cardinality(operating_systems) > 0),
  license text not null check (length(trim(license)) between 1 and 160),
  license_type text not null check (license_type in ('open-source','freeware','free-commercial','paid-commercial','unknown')),
  official_website text,
  rights_confirmed boolean not null default false,
  status text not null default 'draft' check (status in ('draft','uploading','pending_review','under_review','approved','rejected','withdrawn')),
  rejection_reason text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  check (
    (product_type = 'game' and category in ('Action','Adventure','RPG','Strategy','Simulation','Racing','Horror','Indie','Other'))
    or (product_type = 'software' and category in ('Development','Video editing','Image editing','3D and animation','Productivity','Audio','Utilities','Security','Other'))
  ),
  check (operating_systems <@ array['Windows','macOS','Linux']::text[])
);

create table if not exists public.submission_files (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.product_submissions(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  original_filename text not null check (length(original_filename) between 1 and 240),
  storage_path text not null unique,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 52428800),
  content_type text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  safety_status text not null default 'quarantined' check (safety_status in ('quarantined','unverified','scanned','rejected')),
  malware_scan_status text not null default 'not_configured' check (malware_scan_status in ('not_configured','pending','clean','infected','error')),
  created_at timestamptz not null default now(),
  unique (submission_id, original_filename),
  constraint submission_files_owner_match foreign key (submission_id, owner_id)
    references public.product_submissions(id, owner_id) deferrable initially immediate
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.product_submissions(id) on delete restrict,
  owner_id uuid not null references public.profiles(id) on delete restrict,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  developer text not null,
  category text not null,
  type text not null check (type in ('game','software')),
  genres text[] not null default '{}',
  operating_systems text[] not null default '{}',
  license text not null,
  license_type text not null check (license_type in ('open-source','freeware','free-commercial','paid-commercial','unknown')),
  official_website text,
  short_description text not null,
  description text not null,
  version text not null,
  status text not null default 'active' check (status in ('active','suspended','removed')),
  approved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wishlist (
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists public.moderation_logs (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid references public.product_submissions(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  admin_id uuid not null references public.profiles(id) on delete restrict,
  action text not null check (action in ('under_review','approved','rejected','suspended','removed')),
  reason text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists product_submissions_owner_created_idx on public.product_submissions(owner_id, created_at desc);
create index if not exists product_submissions_status_created_idx on public.product_submissions(status, created_at);
create index if not exists product_submissions_reviewer_idx on public.product_submissions(reviewed_by) where reviewed_by is not null;
create index if not exists submission_files_submission_idx on public.submission_files(submission_id);
create index if not exists submission_files_owner_idx on public.submission_files(owner_id);
create index if not exists products_status_created_idx on public.products(status, created_at desc);
create index if not exists products_type_category_idx on public.products(type, category) where status = 'active';
create index if not exists products_owner_idx on public.products(owner_id);
create index if not exists wishlist_product_idx on public.wishlist(product_id);
create index if not exists moderation_logs_submission_idx on public.moderation_logs(submission_id, created_at desc);
create index if not exists moderation_logs_product_idx on public.moderation_logs(product_id) where product_id is not null;
create index if not exists moderation_logs_admin_idx on public.moderation_logs(admin_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.set_updated_at();
drop trigger if exists publisher_profiles_set_updated_at on public.publisher_profiles;
create trigger publisher_profiles_set_updated_at before update on public.publisher_profiles for each row execute function public.set_updated_at();
drop trigger if exists submissions_set_updated_at on public.product_submissions;
create trigger submissions_set_updated_at before update on public.product_submissions for each row execute function public.set_updated_at();
drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at before update on public.products for each row execute function public.set_updated_at();

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(id, display_name)
  values (new.id, coalesce(nullif(trim(new.raw_user_meta_data ->> 'publisher_name'), ''), split_part(coalesce(new.email, ''), '@', 1), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;
grant execute on function private.handle_new_user() to supabase_auth_admin;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;
alter table public.publisher_profiles enable row level security;
alter table public.admin_roles enable row level security;
alter table public.product_submissions enable row level security;
alter table public.submission_files enable row level security;
alter table public.products enable row level security;
alter table public.wishlist enable row level security;
alter table public.moderation_logs enable row level security;

grant select, update on public.profiles to authenticated;
grant select, insert, update on public.publisher_profiles to authenticated;
grant select on public.admin_roles to authenticated;
grant select, insert on public.product_submissions to authenticated;
grant update (publisher_name, contact_email, product_name, product_type, category, short_description, description, version, operating_systems, license, license_type, official_website) on public.product_submissions to authenticated;
grant select, delete on public.submission_files to authenticated;
grant select on public.products to anon, authenticated;
grant select, insert, delete on public.wishlist to authenticated;
grant select on public.moderation_logs to authenticated;
grant all on public.profiles, public.publisher_profiles, public.admin_roles, public.product_submissions,
  public.submission_files, public.products, public.wishlist, public.moderation_logs to service_role;

create policy "profile owner reads" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profile owner updates" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "publisher owner reads" on public.publisher_profiles for select to authenticated using (user_id = (select auth.uid()) or (select private.is_softish_admin()));
create policy "publisher owner inserts" on public.publisher_profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy "publisher owner updates" on public.publisher_profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "admins read admin roles" on public.admin_roles for select to authenticated using ((select private.is_softish_admin()));

create policy "publisher reads own or admin submissions" on public.product_submissions for select to authenticated using (owner_id = (select auth.uid()) or (select private.is_softish_admin()));
create policy "publisher creates own drafts" on public.product_submissions for insert to authenticated with check (owner_id = (select auth.uid()) and status = 'draft');
create policy "publisher edits own draft metadata" on public.product_submissions for update to authenticated using (owner_id = (select auth.uid()) and status in ('draft','uploading','rejected')) with check (owner_id = (select auth.uid()) and status in ('draft','uploading','rejected'));

create policy "publisher reads own files or admin reads files" on public.submission_files for select to authenticated using (
  owner_id = (select auth.uid()) or (select private.is_softish_admin())
);
create policy "publisher removes own unsubmitted file metadata" on public.submission_files for delete to authenticated using (
  owner_id = (select auth.uid()) and exists (
    select 1 from public.product_submissions s where s.id = submission_id and s.owner_id = (select auth.uid()) and s.status in ('draft','uploading','rejected')
  )
);

create policy "published products are readable" on public.products for select to anon, authenticated using (status = 'active');
create policy "wishlist belongs to its user" on public.wishlist for select to authenticated using (user_id = (select auth.uid()));
create policy "wishlist owner adds" on public.wishlist for insert to authenticated with check (user_id = (select auth.uid()));
create policy "wishlist owner removes" on public.wishlist for delete to authenticated using (user_id = (select auth.uid()));
create policy "moderators read audit log" on public.moderation_logs for select to authenticated using ((select private.is_softish_admin()));

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'submission-quarantine', 'submission-quarantine', false, 52428800,
  array['application/octet-stream','application/x-msdownload','application/x-msi','application/vnd.ms-cab-compressed','application/zip','application/x-zip-compressed','application/x-7z-compressed','application/vnd.rar','application/x-rar-compressed','application/vnd.ms-appx']
)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "publisher uploads only to own draft namespace" on storage.objects for insert to authenticated with check (
  bucket_id = 'submission-quarantine'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.product_submissions s
    where s.id::text = (storage.foldername(name))[2]
      and s.owner_id = (select auth.uid()) and s.status in ('draft','uploading','rejected')
  )
);
create policy "publisher and admins inspect quarantined objects" on storage.objects for select to authenticated using (
  bucket_id = 'submission-quarantine' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (select private.is_softish_admin())
  )
);
create policy "publisher deletes only own unsubmitted objects" on storage.objects for delete to authenticated using (
  bucket_id = 'submission-quarantine'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.product_submissions s
    where s.id::text = (storage.foldername(name))[2]
      and s.owner_id = (select auth.uid()) and s.status in ('draft','uploading','rejected')
  )
);

-- This transaction is callable only by the Edge Function's service role after it verifies the caller.
create or replace function public.moderate_submission(
  _submission_id uuid, _admin_id uuid, _action text, _reason text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  submission public.product_submissions%rowtype;
  product_id uuid;
  candidate_slug text;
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
    if not exists (select 1 from public.submission_files sf where sf.submission_id = _submission_id) then raise exception 'At least one validated file is required'; end if;
    candidate_slug := trim(both '-' from regexp_replace(lower(submission.product_name), '[^a-z0-9]+', '-', 'g'));
    if candidate_slug = '' then candidate_slug := 'product'; end if;
    if exists (select 1 from public.products p where p.slug = candidate_slug) then
      candidate_slug := candidate_slug || '-' || right(replace(_submission_id::text, '-', ''), 8);
    end if;
    insert into public.products(submission_id, owner_id, slug, name, developer, category, type, genres,
      operating_systems, license, license_type, official_website, short_description, description, version)
    values (_submission_id, submission.owner_id, candidate_slug, submission.product_name, submission.publisher_name,
      submission.category, submission.product_type, case when submission.product_type = 'game' then array[submission.category] else '{}'::text[] end,
      submission.operating_systems, submission.license, submission.license_type, submission.official_website,
      submission.short_description, submission.description, submission.version)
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
    update public.products set status = case when _action = 'suspend' then 'suspended' else 'removed' end where id = product_id;
    insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason)
      values (_submission_id, product_id, _admin_id, case when _action = 'suspend' then 'suspended' else 'removed' end, nullif(trim(coalesce(_reason, '')), ''));
  else
    raise exception 'Unsupported moderation action';
  end if;
  return product_id;
end;
$$;
revoke all on function public.moderate_submission(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.moderate_submission(uuid, uuid, text, text) to service_role;
