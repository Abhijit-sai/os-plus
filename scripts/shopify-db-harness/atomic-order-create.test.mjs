import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('atomic order creation rolls back on failure, starts each item, and replays the original order and receipt', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const directory = new URL('../../supabase/migrations/', import.meta.url);
  const tenant = 'b1000000-0000-4000-8000-000000000001';
  const otherTenant = 'b1000000-0000-4000-8000-000000000002';
  const customer = 'b1000000-0000-4000-8000-000000000003';
  const foreignCustomer = 'b1000000-0000-4000-8000-000000000004';
  const garment = 'b1000000-0000-4000-8000-000000000005';
  const workflow = 'b1000000-0000-4000-8000-000000000006';
  const stage = 'b1000000-0000-4000-8000-000000000007';
  const request = 'b1000000-0000-4000-8000-000000000008';
  const actor = 'fixture-manager';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key,name text not null,public boolean not null default false,
        file_size_limit bigint,allowed_mime_types text[]);`);
    for (const file of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()) {
      if (file === '20261014131000_shopify_handover_guards.sql') {
        // The optional handover module is installed independently of these migrations.
        await db.exec(`create table order_handovers(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references tenants(id),order_id uuid not null references orders(id),handover_number text not null,handover_type delivery_type not null,handed_over_at timestamptz not null,balance_acknowledged boolean not null,recipient_name text,status text not null default 'active',internal_notes text,deleted_at timestamptz);
          create table order_handover_items(id uuid primary key default gen_random_uuid(),tenant_id uuid not null references tenants(id),order_id uuid not null references orders(id),handover_id uuid not null references order_handovers(id),order_item_id uuid not null references order_items(id),quantity numeric not null default 1,pre_handover_item_status item_status,deleted_at timestamptz);`);
      }
      await db.exec(await readFile(new URL(file, directory), 'utf8'));
    }
    await db.exec(`insert into tenants(id,name,slug,store_name) values ('${tenant}','Fake','fake-boutique','Fake'), ('${otherTenant}','Other','other-boutique','Other');
      insert into tenant_users(tenant_id,clerk_user_id,role,status,email) values ('${tenant}','${actor}','manager','active','manager@example.invalid'), ('${tenant}','fixture-viewer','viewer','active','viewer@example.invalid');
      insert into customers(id,tenant_id,name) values ('${customer}','${tenant}','Fixture Customer'), ('${foreignCustomer}','${otherTenant}','Foreign Fixture');
      insert into item_types(id,tenant_id,name) values ('${garment}','${tenant}','Fixture shirt');
      insert into workflows(id,tenant_id,name,item_type_id) values ('${workflow}','${tenant}','Fixture Workflow','${garment}');
      insert into stage_master(id,tenant_id,name) values ('${stage}','${tenant}','Fixture stage');
      insert into workflow_stages(tenant_id,workflow_id,stage_master_id,sequence_number) values ('${tenant}','${workflow}','${stage}',1);`);

    const order = { source: 'other', source_other: 'Fictional pop-up', customer_id: customer, order_date: '2026-12-06',
      delivery_type: 'store_pickup', gst_treatment: 'taxable_exclusive', gst_rate: 18, tracking_token: 'fictional-atomic-order' };
    const shirt = { name: 'Fixture shirt', item_type_id: garment, workflow_id: workflow,
      quantity: 2, unit_price: 100, discount_amount: 20, garment_size: 'XL', catalogue_snapshot: { sku: 'FIXTURE-XL' } };
    const payment = { amount: 100, date: '2026-12-06', reference: 'Fixture receipt' };
    const save = async ({ payload = order, items = [shirt, { ...shirt, name: 'Second fixture' }], receipt = payment,
      user = actor, hash = 'a'.repeat(64) } = {}) => (await db.query(
      'select public.create_boutique_order($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb) as result',
      [tenant, user, request, hash, JSON.stringify(payload), JSON.stringify(items), JSON.stringify(receipt)],
    )).rows[0].result;
    const counts = async () => (await db.query(`select (select count(*)::int from orders) as orders,
      (select count(*)::int from order_items) as items, (select count(*)::int from item_workflow_instances) as workflows,
      (select count(*)::int from item_stage_instances) as stages, (select count(*)::int from order_payments) as payments,
      (select count(*)::int from command_idempotency) as commands`)).rows[0];
    const blank = { orders: 0, items: 0, workflows: 0, stages: 0, payments: 0, commands: 0 };
    await assert.rejects(() => save({ user: 'fixture-viewer' }), /CREATE_ORDER_FORBIDDEN/);
    await assert.rejects(() => save({ payload: { ...order, customer_id: foreignCustomer } }), /ORDER_CUSTOMER_NOT_FOUND/);
    await assert.rejects(() => save({ items: [shirt, { ...shirt, workflow_id: foreignCustomer }] }), /WORKFLOW_NOT_FOUND/);
    await assert.rejects(() => save({ receipt: { ...payment, amount: 999 } }), /PAYMENT_EXCEEDS_ORDER_TOTAL/);
    assert.deepEqual(await counts(), blank);

    const saved = await save();
    assert.equal(saved.replayed, false);
    const recovered = await save({ payload: { ...order, tracking_token: 'retry-uses-a-new-generated-token' } });
    assert.deepEqual(recovered, { ...saved, replayed: true });
    await assert.rejects(() => save({ hash: 'b'.repeat(64) }), /IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST/);
    assert.deepEqual(await counts(), { orders: 1, items: 2, workflows: 2, stages: 2, payments: 1, commands: 2 });
    const totals = (await db.query('select total_amount,amount_paid,payment_status,source_other from orders where id=$1', [saved.order_id])).rows[0];
    assert.deepEqual(totals, { total_amount: '424.80', amount_paid: '100.00', payment_status: 'partially_paid', source_other: 'Fictional pop-up' });
    const items = (await db.query(`select garment_size, catalogue_snapshot->>'sku' as sku from order_items order by name`)).rows;
    assert.deepEqual(items, Array(2).fill({ garment_size: 'XL', sku: 'FIXTURE-XL' }));
    const history = (await db.query('select event_type from item_history order by event_type')).rows;
    assert.deepEqual(history, Array(2).fill({ event_type: 'workflow_assigned' }));
  } finally {
    await db.close();
  }
});
