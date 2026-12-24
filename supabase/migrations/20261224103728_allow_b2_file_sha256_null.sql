-- B2 objects are validated with B2 metadata and ETag rather than a full-file hash.
-- The provider-specific integrity constraint still requires SHA-256 for Supabase objects.
alter table public.submission_files alter column sha256 drop not null;
