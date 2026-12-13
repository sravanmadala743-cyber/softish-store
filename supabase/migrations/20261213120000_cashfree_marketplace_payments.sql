-- Cashfree Easy Split seller settlements. This migration does not enable live payments.
-- All payment tables are backend-write-only; authenticated users receive scoped read access.

alter table public.product_submissions
  add column if not exists pricing_status text not null default 'unlisted',
  add column if not exists price_amount_minor bigint,
  add column if not exists pricing_currency text not null default 'INR';

alter table public.products
  add column if not exists pricing_status text not null default 'unlisted',
  add column if not exists price_amount_minor bigint,
  add column if not exists pricing_currency text not null default 'INR';

alter table public.product_submissions
  add constraint product_submissions_pricing_status_check
    check (pricing_status in ('unlisted', 'free', 'paid')),
  add constraint product_submissions_pricing_amount_check
    check ((pricing_status = 'paid' and price_amount_minor between 100 and 100000000)
      or (pricing_status <> 'paid' and price_amount_minor is null)),
  add constraint product_submissions_pricing_currency_check
    check (pricing_currency = 'INR');

alter table public.products
  add constraint products_pricing_status_check
    check (pricing_status in ('unlisted', 'free', 'paid')),
  add constraint products_pricing_amount_check
    check ((pricing_status = 'paid' and price_amount_minor between 100 and 100000000)
      or (pricing_status <> 'paid' and price_amount_minor is null)),
  add constraint products_pricing_currency_check
    check (pricing_currency = 'INR');

grant update (pricing_status, price_amount_minor, pricing_currency) on public.product_submissions to authenticated;

create table public.publisher_payment_connections (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  provider text not null default 'cashfree' check (provider = 'cashfree'),
  vendor_id text not null unique,
  contact_email text not null,
  status text not null default 'pending' check (status in ('connecting', 'pending', 'connected', 'connection_error', 'disabled')),
  provider_status text not null default 'PENDING',
  bank_last4 text,
  last_checked_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id),
  publisher_id uuid not null references public.profiles(id),
  product_id uuid not null references public.products(id),
  product_name text not null,
  amount_minor bigint not null check (amount_minor > 0),
  seller_share_minor bigint not null check (seller_share_minor >= 0),
  platform_fee_minor bigint not null default 0 check (platform_fee_minor = 0),
  currency text not null check (currency = 'INR'),
  provider text not null default 'cashfree' check (provider = 'cashfree'),
  provider_order_id text not null unique,
  provider_payment_id text unique,
  provider_vendor_id text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled', 'partially_refunded', 'refunded')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint payment_orders_zero_commission_full_vendor_split check (seller_share_minor = amount_minor)
);

create table public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.payment_orders(id),
  provider_payment_id text unique,
  status text not null check (status in ('pending', 'success', 'failed', 'cancelled', 'user_dropped', 'authorized')),
  method text,
  amount_minor bigint,
  currency text,
  provider_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  provider text not null default 'cashfree' check (provider = 'cashfree'),
  event_type text not null,
  order_id uuid references public.payment_orders(id),
  provider_order_id text,
  provider_payment_id text,
  signature_verified boolean not null check (signature_verified),
  received_at timestamptz not null default now()
);

create table public.purchase_entitlements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.payment_orders(id),
  buyer_id uuid not null references public.profiles(id),
  publisher_id uuid not null references public.profiles(id),
  product_id uuid not null references public.products(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revocation_reason text
);

create table public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.payment_orders(id),
  requester_id uuid not null references public.profiles(id),
  publisher_id uuid not null references public.profiles(id),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  reason text not null check (length(trim(reason)) between 5 and 1000),
  status text not null default 'requested' check (status in ('requested', 'pending', 'processed', 'failed', 'rejected')),
  provider_refund_id text unique,
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  processed_at timestamptz
);

