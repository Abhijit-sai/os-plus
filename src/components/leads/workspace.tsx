import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { replyState } from "@/features/leads/editor-state";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CommandBar } from "@/components/layout/command-bar";
import type { LeadView } from "@/features/leads/pii";
export const fieldClass =
  "min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm";
export const linkClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export function LeadNavigation({ current, reports = false }: {
  current: "enquiries" | "contacts" | "performance";
  reports?: boolean;
}) {
  const links = [
    { id: "enquiries", href: "/leads", label: "Enquiries" },
    { id: "contacts", href: "/leads/contacts", label: "Contacts" },
    ...(reports ? [{ id: "performance", href: "/leads/performance", label: "Performance" }] : []),
  ];
  return (
    <CommandBar>
      <nav aria-label="Enquiry workspace" className="flex flex-wrap gap-2">
        {links.map((link) => (
          <Button key={link.id} asChild variant={current === link.id ? "default" : "ghost"}>
            <Link href={link.href} aria-current={current === link.id ? "page" : undefined}>{link.label}</Link>
          </Button>
        ))}
      </nav>
    </CommandBar>
  );
}
export function duration(seconds: number | null) {
  if (seconds === null) return "No reply yet";
  if (seconds < 60) return "Less than a minute";
  if (seconds < 3600) return Math.floor(seconds / 60) + " min";
  if (seconds < 86400) return Math.floor(seconds / 3600) + " hr";
  return Math.floor(seconds / 86400) + " days";
}
export function money(amount: number | null, currency: string) {
  return amount === null
    ? "Value not estimated"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency,
        maximumFractionDigits: 0,
      }).format(amount);
}
export function Stage({ value }: { value: string }) {
  return (
    <Badge className="capitalize" variant={value === "won" ? "success" : "neutral"}>
      {value.replaceAll("_", " ")}
    </Badge>
  );
}
const customerDate = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
});

export function LeadRows({ items, owners = [] }: {
  items: LeadView[];
  owners?: { id: string; name: string }[];
}) {
  const ownerById = new Map(owners.map(({ id, name }) => [id, name]));
  return (
    <ul className="divide-y">
      {items.map((lead) => {
        const waiting = replyState(lead) === "waiting";
        const owner = lead.ownerId ? ownerById.get(lead.ownerId) ?? "Assigned" : "Unassigned";
        return (
        <li key={lead.id}>
          <Link
            href={"/leads/" + lead.id}
            className="group grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-md px-4 py-3.5 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[minmax(0,1fr)_minmax(10rem,auto)_auto]"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold [overflow-wrap:anywhere] group-hover:underline">
                  {lead.name}
                </span>
                <Stage value={lead.stage} />
                {lead.hot ? (
                  <Badge variant="neutral">High interest</Badge>
                ) : null}
                {lead.handoff ? (
                  <Badge variant="warning">Needs a person</Badge>
                ) : null}
              </div>
              <p className="text-xs capitalize text-muted-foreground">
                {lead.reference} · {lead.channel} · {lead.kind}
              </p>
              {"gist" in lead && lead.gist ? (
                <p className="line-clamp-2 break-words text-sm">{lead.gist}</p>
              ) : null}
            </div>
            <div className="col-start-1 sm:col-start-2 sm:row-start-1 sm:text-right">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm sm:justify-end">
                {waiting ? <Badge variant="warning">{replyLabel(lead)}</Badge> : <span>{replyLabel(lead)}</span>}
                <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{owner}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{money(lead.estimatedValue, lead.currency)}</p>
              <time
                className="block text-xs text-muted-foreground"
                dateTime={lead.lastCustomerAt}
              >
                Last customer message {customerDate.format(new Date(lead.lastCustomerAt))} UTC
              </time>
            </div>
            <ArrowRight aria-hidden="true" className="col-start-2 row-start-1 mt-1 size-4 shrink-0 text-muted-foreground sm:col-start-3" />
          </Link>
        </li>
        );
      })}
    </ul>
  );
}
export function Metric({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-xl font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-2xl">{value}</CardContent>
    </Card>
  );
}

export function replyLabel(lead: LeadView) {
  const state = replyState(lead);
  return state === "waiting"
    ? "Waiting " + duration(lead.waitingSeconds)
    : state === "closed_unanswered"
      ? "Closed · no reply recorded"
      : state === "closed"
        ? "Closed"
        : "Reply received";
}
