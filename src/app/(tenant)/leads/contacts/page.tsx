import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import { z } from "zod";
import { getContacts } from "@/features/leads/queries";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  LeadNavigation,
  Metric,
  fieldClass,
  linkClass,
} from "@/components/leads/workspace";
export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  let data: Awaited<ReturnType<typeof getContacts>>;
  try {
    data = await getContacts(await searchParams);
  } catch (error) {
    if (error instanceof z.ZodError)
      return (
        <div className="space-y-4">
          <PageHeader title="Check your contact filters" />
          <Link className={linkClass} href="/leads/contacts">
            Clear filters
          </Link>
        </div>
      );
    throw error;
  }
  const pageLink = (page: number) =>
    "/leads/contacts?" +
    new URLSearchParams(
      Object.entries({ ...data.filters, page })
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)]),
    );
  return (
    <div className="space-y-6">
      <PageHeader
        title="Contacts"
        description="People behind your enquiries. Review identities before linking or combining records."
      />
      <LeadNavigation current="contacts" reports={data.permissions.reports} />
      <section
        className="grid grid-cols-2 gap-3"
        aria-label="Contact counters"
      >
        <Metric label="Matching contacts" value={data.total} />
        <Metric label="Linked to customers" value={data.linked} />
      </section>
      {!data.permissions.pii ? (
        <p className="rounded-md border p-3 text-sm">
          Contact details are hidden by your business settings.
        </p>
      ) : null}
      <Card aria-labelledby="contacts-heading">
        <CardHeader className="space-y-3">
          <CardTitle id="contacts-heading">Contact records</CardTitle>
          <form action="/leads/contacts" key={pageLink(1)} className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,0.5fr)_auto]">
            {data.permissions.pii ? (
              <label className="grid gap-1 text-sm">
                Name or verified phone
                <input
                  className={fieldClass}
                  type="search"
                  name="q"
                  defaultValue={data.filters.q}
                  maxLength={100}
                />
              </label>
            ) : null}
            <div className="grid gap-1 text-sm">
              <label htmlFor="contact-segment">Segment</label>
              <select
                id="contact-segment"
                className={fieldClass}
                name="segment"
                defaultValue={data.filters.segment || ""}
              >
                <option value="">Active contacts</option>
                <option value="linked">Linked customers</option>
                <option value="unlinked">Not linked yet</option>
                <option value="merged">Merged records</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className="gap-2">
                <Search aria-hidden="true" className="size-4" />
                {data.permissions.pii ? "Search" : "Apply filter"}
              </Button>
              {data.filters.q || data.filters.segment ? (
                <Button asChild variant="ghost"><Link href="/leads/contacts">Clear</Link></Button>
              ) : null}
            </div>
          </form>
        </CardHeader>
        <CardContent className="border-t p-0">
          <ul className="divide-y">
            {data.items.map((c) => (
              <li key={c.id}>
                <Link
                  className="group grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 rounded-md px-4 py-3.5 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[minmax(0,1fr)_auto_auto]"
                  href={"/leads/contacts/" + c.id}
                >
                  <div className="min-w-0">
                    <p className="font-semibold [overflow-wrap:anywhere] group-hover:underline">{c.name}</p>
                    {data.permissions.pii ? (
                      <p className="break-words text-sm text-muted-foreground">
                        {c.identities.find((i) => i.kind === "phone" && i.verified)?.value ||
                          "No verified phone on file"}
                      </p>
                    ) : null}
                  </div>
                  <div className="col-start-1 text-sm sm:col-start-2 sm:row-start-1 sm:text-right">
                    <Badge variant={c.linked && !c.merged ? "success" : "neutral"}>
                      {c.merged
                        ? "Merged record"
                        : c.linked
                          ? "Linked customer"
                          : "Not linked"}
                    </Badge>
                    <time
                      className="mt-1 block text-xs text-muted-foreground"
                      dateTime={c.lastSeenAt}
                    >
                      Last seen{" "}
                      {new Date(c.lastSeenAt).toLocaleDateString("en-IN", {
                        timeZone: "UTC",
                      })}
                    </time>
                  </div>
                  <ArrowRight aria-hidden="true" className="col-start-2 row-start-1 mt-1 size-4 text-muted-foreground sm:col-start-3" />
                </Link>
              </li>
            ))}
          </ul>
          {!data.items.length ? (
            <p className="p-4 text-sm text-muted-foreground">
              {data.filters.q || data.filters.segment ? "No matching contacts. Try a different search or clear your filters." : "Contacts appear when customers message a connected inbox."}
            </p>
          ) : null}
          <nav
            className="flex flex-wrap items-center gap-3 border-t p-4"
            aria-label="Contact pages"
          >
            {data.page > 1 ? (
              <Link className={linkClass} href={pageLink(data.page - 1)}>
                Previous
              </Link>
            ) : null}
            <span className="text-sm">
              Page {data.page} of {Math.max(1, Math.ceil(data.total / 50))}
            </span>
            {data.page * 50 < data.total ? (
              <Link className={linkClass} href={pageLink(data.page + 1)}>
                Next
              </Link>
            ) : null}
          </nav>
        </CardContent>
      </Card>
    </div>
  );
}
