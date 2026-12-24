-- Model each distribution artifact as a separately labelled platform download.
-- Existing submissions keep their empty metadata and fall back to the product's
-- declared operating systems until publishers edit them.

alter table public.submission_files
  add column if not exists supported_systems text[] not null default '{}';

alter table public.submission_files
  drop constraint if exists submission_files_supported_systems_check,
  add constraint submission_files_supported_systems_check
    check (supported_systems <@ array['Windows', 'macOS', 'Linux']::text[]);

alter table public.b2_upload_sessions
  add column if not exists supported_systems text[] not null default '{}';

alter table public.b2_upload_sessions
  drop constraint if exists b2_upload_sessions_supported_systems_check,
  add constraint b2_upload_sessions_supported_systems_check
    check (supported_systems <@ array['Windows', 'macOS', 'Linux']::text[]);

create index if not exists submission_files_distribution_listing_idx
  on public.submission_files (submission_id, created_at, id)
  where file_kind = 'distribution';
