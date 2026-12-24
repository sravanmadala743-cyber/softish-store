-- Finish baseline seeding in a separate statement so it can see the release
-- rows created by the preceding migration's data-changing CTE.
insert into public.product_release_files(release_id, file_id)
select r.id, sf.id
from public.product_releases r
join public.products p on p.id = r.product_id
  and p.submission_id = r.submission_id
  and p.owner_id = r.owner_id
join public.submission_files sf on sf.submission_id = r.submission_id
  and sf.owner_id = r.owner_id
  and sf.file_kind = 'distribution'
where r.channel = 'stable'
  and r.release_notes = 'Initial Softish release'
  and r.version = p.version
  and p.status = 'active'
  and p.pricing_status = 'free'
on conflict (release_id, file_id) do nothing;
