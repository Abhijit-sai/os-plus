import type { Order, OrderPayment, PaymentMode } from "@/types/database";

export type InsightOrder = Pick<Order, "id" | "source" | "total_amount" | "amount_paid">;
export type InsightPayment = Pick<OrderPayment, "amount" | "payment_mode_id">;
export type ShopifyInsightOrder = { currency: string; total: string };
export type FinanceRange = "today" | "week" | "mtd" | "ytd" | "custom";

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function financeInsightPeriod(range: FinanceRange, today: string, start?: string, end?: string) {
  if (range === "custom") {
    return validDate(start) && validDate(end) && start <= end ? { start, end } : null;
  }
  if (range === "today") return { start: today, end: today };
  if (range === "mtd") return { start: `${today.slice(0, 7)}-01`, end: today };
  if (range === "ytd") return { start: `${today.slice(0, 4)}-01-01`, end: today };
  const monday = new Date(`${today}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  return { start: monday.toISOString().slice(0, 10), end: today };
}

export function summarizeFinanceInsights({
  orders, payments, modes, shopifyOrders,
}: {
  orders: InsightOrder[];
  payments: InsightPayment[];
  modes: Pick<PaymentMode, "id" | "name">[];
  shopifyOrders: ShopifyInsightOrder[];
}) {
  const modeNames = new Map(modes.map((mode) => [mode.id, mode.name]));
  const paymentMethods = new Map<string | null, { label: string; cents: number; count: number }>();
  let paymentsReceived = 0;
  for (const payment of payments) {
    const cents = Math.round(payment.amount * 100);
    if (cents <= 0) continue;
    const modeId = payment.payment_mode_id;
    const label = modeId ? modeNames.get(modeId) : undefined;
    const key = label ? modeId : null;
    const method = paymentMethods.get(key) ?? { label: label ?? "Unspecified", cents: 0, count: 0 };
    method.cents += cents;
    method.count += 1;
    paymentMethods.set(key, method);
    paymentsReceived += cents;
  }

  const orderValues = new Map<string, { source: Order["source"]; currency: string; total: number; count: number }>();
  function addOrderValue(source: Order["source"], currency: string, amount: number) {
    const key = `${source}:${currency}`;
    const value = orderValues.get(key) ?? { source, currency, total: 0, count: 0 };
    value.total += amount;
    value.count += 1;
    orderValues.set(key, value);
  }

  let collected = 0;
  let balance = 0;
  for (const order of orders) {
    const total = Math.max(0, Math.round(order.total_amount * 100));
    const paid = Math.min(total, Math.max(0, Math.round(order.amount_paid * 100)));
    collected += paid;
    balance += total - paid;
    addOrderValue(order.source, "INR", total / 100);
  }
  for (const order of shopifyOrders) {
    addOrderValue("shopify", order.currency, Number(order.total));
  }

  return {
    paymentMethods: [...paymentMethods.entries()].map(([id, { label, cents, count }]) => ({
      id, label, amount: cents / 100, count,
    })),
    averageOrderValues: [...orderValues.values()].map(({ source, currency, total, count }) => ({
      source, currency, average: total / count, count,
    })),
    paymentsReceived: paymentsReceived / 100,
    paymentCount: [...paymentMethods.values()].reduce((sum, method) => sum + method.count, 0),
    bookedOrders: { count: orders.length, collected: collected / 100, balance: balance / 100 },
  };
}
