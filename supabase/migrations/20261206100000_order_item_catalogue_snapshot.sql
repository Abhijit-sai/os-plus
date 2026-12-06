alter table public.order_items
  add column if not exists catalogue_snapshot jsonb
  check (catalogue_snapshot is null or jsonb_typeof(catalogue_snapshot) = 'object');

comment on column public.order_items.catalogue_snapshot is
  'Verified read-only Shopify variant reference captured at manual order creation. Does not reserve inventory.';

notify pgrst, 'reload schema';
