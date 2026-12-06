begin;

create function public.create_boutique_order(
  p_tenant_id uuid, p_actor_id text, p_request_id uuid, p_request_hash text,
  p_order jsonb, p_items jsonb, p_payment jsonb
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_command constant text := 'CreateBoutiqueOrder';
  v_key text := p_actor_id || ':' || p_request_id::text;
  v_existing public.command_idempotency%rowtype;
  v_order_id uuid;
  v_customer_id uuid := (p_order->>'customer_id')::uuid;
  v_source public.order_source := (p_order->>'source')::public.order_source;
  v_added jsonb;
  v_items jsonb;
  v_result jsonb;
begin
  if not exists (
    select 1 from public.tenant_users u join public.tenants t on t.id = u.tenant_id
    where u.tenant_id = p_tenant_id and u.clerk_user_id = p_actor_id and u.status = 'active'
      and t.status = 'active'
      and u.role in ('owner_admin', 'manager')
  ) then
    raise exception 'CREATE_ORDER_FORBIDDEN' using errcode='P0001';
  end if;
  if p_request_id is null or p_request_hash is null or p_request_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'INVALID_ORDER_REQUEST' using errcode='P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_tenant_id::text || ':' || v_command || ':' || v_key, 0));
  select * into v_existing from public.command_idempotency
    where tenant_id = p_tenant_id and command_type = v_command and idempotency_key = v_key for update;
  if found then
    if v_existing.request_hash <> p_request_hash then
      raise exception 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' using errcode='P0001';
    end if;
    if v_existing.status = 'completed' then
      return v_existing.result_json || jsonb_build_object('replayed', true);
    end if;
    raise exception 'COMMAND_ALREADY_PROCESSING' using errcode='P0001';
  end if;

  if v_source is null or v_source::text not in ('walk_in','shopify_manual','whatsapp','other')
    or (v_source = 'other' and nullif(btrim(p_order->>'source_other'), '') is null) then
    raise exception 'INVALID_ORDER_SOURCE' using errcode='P0001';
  end if;
  if not exists (
    select 1 from public.customers where tenant_id = p_tenant_id and id = v_customer_id and deleted_at is null
  ) then
    raise exception 'ORDER_CUSTOMER_NOT_FOUND' using errcode='P0001';
  end if;

  insert into public.command_idempotency(tenant_id, command_type, idempotency_key, request_hash, status)
    values (p_tenant_id, v_command, v_key, p_request_hash, 'processing');
  insert into public.orders(tenant_id, reference_order_id, source, source_other, customer_id, order_date,
    promised_delivery_date, delivery_type, delivery_address, gst_treatment, gst_rate, notes,
    tracking_token, created_by, updated_by)
  values (p_tenant_id, p_order->>'reference_order_id', v_source, p_order->>'source_other', v_customer_id,
    (p_order->>'order_date')::date, (p_order->>'promised_delivery_date')::date,
    (p_order->>'delivery_type')::public.delivery_type, p_order->>'delivery_address',
    (p_order->>'gst_treatment')::public.gst_treatment, (p_order->>'gst_rate')::numeric, p_order->>'notes',
    p_order->>'tracking_token', p_actor_id, p_actor_id) returning id into v_order_id;

  -- The existing Boutique command validates each tenant-owned reference, starts workflows,
  -- and computes money from the saved items. Both commands run in this transaction.
  v_added := public.add_items_to_existing_order(p_tenant_id, v_order_id, p_items, p_actor_id, 'create:' || v_key);
  v_items := v_added->'added_item_ids';
  if jsonb_array_length(v_items) is distinct from jsonb_array_length(p_items) then
    raise exception 'ORDER_ITEM_RESULT_MISMATCH' using errcode='P0001';
  end if;

  update public.order_items i set catalogue_snapshot = nullif(line.value->'catalogue_snapshot', 'null'::jsonb),
    garment_size = line.value->>'garment_size'
  from jsonb_array_elements(p_items) with ordinality line(value, position)
  join jsonb_array_elements_text(v_items) with ordinality added(id, position) using (position)
  where i.tenant_id = p_tenant_id and i.order_id = v_order_id and i.id = added.id::uuid
    and (line.value->>'garment_size' is not null or line.value->>'catalogue_snapshot' is not null);

  -- Initial garments were created with their order. Keep the workflow history only.
  delete from public.item_history h where h.tenant_id = p_tenant_id and h.event_type = 'item_added_to_existing_order'
    and h.order_item_id in (select id::uuid from jsonb_array_elements_text(v_items) as added(id));

  if p_payment is not null and p_payment <> 'null'::jsonb then
    perform public.record_order_payment(p_tenant_id, v_order_id, (p_payment->>'amount')::numeric,
      (p_payment->>'mode_id')::uuid, (p_payment->>'date')::date, p_payment->>'reference', p_payment->>'notes', p_actor_id);
  end if;

  v_result := jsonb_build_object('order_id', v_order_id, 'item_ids', v_items);
  update public.command_idempotency set status = 'completed', result_json = v_result, completed_at = now()
    where tenant_id = p_tenant_id and command_type = v_command and idempotency_key = v_key;
  return v_result || jsonb_build_object('replayed', false);
end;
$$;

revoke all on function public.create_boutique_order(uuid,text,uuid,text,jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.create_boutique_order(uuid,text,uuid,text,jsonb,jsonb,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
