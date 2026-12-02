import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { getFinanceInsights } from "@/features/finance/insights-queries";
import type { OrderSource } from "@/types/database";

type Insights = Awaited<ReturnType<typeof getFinanceInsights>>;
type PaymentMeasure = "amount" | "count";

const sources: Record<OrderSource, string> = {
  walk_in: "Walk-in",
  shopify_manual: "Shopify (manual)",
  shopify: "Shopify (imported)",
  whatsapp: "WhatsApp",
  other: "Other",
};
const counts = new Intl.NumberFormat("en-IN");

function money(value: number, currency = "INR") {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(value);
}

function Bar({ fraction, color = "bg-teal-700 dark:bg-teal-500" }: { fraction: number; color?: string }) {
  return (
    <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-muted">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${fraction * 100}%` }} />
    </div>
  );
}

export function FinanceInsights({
  insights, measure, amountHref, countHref, cashflowHref, receivablesHref,
}: {
  insights: Insights;
  measure: PaymentMeasure;
  amountHref: string;
  countHref: string;
  cashflowHref: string;
  receivablesHref: string;
}) {
  const { bookedOrders } = insights;
  const totalByMeasure = measure === "amount" ? insights.paymentsReceived : insights.paymentCount;
  const sortedMethods = [...insights.paymentMethods].sort((a, b) => b[measure] - a[measure] || a.label.localeCompare(b.label));
  const currencies = [...new Set(insights.averageOrderValues.map((order) => order.currency))].sort(
    (a, b) => Number(b === "INR") - Number(a === "INR") || a.localeCompare(b),
  );
  const bookedTotal = bookedOrders.collected + bookedOrders.balance;
  const collectedShare = bookedTotal ? bookedOrders.collected / bookedTotal : 0;

  return (
    <div className="space-y-5">
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Card aria-labelledby="payment-methods-heading">
          <CardHeader>
            <CardTitle id="payment-methods-heading">Payment methods</CardTitle>
            <CardDescription>Payments recorded against orders in OS PLUS during this period.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <nav aria-label="Payment method measure" className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant={measure === "amount" ? "default" : "outline"}>
                <Link href={amountHref} aria-current={measure === "amount" ? "true" : undefined}>Amount received</Link>
              </Button>
              <Button asChild size="sm" variant={measure === "count" ? "default" : "outline"}>
                <Link href={countHref} aria-current={measure === "count" ? "true" : undefined}>Payment count</Link>
              </Button>
            </nav>
            {sortedMethods.length ? (
              <ul aria-label="Payment method distribution" className="space-y-3">
                {sortedMethods.map((method) => (
                  <li key={method.id ?? "unspecified"} className="space-y-1.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                      <span className="font-medium [overflow-wrap:anywhere]">{method.label}</span>
                      <span className="tabular-nums">
                        {measure === "amount" ? money(method.amount) : counts.format(method.count)}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {counts.format(Math.round(method[measure] / totalByMeasure * 100))}%
                        </span>
                      </span>
                    </div>
                    <Bar fraction={method[measure] / totalByMeasure} />
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No order payments recorded in this period.</p>}
            <Link href={cashflowHref} className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4">Open cashflow</Link>
          </CardContent>
        </Card>

        <Card aria-labelledby="order-values-heading">
          <CardHeader>
            <CardTitle id="order-values-heading">Average order value by source</CardTitle>
            <CardDescription>Order value divided by the number of orders placed in this period.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {currencies.map((currency) => {
              const rows = insights.averageOrderValues.filter((order) => order.currency === currency)
                .sort((a, b) => b.average - a.average || sources[a.source].localeCompare(sources[b.source]));
              const maximum = Math.max(0, ...rows.map((row) => row.average)) || 1;
              return (
                <div key={currency} className="space-y-2">
                  <h4 className="text-xs font-medium text-muted-foreground">{currency}</h4>
                  <ul aria-label={`Average order values in ${currency}`} className="space-y-3">
                    {rows.map((row) => (
                      <li key={row.source} className="space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
                          <span className="font-medium">
                            {sources[row.source]} <span className="text-xs font-normal text-muted-foreground">· {counts.format(row.count)} {row.count === 1 ? "order" : "orders"}</span>
                          </span>
                          <span className="tabular-nums">{money(row.average, currency)}</span>
                        </div>
                        <Bar fraction={row.average / maximum} color={row.source === "shopify" ? "bg-indigo-600 dark:bg-indigo-400" : undefined} />
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {!currencies.length && <p className="text-sm text-muted-foreground">No eligible orders in this period.</p>}
            {currencies.length > 1 && <p className="text-xs text-muted-foreground">Each currency has its own scale.</p>}
            {insights.shopifyCoverage === "available" && insights.missingShopifyTotals > 0 && (
              <p className="text-xs text-muted-foreground">Verified totals are unavailable for {counts.format(insights.missingShopifyTotals)} imported Shopify {insights.missingShopifyTotals === 1 ? "order" : "orders"} in this period.</p>
            )}
            {insights.shopifyCoverage === "unavailable" && <p className="text-xs text-muted-foreground">The Shopify comparison is currently unavailable. Local order averages are shown.</p>}
            {insights.shopifyCoverage === "hidden" && <p className="text-xs text-muted-foreground">Imported Shopify values require commercial order access.</p>}
            {insights.canViewOrders && <Link href="/orders" className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4">Open orders</Link>}
          </CardContent>
        </Card>
      </div>

      <Card aria-labelledby="collections-heading">
        <CardHeader>
          <CardTitle id="collections-heading">Collections and outstanding</CardTitle>
          <CardDescription>Current balances for local orders placed in this period. Shopify-managed payments and manual receivables are tracked separately.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <p className="text-sm font-medium">{counts.format(bookedOrders.count)} {bookedOrders.count === 1 ? "order" : "orders"} booked · {money(bookedTotal)}</p>
            {bookedTotal > 0 && (
              <div aria-hidden="true" className="flex h-3 overflow-hidden rounded-full bg-amber-400 dark:bg-amber-500">
                <div className="h-full bg-teal-700 dark:bg-teal-500" style={{ width: `${collectedShare * 100}%` }} />
              </div>
            )}
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden="true" className="size-2 rounded-sm bg-teal-700 dark:bg-teal-500" />Collected to date</dt>
                <dd className="pl-4 font-semibold tabular-nums">{money(bookedOrders.collected)}</dd>
              </div>
              <div>
                <dt className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden="true" className="size-2 rounded-sm bg-amber-400 dark:bg-amber-500" />Still outstanding</dt>
                <dd className="pl-4 font-semibold tabular-nums">{money(bookedOrders.balance)}</dd>
              </div>
            </dl>
            <Link href={receivablesHref} className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4">Open receivables</Link>
          </div>
          <div className="space-y-1 border-t pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
            <p className="text-sm font-medium">Payments received in this period</p>
            <p className="text-xl font-semibold tabular-nums">{money(insights.paymentsReceived)}</p>
            <p className="text-sm text-muted-foreground">{counts.format(insights.paymentCount)} {insights.paymentCount === 1 ? "payment" : "payments"} by receipt date, across all order dates.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
