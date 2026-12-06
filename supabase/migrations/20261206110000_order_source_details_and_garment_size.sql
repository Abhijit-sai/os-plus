begin;

alter table public.orders add column if not exists source_other text
  check (source_other is null or (source = 'other' and char_length(btrim(source_other)) between 1 and 120));

alter table public.order_items add column if not exists garment_size text
  check (garment_size in ('S', 'M', 'L', 'XL', '2XL', '3XL'));

create or replace view public.local_operational_orders with (security_invoker=true) as
  select o.* from public.orders o where o.source<>'shopify' and o.financial_management='local'
    and o.order_status<>'draft' and o.customer_id is not null and o.delivery_type is not null;

create or replace view public.operational_orders with (security_invoker=true) as
  select o.* from public.orders o where (o.source<>'shopify' and o.financial_management='local' and o.order_status<>'draft')
    or (o.source='shopify' and o.financial_management='external_shopify' and o.order_status<>'draft' and o.customer_id is not null
      and exists(select 1 from public.shopify_source_orders s join public.shopify_releases r on r.tenant_id=s.tenant_id and r.source_order_id=s.id where s.tenant_id=o.tenant_id and s.order_id=o.id));

notify pgrst, 'reload schema';
commit;
