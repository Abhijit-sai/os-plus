import "server-only";

import { assertPermission, hasPermission } from "@/lib/permissions/roles";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireTenantContext } from "@/lib/tenant/context";
import { shopifyCommercialReadScope, shopifyCommercialSummarySchema } from "@/features/orders/shopify-commercial";
import { getShopifyOperationalSummaries } from "@/features/orders/shopify-operational";
import { summarizeFinanceInsights, type ShopifyInsightOrder } from "./insights";

type Db = ReturnType<typeof createSupabaseServiceRoleClient>;
type Context = Awaited<ReturnType<typeof requireTenantContext>>;
type Period = { start: string; end: string };
type ShopifyCoverage = "hidden" | "available" | "unavailable";

async function readAll<T>(read: (first: number, last: number) => PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>) {
  const pageSize = 500;
  const rows: T[] = [];
  for (let first = 0; ; first += pageSize) {
    const page = await read(first, first + pageSize - 1);
    if (page.error) throw new Error(`Unable to load finance insights: ${page.error.message}`);
    const batch = page.data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) return rows;
  }
}

async function readShopifyValues(db: Db, context: Context, period: Period): Promise<{
  coverage: ShopifyCoverage;
  values: ShopifyInsightOrder[];
  missing: number;
}> {
  const scope = await shopifyCommercialReadScope(context.tenant.id, context.membership.role, context.membership.clerk_user_id);
  if (!scope) return { coverage: "hidden", values: [], missing: 0 };

  const orderIds = new Set<string>();
  const pageSize = 100;
  // The commercial RPC applies its offset before date filters and caps offsets at 10,000.
  for (let offset = 0; offset <= 10_000; offset += pageSize) {
    const { data, error } = await db.rpc("list_shopify_commercial_orders", {
      ...scope, p_source: "shopify", p_limit: pageSize, p_offset: offset,
    }).select("id, order_date, order_status");
    if (error) throw new Error("Unable to read Shopify order values");

    for (const order of data ?? []) {
      if (order.order_status !== "cancelled" && order.order_date >= period.start && order.order_date <= period.end) {
        orderIds.add(order.id);
      }
    }
    if (!data || data.length < pageSize) break;
    if (offset === 10_000) return { coverage: "unavailable", values: [], missing: 0 };
  }

  const ids = [...orderIds];
  const values: ShopifyInsightOrder[] = [];
  let missing = 0;
  for (let index = 0; index < ids.length; index += 50) {
    const batch = ids.slice(index, index + 50);
    const [holds, summaries] = await Promise.all([
      getShopifyOperationalSummaries(db, context.tenant.id, batch),
      db.rpc("read_shopify_commercial_summaries", { ...scope, p_order_ids: batch }),
    ]);
    if (summaries.error) throw new Error("Unable to verify Shopify order totals");

    const cancelled = new Set(holds.filter((row) => row.reasons.includes("SOURCE_CANCELLED")).map((row) => row.orderId));
    const details = new Map(shopifyCommercialSummarySchema.parse(summaries.data).map((row) => [row.orderId, row]));
    for (const id of batch) {
      if (cancelled.has(id)) continue;
      const order = details.get(id);
      if (order && Number(order.total) >= 0) values.push({ currency: order.currency, total: order.total });
      else missing += 1;
    }
  }
  return { coverage: "available", values, missing };
}

export async function getFinanceInsights(period: Period) {
  const context = await requireTenantContext();
  assertPermission(context.membership.role, "finance:view");
  const tenant = context.tenant.id;
  const db = createSupabaseServiceRoleClient();
  const [orders, payments, modes, shopify] = await Promise.all([
    readAll((first, last) => db.from("local_operational_orders")
      .select("id, source, total_amount, amount_paid")
      .eq("tenant_id", tenant).is("deleted_at", null).neq("order_status", "cancelled")
      .gte("order_date", period.start).lte("order_date", period.end)
      .order("order_date").order("id").range(first, last)),
    readAll((first, last) => db.from("order_payments")
      .select("order_id, amount, payment_mode_id")
      .eq("tenant_id", tenant).is("deleted_at", null)
      .gte("payment_date", period.start).lte("payment_date", period.end)
      .order("payment_date").order("id").range(first, last)),
    readAll((first, last) => db.from("payment_modes")
      .select("id, name").eq("tenant_id", tenant).order("id").range(first, last)),
    readShopifyValues(db, context, period).catch(() => ({
      coverage: "unavailable" as const, values: [], missing: 0,
    })),
  ]);

  const localOrderIds = new Set(orders.map((order) => order.id));
  // Payments in the period can belong to older or cancelled local orders.
  const extraIds = [...new Set(payments.map((payment) => payment.order_id))]
    .filter((id) => !localOrderIds.has(id));
  for (let index = 0; index < extraIds.length; index += 100) {
    const { data, error } = await db.from("local_operational_orders")
      .select("id").eq("tenant_id", tenant).is("deleted_at", null)
      .in("id", extraIds.slice(index, index + 100));
    if (error) throw new Error(`Unable to reconcile order payments: ${error.message}`);
    for (const order of data ?? []) localOrderIds.add(order.id);
  }

  return {
    ...summarizeFinanceInsights({ orders, payments: payments.filter((payment) => localOrderIds.has(payment.order_id)), modes, shopifyOrders: shopify.values }),
    shopifyCoverage: shopify.coverage,
    missingShopifyTotals: shopify.missing,
    canViewOrders: hasPermission(context.membership.role, "orders:view"),
  };
}