create table public.payment_audit_logs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.payment_orders(id),
  actor_id uuid references public.profiles(id),
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index payment_orders_buyer_created_idx on public.payment_orders(buyer_id, created_at desc);
create index payment_orders_publisher_created_idx on public.payment_orders(publisher_id, created_at desc);
create index payment_orders_status_created_idx on public.payment_orders(status, created_at);
create index payment_attempts_order_created_idx on public.payment_attempts(order_id, created_at desc);
create index payment_events_provider_order_idx on public.payment_events(provider_order_id, received_at desc);
create index purchase_entitlements_buyer_idx on public.purchase_entitlements(buyer_id, created_at desc);
create index purchase_entitlements_product_idx on public.purchase_entitlements(product_id, buyer_id);
create index payment_refunds_order_idx on public.payment_refunds(order_id, requested_at desc);
create index payment_audit_logs_order_idx on public.payment_audit_logs(order_id, created_at desc);

create trigger payment_connection_set_updated_at before update on public.publisher_payment_connections
  for each row execute function public.set_updated_at();
create trigger payment_orders_set_updated_at before update on public.payment_orders
  for each row execute function public.set_updated_at();
create trigger payment_attempts_set_updated_at before update on public.payment_attempts
  for each row execute function public.set_updated_at();
create trigger payment_refunds_set_updated_at before update on public.payment_refunds
  for each row execute function public.set_updated_at();

alter table public.publisher_payment_connections enable row level security;
alter table public.payment_orders enable row level security;
alter table public.payment_attempts enable row level security;
alter table public.payment_events enable row level security;
alter table public.purchase_entitlements enable row level security;
alter table public.payment_refunds enable row level security;
alter table public.payment_audit_logs enable row level security;

grant select on public.publisher_payment_connections, public.payment_orders, public.payment_attempts,
  public.purchase_entitlements, public.payment_refunds to authenticated;
grant select on public.payment_events, public.payment_audit_logs to authenticated;
grant all on public.publisher_payment_connections, public.payment_orders, public.payment_attempts,
  public.payment_events, public.purchase_entitlements, public.payment_refunds, public.payment_audit_logs to service_role;

create policy "seller reads own payment connection" on public.publisher_payment_connections for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_softish_admin()));
create policy "buyers and publishers read their own orders" on public.payment_orders for select to authenticated
  using (buyer_id = (select auth.uid()) or publisher_id = (select auth.uid()) or (select private.is_softish_admin()));
create policy "buyers and publishers read their payment attempts" on public.payment_attempts for select to authenticated
  using (exists (select 1 from public.payment_orders o where o.id = order_id
    and (o.buyer_id = (select auth.uid()) or o.publisher_id = (select auth.uid()) or (select private.is_softish_admin()))));
create policy "admins read verified payment events" on public.payment_events for select to authenticated
  using ((select private.is_softish_admin()));
create policy "buyers and publishers read purchase entitlements" on public.purchase_entitlements for select to authenticated
  using (buyer_id = (select auth.uid()) or publisher_id = (select auth.uid()) or (select private.is_softish_admin()));
create policy "participants read refund records" on public.payment_refunds for select to authenticated
  using (requester_id = (select auth.uid()) or publisher_id = (select auth.uid()) or (select private.is_softish_admin()));
create policy "admins read payment audit logs" on public.payment_audit_logs for select to authenticated
  using ((select private.is_softish_admin()));

