-- Keep historical payment tables and records intact while disabling new paid listings.
-- Softish has no Cashfree-authorized seller-owned merchant connection at this time.

create or replace function public.reject_unavailable_paid_product()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.pricing_status = 'paid' then
    raise exception 'Paid listings are disabled until Softish has a provider-authorized seller-owned payment integration'
      using errcode = '55000';
  end if;
  return new;
end;
$$;

drop trigger if exists products_require_authorized_paid_checkout on public.products;
create trigger products_require_authorized_paid_checkout
  before insert or update of pricing_status on public.products
  for each row execute function public.reject_unavailable_paid_product();

revoke all on function public.reject_unavailable_paid_product() from public, anon, authenticated;
