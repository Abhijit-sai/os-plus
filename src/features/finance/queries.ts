import "server-only";

import { assertPermission } from "@/lib/permissions/roles";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireTenantContext } from "@/lib/tenant/context";
import type { Order } from "@/types/database";

type FinancePageDataOptions = {
  gstEndDate?: string;
  gstIncludeNonGst?: boolean;
  gstStartDate?: string;
  orderReceivablesSearch?: string;
};

type ReceivableOrder = Pick<Order,
  "id" | "order_number" | "reference_order_id" | "customer_id" |
  "amount_paid" | "total_amount" | "payment_status" | "promised_delivery_date"
>;

function normalizeSearch(value: string) {
  return value.toLowerCase().trim().replace(/\s+/g, " ");
}

function normalizeReference(value: string) {
  return value.toLowerCase().replace(/[\s#-]+/g, "");
}

async function readOrderReceivables(
  supabase: ReturnType<typeof createSupabaseServiceRoleClient>,
  tenantId: string,
  recentOrders: ReceivableOrder[],
  search: string,
) {
  const term = normalizeSearch(search);
  const referenceTerm = normalizeReference(term);
  const results = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    let orders: ReceivableOrder[] = recentOrders;
    if (term) {
      const batch = await supabase
        .from("local_operational_orders")
        .select("id, order_number, reference_order_id, customer_id, amount_paid, total_amount, payment_status, promised_delivery_date")
        .eq("tenant_id", tenantId)
        .is("deleted_at", null)
        .gt("total_amount", 0)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (batch.error) throw new Error(`Unable to search order receivables: ${batch.error.message}`);
      orders = batch.data ?? [];
    }

    const balances = orders
      .map((order) => ({ order, outstanding: order.total_amount - order.amount_paid }))
      .filter(({ outstanding }) => outstanding > 0);
    const customerIds = [...new Set(balances.map(({ order }) => order.customer_id))];
    const customers = customerIds.length ? await supabase
      .from("customers")
      .select("id, name")
      .eq("tenant_id", tenantId)
      .in("id", customerIds)
      .is("deleted_at", null) : { data: [], error: null };
    if (customers.error) throw new Error(`Unable to load receivables customers: ${customers.error.message}`);

    const customerById = new Map((customers.data ?? []).map(({ id, name }) => [id, name]));
    for (const balance of balances) {
      const { order } = balance;
      const customerName = customerById.get(order.customer_id)?.trim() || null;
      const matches = !term || normalizeSearch(customerName ?? "").includes(term)
        || [order.order_number, order.reference_order_id].some((reference) =>
          referenceTerm && reference && normalizeReference(reference).includes(referenceTerm));
      if (matches) results.push({ ...balance, customerName });
      if (results.length > pageSize) return { rows: results.slice(0, pageSize), hasMore: true };
    }

    if (!term || orders.length < pageSize) return { rows: results, hasMore: false };
  }
}

export async function getGstReportData({
  endDate,
  includeNonGst = false,
  startDate
}: {
  endDate: string;
  includeNonGst?: boolean;
  startDate: string;
}) {
  const context = await requireTenantContext();
  assertPermission(context.membership.role, "finance:view");

  const supabase = createSupabaseServiceRoleClient();

  let ordersQuery = supabase
      .from("local_operational_orders")
      .select("id, order_number, reference_order_id, customer_id, order_date, subtotal, discount_amount, gst_treatment, gst_rate, taxable_amount, gst_amount, total_amount")
      .eq("tenant_id", context.tenant.id)
      .gte("order_date", startDate)
      .lte("order_date", endDate)
      .is("deleted_at", null)
      .order("order_date", { ascending: true });
  let expensesQuery = supabase
      .from("expenses")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .gte("expense_date", startDate)
      .lte("expense_date", endDate)
      .is("deleted_at", null)
      .order("expense_date", { ascending: true });

  if (!includeNonGst) {
    ordersQuery = ordersQuery.gt("gst_amount", 0);
    expensesQuery = expensesQuery.gt("gst_amount", 0);
  }

  const [orders, expenses] = await Promise.all([ordersQuery, expensesQuery]);

  for (const result of [orders, expenses]) {
    if (result.error) {
      throw new Error(`Unable to load GST report data: ${result.error.message}`);
    }
  }

  const customerIds = Array.from(new Set((orders.data ?? []).map((order) => order.customer_id)));
  const customers = customerIds.length
    ? await supabase
        .from("customers")
        .select("id, name, phone")
        .eq("tenant_id", context.tenant.id)
        .in("id", customerIds)
        .is("deleted_at", null)
    : { data: [], error: null };

  if (customers.error) {
    throw new Error(`Unable to load GST report customers: ${customers.error.message}`);
  }

  return {
    context,
    customers: customers.data ?? [],
    endDate,
    expenses: expenses.data ?? [],
    includeNonGst,
    orders: orders.data ?? [],
    startDate
  };
}

export async function getFinancePageData(options: FinancePageDataOptions = {}) {
  const context = await requireTenantContext();
  assertPermission(context.membership.role, "finance:view");
  assertPermission(context.membership.role, "workers:view");
  assertPermission(context.membership.role, "salary:view");

  const supabase = createSupabaseServiceRoleClient();

  const [expenses, receivablesPayables, expenseCategories, paymentModes, orderPayments, orders, workerLedger, workers, gstReport] = await Promise.all([
    supabase
      .from("expenses")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("expense_date", { ascending: false })
      .limit(30),
    supabase
      .from("receivables_payables")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(30),
    supabase
      .from("expense_categories")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("payment_modes")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("order_payments")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("payment_date", { ascending: false })
      .limit(50),
    supabase
      .from("local_operational_orders")
      .select("id, order_number, reference_order_id, customer_id, order_date, gst_treatment, gst_rate, taxable_amount, gst_amount, total_amount, amount_paid, payment_status, promised_delivery_date")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("worker_ledger")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("transaction_date", { ascending: false }),
    supabase
      .from("workers")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("name"),
    options.gstStartDate && options.gstEndDate
      ? getGstReportData({
          endDate: options.gstEndDate,
          includeNonGst: options.gstIncludeNonGst,
          startDate: options.gstStartDate
        })
      : Promise.resolve(null)
  ]);

  for (const result of [expenses, receivablesPayables, expenseCategories, paymentModes, orderPayments, orders, workerLedger, workers]) {
    if (result.error) {
      throw new Error(`Unable to load finance data: ${result.error.message}`);
    }
  }

  const orderReceivables = options.orderReceivablesSearch === undefined ? null : await readOrderReceivables(
    supabase, context.tenant.id, orders.data ?? [], options.orderReceivablesSearch,
  );

  return {
    context,
    expenses: expenses.data ?? [],
    receivablesPayables: receivablesPayables.data ?? [],
    expenseCategories: expenseCategories.data ?? [],
    paymentModes: paymentModes.data ?? [],
    orderPayments: orderPayments.data ?? [],
    orderReceivables,
    orders: orders.data ?? [],
    salaryPayments: (workerLedger.data ?? []).filter(
      (entry) => entry.transaction_type === "salary_paid" && !entry.reversed_at,
    ),
    workerLedger: workerLedger.data ?? [],
    workers: workers.data ?? [],
    gstReport
  };
}
