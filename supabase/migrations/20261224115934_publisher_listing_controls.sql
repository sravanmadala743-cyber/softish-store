-- Let publishers inspect their own removed listings and manage approved
-- storefront metadata without granting direct write access to public products.
create policy "publishers read own products" on public.products
  for select to authenticated
  using (owner_id = (select auth.uid()));

create or replace function public.manage_publisher_listing(
  _owner_id uuid,
  _product_id uuid,
  _action text,
  _listing jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  product_row public.products%rowtype;
  submission_row public.product_submissions%rowtype;
  listing_name text;
  publisher_name text;
  contact_email text;
  listing_category text;
  short_description text;
  detailed_description text;
  listing_version text;
  operating_systems text[];
  listing_license text;
  listing_license_type text;
  official_website text;
  pricing_status text;
  external_checkout_url text;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Trusted publisher listing service required' using errcode = '42501';
  end if;

  select p.* into product_row
  from public.products p
  where p.id = _product_id and p.owner_id = _owner_id
  for update;
  if not found then raise exception 'Publisher listing not found' using errcode = '42501'; end if;

  select ps.* into submission_row
  from public.product_submissions ps
  where ps.id = product_row.submission_id and ps.owner_id = _owner_id and ps.status = 'approved'
  for update;
  if not found then raise exception 'An approved publisher listing is required' using errcode = '42501'; end if;

  if _action = 'remove' then
    if product_row.status <> 'active' then raise exception 'This listing is not currently live' using errcode = '22023'; end if;
    update public.products set status = 'removed' where id = product_row.id;
    return jsonb_build_object('productId', product_row.id, 'status', 'removed');
  end if;

  if _action <> 'update' then raise exception 'Choose a supported listing action' using errcode = '22023'; end if;
  if product_row.status <> 'active' then raise exception 'Only live listings can be edited' using errcode = '22023'; end if;
  if jsonb_typeof(_listing) is distinct from 'object' then raise exception 'Listing details are required' using errcode = '22023'; end if;

  listing_name := nullif(pg_catalog.btrim(_listing ->> 'name'), '');
  publisher_name := nullif(pg_catalog.btrim(_listing ->> 'publisherName'), '');
  contact_email := nullif(pg_catalog.btrim(_listing ->> 'contactEmail'), '');
  listing_category := nullif(pg_catalog.btrim(_listing ->> 'category'), '');
  short_description := nullif(pg_catalog.btrim(_listing ->> 'shortDescription'), '');
  detailed_description := nullif(pg_catalog.btrim(_listing ->> 'description'), '');
  listing_version := nullif(pg_catalog.btrim(_listing ->> 'version'), '');
  listing_license := nullif(pg_catalog.btrim(_listing ->> 'license'), '');
  listing_license_type := _listing ->> 'licenseType';
  official_website := nullif(pg_catalog.btrim(_listing ->> 'officialWebsite'), '');
  pricing_status := _listing ->> 'pricingStatus';
  external_checkout_url := nullif(pg_catalog.btrim(_listing ->> 'externalCheckoutUrl'), '');

  if listing_name is null or pg_catalog.length(listing_name) > 160
    or publisher_name is null or pg_catalog.length(publisher_name) > 120
    or contact_email is null or contact_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or listing_category is null or pg_catalog.length(listing_category) > 80
    or short_description is null or pg_catalog.length(short_description) not between 20 and 240
    or detailed_description is null or pg_catalog.length(detailed_description) not between 40 and 8000
    or listing_version is null or pg_catalog.length(listing_version) > 80
    or listing_license is null or pg_catalog.length(listing_license) > 160 then
    raise exception 'Check required fields and their length limits' using errcode = '22023';
  end if;
  if listing_license_type not in ('open-source', 'freeware', 'free-commercial', 'paid-commercial', 'unknown') then
    raise exception 'Choose a valid license type' using errcode = '22023';
  end if;
  if official_website is not null and official_website !~* '^https://' then
    raise exception 'The official website must use HTTPS' using errcode = '22023';
  end if;
  if product_row.type = 'game' and listing_category not in ('Action', 'Adventure', 'RPG', 'Strategy', 'Simulation', 'Racing', 'Horror', 'Indie', 'Other') then
    raise exception 'Choose a game category' using errcode = '22023';
  elsif product_row.type = 'software' and listing_category not in ('Development', 'Video editing', 'Image editing', '3D and animation', 'Productivity', 'Audio', 'Utilities', 'Security', 'Other') then
    raise exception 'Choose a software category' using errcode = '22023';
  end if;
  if jsonb_typeof(_listing -> 'operatingSystems') is distinct from 'array'
    or exists (select 1 from jsonb_array_elements(_listing -> 'operatingSystems') as os(value) where jsonb_typeof(os.value) <> 'string')
    or exists (select 1 from jsonb_array_elements_text(_listing -> 'operatingSystems') as os(value) where os.value not in ('Windows', 'macOS', 'Linux')) then
    raise exception 'Choose supported operating systems' using errcode = '22023';
  end if;
  select array_agg(distinct os.value order by os.value) into operating_systems
  from jsonb_array_elements_text(_listing -> 'operatingSystems') as os(value);
  if coalesce(pg_catalog.cardinality(operating_systems), 0) = 0 then
    raise exception 'Choose at least one operating system' using errcode = '22023';
  end if;
  if pricing_status not in ('unlisted', 'free', 'paid') then
    raise exception 'Choose a valid listing availability' using errcode = '22023';
  end if;
  if pricing_status = 'paid' and (external_checkout_url is null
    or external_checkout_url !~* '^https://([a-z0-9-]+[.])?gumroad[.]com/l/[a-z0-9_-]+/?$') then
    raise exception 'Paid listings need a valid Gumroad product page' using errcode = '22023';
  end if;
  if pricing_status <> 'paid' then external_checkout_url := null; end if;

  update public.product_submissions set
    publisher_name = manage_publisher_listing.publisher_name,
    contact_email = manage_publisher_listing.contact_email,
    product_name = manage_publisher_listing.listing_name,
    category = manage_publisher_listing.listing_category,
    short_description = manage_publisher_listing.short_description,
    description = manage_publisher_listing.detailed_description,
    version = manage_publisher_listing.listing_version,
    operating_systems = manage_publisher_listing.operating_systems,
    license = manage_publisher_listing.listing_license,
    license_type = manage_publisher_listing.listing_license_type,
    official_website = manage_publisher_listing.official_website,
    pricing_status = manage_publisher_listing.pricing_status,
    price_amount_minor = null,
    pricing_currency = 'INR',
    external_checkout_url = manage_publisher_listing.external_checkout_url
  where id = submission_row.id;

  update public.products set
    name = manage_publisher_listing.listing_name,
    developer = manage_publisher_listing.publisher_name,
    category = manage_publisher_listing.listing_category,
    genres = case when type = 'game' then array[manage_publisher_listing.listing_category] else '{}'::text[] end,
    operating_systems = manage_publisher_listing.operating_systems,
    license = manage_publisher_listing.listing_license,
    license_type = manage_publisher_listing.listing_license_type,
    official_website = manage_publisher_listing.official_website,
    short_description = manage_publisher_listing.short_description,
    description = manage_publisher_listing.detailed_description,
    version = manage_publisher_listing.listing_version,
    pricing_status = manage_publisher_listing.pricing_status,
    price_amount_minor = null,
    pricing_currency = 'INR',
    external_checkout_url = manage_publisher_listing.external_checkout_url
  where id = product_row.id;

  return jsonb_build_object('productId', product_row.id, 'status', product_row.status);
end;
$$;

revoke all on function public.manage_publisher_listing(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.manage_publisher_listing(uuid, uuid, text, jsonb) to service_role;
