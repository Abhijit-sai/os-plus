import Link from "next/link";
import { ArrowUpRight, ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { z } from "zod";
import { getLeadInbox } from "@/features/leads/queries";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  LeadNavigation,
  LeadRows,
  Metric,
  fieldClass,
  linkClass,
  money,
} from "@/components/leads/workspace";
import type { LeadFilters } from "@/features/leads/read-schemas";
const queueViews = [
  { value: undefined, label: "All enquiries" },
  { value: "needs_look", label: "Needs attention" },
  { value: "waiting", label: "Waiting for a reply" },
  { value: "hot", label: "High interest" },
  { value: "unassigned", label: "Unassigned" },
  { value: "handoff", label: "Needs a person" },
] as const;

const scopeFields = [
  { key: "brands", name: "brandId", label: "Brand" },
  { key: "branches", name: "locationId", label: "Branch" },
  { key: "channels", name: "channelId", label: "Channel" },
  { key: "owners", name: "ownerId", label: "Owner" },
] as const;

function href(filters: LeadFilters, page: number) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filters, page }))
    if (value !== undefined) params.set(key, String(value));
  return "/leads?" + params;
}
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let data: Awaited<ReturnType<typeof getLeadInbox>>;
  try {
    data = await getLeadInbox(await searchParams);
  } catch (error) {
    if (error instanceof z.ZodError)
      return (
        <div className="space-y-4">
          <PageHeader
            title="Check your enquiry filters"
            description="Choose a valid stage, business filter or page."
          />
          <Link className={linkClass} href="/leads">
            Clear filters
          </Link>
        </div>
      );
    throw error;
  }
  const { filters, options, counters } = data;
  const scopeCount = scopeFields.filter(({ name }) => filters[name]).length;
  const hasFilters = Boolean(filters.q || filters.stage || filters.state || scopeCount);
  const clearHref = href({ page: 1, contactId: filters.contactId }, 1);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Enquiries"
        description="Prioritise conversations, keep an owner and follow each enquiry through to a customer."
        actions={
          data.permissions.manage ? (
            <Button asChild>
              <Link href="/chat" target="_blank" rel="noopener noreferrer">
                Open Chats <ArrowUpRight aria-hidden="true" className="ml-1.5 size-4" />
              </Link>
            </Button>
          ) : undefined
        }
      />
      <LeadNavigation current="enquiries" reports={data.permissions.reports} />
      {!data.permissions.pii ? (
        <p className="rounded-md border p-3 text-sm">
          Read-only access. Contact details and conversation text are hidden by
          your business settings.
        </p>
      ) : null}
      <section
        aria-label="Enquiry counters"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <Metric label="Open enquiries" value={counters.open} />
        <Metric
          label="Awaiting first reply"
          value={counters.awaitingFirstReply}
        />
        <Metric label="High interest" value={counters.hot} />
        <Metric
          label="Open pipeline"
          value={
            data.pipeline.length
              ? data.pipeline.map((p) => (
                  <p key={p.currency}>{money(p.amount, p.currency)}</p>
                ))
              : "Not estimated"
          }
        />
      </section>
      <Card aria-labelledby="enquiries-heading">
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle id="enquiries-heading">{data.total} {data.total === 1 ? "enquiry" : "enquiries"}</CardTitle>
            {filters.contactId ? (
              <Link className="text-sm font-medium underline underline-offset-4" href={"/leads/contacts/" + filters.contactId}>Back to contact</Link>
            ) : null}
          </div>
          <nav aria-label="Enquiry priority" className="flex flex-wrap gap-2">
            {queueViews.map((view) => (
              <Button asChild key={view.label} size="sm" variant={filters.state === view.value ? "default" : "outline"}>
                <Link href={href({ ...filters, state: view.value }, 1)} aria-current={filters.state === view.value ? "true" : undefined}>
                  {view.label}
                </Link>
              </Button>
            ))}
          </nav>
          <form action="/leads" key={href(filters, 1)} className="space-y-3 border-t pt-3">
            {filters.state ? <input type="hidden" name="state" value={filters.state} /> : null}
            {filters.contactId ? <input type="hidden" name="contactId" value={filters.contactId} /> : null}
            <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,0.45fr)_auto]">
              <label className="grid gap-1 text-sm">
                Search {data.permissions.pii ? "name or reference" : "reference"}
                <input type="search" className={fieldClass} name="q" maxLength={100} defaultValue={filters.q} />
              </label>
              <div className="grid gap-1 text-sm">
                <label htmlFor="enquiries-stage">Stage</label>
                <select id="enquiries-stage" className={fieldClass} name="stage" defaultValue={filters.stage || ""}>
                  <option value="">All stages</option>
                  {["new", "engaged", "booked", "in_progress", "won", "lost"].map((stage) => (
                    <option key={stage} value={stage}>{stage.replaceAll("_", " ")}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" className="gap-2">
                  <Search aria-hidden="true" className="size-4" />
                  Apply filters
                </Button>
                {hasFilters ? <Button asChild variant="ghost"><Link href={clearHref}>Clear</Link></Button> : null}
              </div>
            </div>
            <details className="group" open={scopeCount > 0 ? true : undefined}>
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
                <SlidersHorizontal aria-hidden="true" className="size-4" /> More filters
                {scopeCount > 0 ? <Badge variant="neutral">{scopeCount} applied</Badge> : null}
                <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground group-open:rotate-180" />
              </summary>
              <div className="grid gap-3 pt-1 sm:grid-cols-2 lg:grid-cols-4">
                {scopeFields.map(({ key, name, label }) => (
                  <div key={key} className="grid gap-1 text-sm">
                    <label htmlFor={`enquiries-${name}`}>{label}</label>
                    <select id={`enquiries-${name}`} className={fieldClass} name={name} defaultValue={filters[name] ?? ""}>
                      <option value="">All {key}</option>
                      {options[key].map((option) => (
                        <option key={option.id} value={option.id}>{option.name || "Unnamed"}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </details>
          </form>
        </CardHeader>
        <CardContent className="border-t p-0">
          {data.items.length ? (
            <LeadRows items={data.items} owners={options.owners} />
          ) : (
            <div className="space-y-2 px-4 py-8">
              <h3 className="font-medium">
                {data.total
                  ? "No enquiries on this page"
                  : hasFilters ? "No matching enquiries" : "No enquiries yet"}
              </h3>
              <p className="text-sm text-muted-foreground">
                {hasFilters ? "Try a different search or clear your filters." : "New enquiries appear when customers message a connected inbox."}
              </p>
            </div>
          )}
          <nav
            aria-label="Enquiry pages"
            className="flex flex-wrap items-center gap-3 border-t p-4"
          >
            {filters.page > 1 ? (
              <Link
                className={linkClass}
                href={href(filters, filters.page - 1)}
              >
                Previous
              </Link>
            ) : null}
            <span className="text-sm">
              Page {filters.page} of {Math.max(1, Math.ceil(data.total / 50))}
            </span>
            {filters.page * 50 < data.total ? (
              <Link
                className={linkClass}
                href={href(filters, filters.page + 1)}
              >
                Next
              </Link>
            ) : null}
          </nav>
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        Counters reflect the selected filters. Unknown values remain
        unestimated; currencies are shown separately. Times are UTC.
      </p>
    </div>
  );
}
