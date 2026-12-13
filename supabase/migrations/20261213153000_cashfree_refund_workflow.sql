-- Full-order seller-authorized refunds only. Cashfree remains the payment processor;
-- Softish does not hold or issue refund funds.
create unique index if not exists payment_refunds_one_open_or_completed_per_order
  on public.payment_refunds(order_id)
  where status in ('requested', 'pending', 'processed');

create or replace function public.request_cashfree_refund(
  _refund_id uuid,
  _order_id uuid,
  _buyer_id uuid,
  _reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  local_order public.payment_orders%rowtype;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Trusted payment backend required' using errcode = '42501';
  end if;
  select * into local_order from public.payment_orders where id = _order_id for update;
  if not found or local_order.buyer_id <> _buyer_id then raise exception 'Order not found' using errcode = 'P0002'; end if;
  if local_order.status not in ('paid', 'partially_refunded') then raise exception 'Only captured orders can be refunded' using errcode = '23514'; end if;
  if length(trim(_reason)) not between 5 and 1000 then raise exception 'A refund reason is required' using errcode = '23514'; end if;
  if exists (select 1 from public.payment_refunds where order_id = _order_id and status in ('requested', 'pending', 'processed')) then
    raise exception 'A refund has already been requested or completed for this order' using errcode = '23505';
  end if;
  insert into public.payment_refunds(id, order_id, requester_id, publisher_id, amount_minor, currency, reason)
    values (_refund_id, local_order.id, local_order.buyer_id, local_order.publisher_id, local_order.amount_minor, local_order.currency, trim(_reason));
  insert into public.payment_audit_logs(order_id, actor_id, action, details)
    values (local_order.id, _buyer_id, 'refund_requested', jsonb_build_object('amount_minor', local_order.amount_minor));
  return _refund_id;
end;
$$;
revoke all on function public.request_cashfree_refund(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_cashfree_refund(uuid, uuid, uuid, text) to service_role;