create or replace function public.confirm_cashfree_payment(
  _order_id uuid,
  _provider_order_id text,
  _provider_payment_id text,
  _payment_status text,
  _payment_amount numeric,
  _payment_currency text,
  _provider_order_status text,
  _provider_order_amount numeric,
  _provider_order_currency text,
  _provider_vendor_id text,
  _provider_vendor_amount numeric
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  local_order public.payment_orders%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment backend required' using errcode = '42501';
  end if;
  select * into local_order from public.payment_orders where id = _order_id for update;
  if not found then raise exception 'Order not found' using errcode = 'P0002'; end if;
  if local_order.provider_order_id <> _provider_order_id then raise exception 'Provider order mismatch' using errcode = '23514'; end if;
  if _payment_status <> 'SUCCESS' or _provider_order_status <> 'PAID' then raise exception 'Payment has not been captured' using errcode = '23514'; end if;
  if _payment_currency <> local_order.currency or _provider_order_currency <> local_order.currency then raise exception 'Payment currency mismatch' using errcode = '23514'; end if;
  if round(_payment_amount * 100)::bigint <> local_order.amount_minor or round(_provider_order_amount * 100)::bigint <> local_order.amount_minor then
    raise exception 'Payment amount mismatch' using errcode = '23514';
  end if;
  if _provider_vendor_id <> local_order.provider_vendor_id or round(_provider_vendor_amount * 100)::bigint <> local_order.seller_share_minor then
    raise exception 'Seller split mismatch' using errcode = '23514';
  end if;
  if local_order.status = 'paid' then
    if local_order.provider_payment_id = _provider_payment_id then return local_order.id; end if;
    raise exception 'A different captured payment is already attached to this order' using errcode = '23505';
  end if;
  if local_order.status <> 'pending' then raise exception 'Order is not payable' using errcode = '23514'; end if;

  update public.payment_orders set status = 'paid', provider_payment_id = _provider_payment_id, paid_at = now()
    where id = local_order.id;
  insert into public.payment_attempts(order_id, provider_payment_id, status, amount_minor, currency)
    values (local_order.id, _provider_payment_id, 'success', local_order.amount_minor, local_order.currency)
    on conflict (provider_payment_id) do nothing;
  insert into public.purchase_entitlements(order_id, buyer_id, publisher_id, product_id)
    values (local_order.id, local_order.buyer_id, local_order.publisher_id, local_order.product_id)
    on conflict (order_id) do nothing;
  insert into public.payment_audit_logs(order_id, action, details)
    values (local_order.id, 'payment_verified', jsonb_build_object('provider', 'cashfree', 'verification', 'api_and_order_split'));
  return local_order.id;
end;
$$;
revoke all on function public.confirm_cashfree_payment(uuid, text, text, text, numeric, text, text, numeric, text, text, numeric) from public, anon, authenticated;
grant execute on function public.confirm_cashfree_payment(uuid, text, text, text, numeric, text, text, numeric, text, text, numeric) to service_role;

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
  if submission.pricing_status = 'paid' and not exists (
    select 1 from public.publisher_payment_connections c where c.user_id = submission.owner_id and c.provider = 'cashfree'
      and c.status = 'connected' and c.provider_status = 'ACTIVE'
  ) then raise exception 'A verified Cashfree seller settlement connection is required for paid products'; end if;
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
    banner_path, icon_path, screenshot_paths, pricing_status, price_amount_minor, pricing_currency)
  values (_submission_id, submission.owner_id, candidate_slug, submission.product_name, submission.publisher_name,
    submission.category, submission.product_type, case when submission.product_type = 'game' then array[submission.category] else '{}'::text[] end,
    submission.operating_systems, submission.license, submission.license_type, submission.official_website,
    submission.short_description, submission.description, submission.version, _banner_path, _icon_path,
    coalesce(_screenshot_paths, '{}'::text[]), submission.pricing_status, submission.price_amount_minor, submission.pricing_currency)
  returning id into product_id;
  update public.product_submissions set status = 'approved', reviewed_by = null, reviewed_at = now(), rejection_reason = null where id = _submission_id;
  insert into public.moderation_logs(submission_id, product_id, admin_id, action, reason, details)
    values (_submission_id, product_id, null, 'auto_approved', 'ClamAV scan completed with no detections.', jsonb_build_object('provider', 'clamav'));
  return product_id;
end;
$$;
revoke all on function public.auto_approve_scanned_submission(uuid, text, text, text[]) from public, anon, authenticated;
grant execute on function public.auto_approve_scanned_submission(uuid, text, text, text[]) to service_role;
