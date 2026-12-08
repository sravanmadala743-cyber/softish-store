-- Close the two uncovered foreign-key index gaps found by the Supabase performance advisor.
create index if not exists admin_roles_granted_by_idx
  on public.admin_roles(granted_by);

create index if not exists submission_files_owner_match_idx
  on public.submission_files(submission_id, owner_id);

-- Supabase's public-schema event-trigger helper must not be callable through the Data API.
-- Revoking client execution does not stop PostgreSQL from running its attached event trigger.
revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role;