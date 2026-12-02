import { MultiSelectFilter } from "@/components/ui/multi-select-filter";
import Link from "next/link";

import { WorkerLineChart, type WorkerChartPoint } from "@/components/dashboard/analytics-charts";
import { CommandBar } from "@/components/layout/command-bar";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  aggregateContributionCategories,
  aggregateWorkerContributions,
  buildWeeklyContributionTrend,
  filterWorkerContributionLogs,
  formatContributionPeriod,
  normalizeContributionFilterIds as normalizeWorkers,
  previousContributionWeek,
  type WorkerContributionMetric,
} from "@/features/dashboard/worker-contributions";
import { getWorkerContributionReportData } from "@/features/dashboard/queries";

type RangeKey = "last_week" | "8w" | "30d" | "mtd" | "ytd" | "custom";
type SortKey = "highest" | "lowest" | "name";
type ReportSearchParams = {
  end?: string;
  itemType?: string | string[];
  metric?: string;
  range?: string;
  sort?: string;
  stage?: string | string[];
  start?: string;
  workers?: string | string[];
  workgroup?: string | string[];
};

const rangeOptions: Array<{ label: string; value: RangeKey }> = [
  { label: "Last week", value: "last_week" },
  { label: "8 weeks", value: "8w" }, { label: "30 days", value: "30d" },
  { label: "Month to date", value: "mtd" }, { label: "Year to date", value: "ytd" },
  { label: "Custom", value: "custom" },
];

const allMetricOptions: Array<{ label: string; value: WorkerContributionMetric }> = [
  { label: "Contribution value", value: "contribution" },
  { label: "Credited units", value: "units" },
  { label: "Credited hours", value: "hours" },
  { label: "Completed stages", value: "stages" },
];

function toIsoDate(date: Date) { return date.toISOString().slice(0, 10); }
function addDays(date: Date, days: number) { const next = new Date(date); next.setUTCDate(next.getUTCDate() + days); return next; }
function startOfToday() { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())); }
function getRangeBounds(range: RangeKey, start?: string, end?: string) {
  const today = startOfToday();
  if (range === "last_week") {
    const dates = previousContributionWeek(today);
    return { start: new Date(`${dates.startDate}T00:00:00.000Z`), end: new Date(`${dates.endDate}T00:00:00.000Z`) };
  }
  if (range === "8w") return { end: today, start: addDays(today, -55) };
  if (range === "30d") return { end: today, start: addDays(today, -29) };
  if (range === "mtd") return { end: today, start: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) };
  if (range === "ytd") return { end: today, start: new Date(Date.UTC(today.getUTCFullYear(), 0, 1)) };
  if (range === "custom" && start && end) {
    const customStart = new Date(`${start}T00:00:00.000Z`); const customEnd = new Date(`${end}T00:00:00.000Z`);
    if (Number.isFinite(customStart.getTime()) && Number.isFinite(customEnd.getTime()) && customStart <= customEnd) return { end: customEnd, start: customStart };
  }
  return { end: today, start: addDays(today, -55) };
}
function metricValue(summary: ReturnType<typeof aggregateWorkerContributions>[number], metric: WorkerContributionMetric) {
  if (metric === "contribution") return summary.contributionAmount;
  if (metric === "units") return summary.creditedUnits;
  if (metric === "hours") return summary.creditedMinutes / 60;
  return summary.completedStages;
}
function formatMoney(value: number) { return new Intl.NumberFormat("en-IN", { currency: "INR", maximumFractionDigits: 2, style: "currency" }).format(value); }
const unitsFormat = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
function formatMetric(value: number, metric: WorkerContributionMetric) {
  if (metric === "contribution") return formatMoney(value);
  if (metric === "hours") return `${value.toFixed(1)}h`;
  if (metric === "units") return unitsFormat.format(value);
  return String(value);
}

const metricDescriptions: Record<WorkerContributionMetric, string> = {
  contribution: "Recorded contribution value from completed work.",
  hours: "Time credited to each worker on completed stages.",
  stages: "Distinct completed stages credited to each worker.",
  units: "Units credited to each worker on completed stages."
};

function ComparisonBar({ value, maximum }: { value: number; maximum: number }) {
  if (maximum <= 0) return null;

  return (
    <span className="block h-2 min-w-12 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
      <span className="block h-full rounded-full bg-teal-700 dark:bg-teal-400" style={{ width: `${Math.max(0, value) / maximum * 100}%` }} />
    </span>
  );
}
function formatWeek(value: string) { return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short" }).format(new Date(`${value}T00:00:00.000Z`)); }
function effortLabel(mode: "none" | "units" | "hours" | "hybrid") {
  return mode === "none" ? "Assignment only" : mode === "units" ? "Credited units" : mode === "hours" ? "Credited hours" : "Units and hours";
}
function buildWorkersHref(args: {
  basePath: string; end?: string; itemType?: string | string[]; metric: WorkerContributionMetric; range: RangeKey;
  sort: SortKey; stage?: string | string[]; start?: string; workers: string[]; workgroup?: string | string[];
}) {
  const params = new URLSearchParams({ metric: args.metric, range: args.range, sort: args.sort });
  if (args.workers.length) params.set("workers", args.workers.join(","));
  if (args.itemType) params.set("itemType", normalizeWorkers(args.itemType).join(","));
  if (args.stage) params.set("stage", normalizeWorkers(args.stage).join(","));
  if (args.workgroup) params.set("workgroup", normalizeWorkers(args.workgroup).join(","));
  if (args.range === "custom") { if (args.start) params.set("start", args.start); if (args.end) params.set("end", args.end); }
  return `${args.basePath}?${params.toString()}`;
}

export async function WorkerContributionsReportPage({ backHref, backLabel, basePath, searchParams }: {
  backHref: string; backLabel: string; basePath: string; searchParams?: Promise<ReportSearchParams>;
}) {
  const resolved = await searchParams;
  const activeRange = rangeOptions.some((option) => option.value === resolved?.range) ? resolved?.range as RangeKey : "8w";
  const range = getRangeBounds(activeRange, resolved?.start, resolved?.end);
  const startDate = toIsoDate(range.start); const endDate = toIsoDate(range.end);
  const data = await getWorkerContributionReportData({ endDate, startDate });
  const activeSort: SortKey = ["highest", "lowest", "name"].includes(resolved?.sort ?? "") ? resolved?.sort as SortKey : "highest";
  const workerById = new Map(data.workers.map((worker) => [worker.id, worker]));
  const itemTypeById = new Map(data.itemTypes.map((itemType) => [itemType.id, itemType]));
  const stageById = new Map(data.stages.map((stage) => [stage.id, stage]));
  const selectedItemType = normalizeWorkers(resolved?.itemType);
  const selectedStage = normalizeWorkers(resolved?.stage);
  const selectedWorkgroup = normalizeWorkers(resolved?.workgroup);
  const requestedWorkerIds = normalizeWorkers(resolved?.workers);
  const validRequestedWorkerIds = requestedWorkerIds.filter((workerId) => workerById.has(workerId));
  const invalid = (ids: string[], options: { id: string }[]) => ids.some((id) => id !== "__none__" && !options.some((entry) => entry.id === id));
  const hasInvalidFilter = invalid(selectedItemType, data.itemTypes) || invalid(selectedStage, data.stages)
    || invalid(selectedWorkgroup, data.workgroups) || invalid(requestedWorkerIds, data.workers);
  const filteredLogs = hasInvalidFilter ? [] : filterWorkerContributionLogs(data.logs, {
    itemTypeIds: selectedItemType,
    stageIds: selectedStage,
    workerIds: requestedWorkerIds,
    workgroupIds: selectedWorkgroup,
  });
  const availableModes = new Set(filteredLogs.map((log) => log.effortMode));
  const metricOptions = allMetricOptions.filter((option) => {
    if (option.value === "contribution") return data.canViewContributionAmounts && [...availableModes].some((mode) => mode !== "none");
    if (option.value === "units") return availableModes.has("units") || availableModes.has("hybrid");
    if (option.value === "hours") return availableModes.has("hours") || availableModes.has("hybrid");
    return true;
  });
  const defaultMetric: WorkerContributionMetric = metricOptions.find((option) => option.value === (data.canViewContributionAmounts ? "contribution" : "units"))?.value
    ?? metricOptions.find((option) => option.value === "hours")?.value
    ?? "stages";
  const activeMetric = metricOptions.some((option) => option.value === resolved?.metric) ? resolved?.metric as WorkerContributionMetric : defaultMetric;
  const summaries = aggregateWorkerContributions(filteredLogs);
  const rankedSummaries = [...summaries].sort((first, second) => {
    if (activeSort === "name") return (workerById.get(first.workerId)?.name ?? "").localeCompare(workerById.get(second.workerId)?.name ?? "");
    const delta = metricValue(second, activeMetric) - metricValue(first, activeMetric);
    return (activeSort === "lowest" ? -delta : delta) || (workerById.get(first.workerId)?.name ?? "").localeCompare(workerById.get(second.workerId)?.name ?? "");
  });
  const selectedWorkerIds = validRequestedWorkerIds.length ? validRequestedWorkerIds : rankedSummaries.slice(0, 5).map((summary) => summary.workerId);
  const trendWorkerIds = selectedWorkerIds.slice(0, 5);
  const weeklyTrend = buildWeeklyContributionTrend(filteredLogs, trendWorkerIds, activeMetric);
  const weeklyChartData: WorkerChartPoint[] = weeklyTrend.map((point) => ({ label: formatWeek(point.weekStart), ...Object.fromEntries(trendWorkerIds.map((workerId) => [workerId, point.values[workerId] ?? 0])) }));
  const categorySummaries = aggregateContributionCategories(filteredLogs).sort((first, second) =>
    (itemTypeById.get(first.itemTypeId)?.name ?? "").localeCompare(itemTypeById.get(second.itemTypeId)?.name ?? "")
    || (stageById.get(first.stageId)?.name ?? "").localeCompare(stageById.get(second.stageId)?.name ?? ""));
  const totalContribution = summaries.reduce((sum, entry) => sum + entry.contributionAmount, 0);
  const totalUnits = summaries.reduce((sum, entry) => sum + entry.creditedUnits, 0);
  const totalMinutes = summaries.reduce((sum, entry) => sum + entry.creditedMinutes, 0);
  const totalStages = new Set(filteredLogs.map((log) => log.stageInstanceId)).size;
  const rateApplicableLogs = filteredLogs.filter((log) => log.effortMode !== "none");
  const pricedAssignments = rateApplicableLogs.filter((log) => log.rateConfigured).length;
  const configurationCoverage = rateApplicableLogs.length ? Math.round((pricedAssignments / rateApplicableLogs.length) * 100) : 100;
  const currentMetricLabel = metricOptions.find((option) => option.value === activeMetric)?.label ?? "Credited units";
  const largestValue = rankedSummaries.reduce((largest, summary) => Math.max(largest, metricValue(summary, activeMetric)), 0);
  const showsUnits = availableModes.has("units") || availableModes.has("hybrid");
  const showsHours = availableModes.has("hours") || availableModes.has("hybrid");
  const hrefArgs = { basePath, end: resolved?.end, itemType: selectedItemType, metric: activeMetric, range: activeRange, sort: activeSort, stage: selectedStage, start: resolved?.start, workers: requestedWorkerIds, workgroup: selectedWorkgroup };

  return <div className="space-y-5">
    <PageHeader title="Worker Contributions" description={data.canViewContributionAmounts
      ? "Compare completed work by item category, stage, worker, units, hours, and contribution value."
      : "Compare completed work by item category, stage, worker, units, and hours."}
      actions={<Button asChild variant="outline"><Link href={backHref}>{backLabel}</Link></Button>} />

    <CommandBar className="justify-between">
      <div className="flex flex-wrap items-center gap-2">{rangeOptions.map((option) => <Button asChild key={option.value} size="sm" variant={activeRange === option.value ? "default" : "outline"}><Link href={buildWorkersHref({ ...hrefArgs, range: option.value })}>{option.label}</Link></Button>)}</div>
      <p className="text-sm font-medium">{formatContributionPeriod(startDate, endDate)}</p>
    </CommandBar>

    <form key={JSON.stringify(resolved)} action={basePath} className="space-y-3 rounded-xl border bg-background p-4">
      <input name="range" type="hidden" value="custom" /><input name="metric" type="hidden" value={activeMetric} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MultiSelectFilter label="Item categories" name="itemType" options={data.itemTypes} selected={selectedItemType} />
        <MultiSelectFilter label="Work stages" name="stage" options={data.stages} selected={selectedStage} />
        <MultiSelectFilter label="Workgroups" name="workgroup" options={data.workgroups} selected={selectedWorkgroup} />
        <MultiSelectFilter label="Workers" name="workers" options={data.workers.map((worker) => ({ id: worker.id, name: worker.name + (worker.status !== "active" ? " (inactive)" : "") }))} selected={requestedWorkerIds} />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2 border-t pt-2">
        <details className="min-w-0 flex-1 basis-36" open={activeRange === "custom" && !resolved?.start && !resolved?.end || undefined}>
          <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">Custom dates and sort</summary>
          <div className="grid gap-3 pt-1 sm:grid-cols-2 xl:grid-cols-3">
            <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">From<Input defaultValue={startDate} name="start" type="date" required /></label>
            <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">To<Input defaultValue={endDate} name="end" type="date" required /></label>
            <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">Sort workers<select className="h-10 rounded-md border bg-background px-3 text-sm text-foreground" defaultValue={activeSort} name="sort"><option value="highest">Highest first</option><option value="lowest">Lowest first</option><option value="name">Name</option></select></label>
          </div>
        </details>
        <div className="flex items-center gap-2"><Button type="submit">Apply filters</Button><Button asChild variant="ghost"><Link href={basePath}>Reset</Link></Button></div>
      </div>
    </form>
    {hasInvalidFilter ? <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">One or more filters are invalid or unavailable for this business. No contribution data is shown.</div> : null}

    <Card aria-labelledby="worker-comparison">
      <CardHeader className="gap-3 space-y-0">
        <div>
          <CardTitle id="worker-comparison">Worker comparison</CardTitle>
          <CardDescription className="mt-1">{metricDescriptions[activeMetric]}</CardDescription>
        </div>
        <nav aria-label="Contribution metric" className="flex flex-wrap gap-2">
          {metricOptions.map((option) => (
            <Button asChild key={option.value} className={activeMetric === option.value ? "min-h-10 bg-teal-700 text-white hover:bg-teal-800" : "min-h-10"} size="sm" variant={activeMetric === option.value ? "default" : "outline"}>
              <Link href={buildWorkersHref({ ...hrefArgs, metric: option.value })} aria-current={activeMetric === option.value ? "true" : undefined}>{option.label}</Link>
            </Button>
          ))}
        </nav>
      </CardHeader>
      <CardContent className="p-0">
        {rankedSummaries.length ? <>
          <div className="divide-y border-t md:hidden">
            {rankedSummaries.map((summary, index) => {
              const value = metricValue(summary, activeMetric);
              return (
                <div className="space-y-2 p-4" key={summary.workerId}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 font-medium [overflow-wrap:anywhere]">{index + 1}. {workerById.get(summary.workerId)?.name ?? "Unknown worker"}</p>
                    <p className="shrink-0 font-semibold tabular-nums">{formatMetric(value, activeMetric)}</p>
                  </div>
                  <ComparisonBar value={value} maximum={largestValue} />
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    {activeMetric !== "units" && showsUnits && <span>{unitsFormat.format(summary.creditedUnits)} units</span>}
                    {activeMetric !== "hours" && showsHours && <span>{(summary.creditedMinutes / 60).toFixed(1)}h</span>}
                    {activeMetric !== "stages" && <span>{summary.completedStages} stages</span>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="border-y bg-muted/30 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3">Rank</th>
                  <th scope="col" className="px-4 py-3">Worker</th>
                  <th scope="col" className="w-[42%] px-4 py-3">{currentMetricLabel}</th>
                  {activeMetric !== "units" && showsUnits && <th scope="col" className="px-4 py-3">Units</th>}
                  {activeMetric !== "hours" && showsHours && <th scope="col" className="px-4 py-3">Hours</th>}
                  {activeMetric !== "stages" && <th scope="col" className="px-4 py-3">Stages</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {rankedSummaries.map((summary, index) => {
                  const value = metricValue(summary, activeMetric);
                  return (
                    <tr key={summary.workerId}>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">{index + 1}</td>
                      <th scope="row" className="px-4 py-3 text-left font-medium [overflow-wrap:anywhere]">{workerById.get(summary.workerId)?.name ?? "Unknown worker"}</th>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <ComparisonBar value={value} maximum={largestValue} />
                          <span className="ml-auto font-semibold tabular-nums">{formatMetric(value, activeMetric)}</span>
                        </div>
                      </td>
                      {activeMetric !== "units" && showsUnits && <td className="px-4 py-3 tabular-nums">{unitsFormat.format(summary.creditedUnits)}</td>}
                      {activeMetric !== "hours" && showsHours && <td className="px-4 py-3 tabular-nums">{(summary.creditedMinutes / 60).toFixed(1)}h</td>}
                      {activeMetric !== "stages" && <td className="px-4 py-3 tabular-nums">{summary.completedStages}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t bg-muted/30 px-4 py-3 text-sm font-medium">
            {activeMetric === "units" && `${unitsFormat.format(totalUnits)} credited units · `}
            {rankedSummaries.length} {rankedSummaries.length === 1 ? "worker" : "workers"} with completed work
          </p>
        </> : <p className="border-t p-4 text-sm text-muted-foreground">No completed worker contributions in this range.</p>}
      </CardContent>
    </Card>

    <div aria-label="Report totals" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-background xl:grid-cols-5">
      {data.canViewContributionAmounts && availableModes.size && [...availableModes].some((mode) => mode !== "none") ? <div className="p-4"><p className="text-xs text-muted-foreground">Contribution value</p><p className="mt-1 font-semibold">{formatMoney(totalContribution)}</p></div> : null}
      {showsUnits ? <div className="border-t p-4 sm:border-l sm:border-t-0"><p className="text-xs text-muted-foreground">Credited units</p><p className="mt-1 font-semibold">{unitsFormat.format(totalUnits)}</p></div> : null}
      {showsHours ? <div className="border-t p-4 xl:border-l xl:border-t-0"><p className="text-xs text-muted-foreground">Credited hours</p><p className="mt-1 font-semibold">{(totalMinutes / 60).toFixed(1)}h</p></div> : null}
      <div className="border-t p-4 sm:border-l xl:border-t-0"><p className="text-xs text-muted-foreground">Completed stages</p><p className="mt-1 font-semibold">{totalStages}</p></div>
      {data.canViewContributionAmounts && rateApplicableLogs.length ? <div className="border-t p-4 sm:border-l xl:border-t-0"><p className="text-xs text-muted-foreground">Rate coverage</p><p className="mt-1 font-semibold">{configurationCoverage}%</p><p className="mt-1 text-xs text-muted-foreground">{pricedAssignments}/{rateApplicableLogs.length} rate-applicable assignments</p></div> : null}
    </div>

    <section className="overflow-hidden rounded-xl border bg-background" aria-labelledby="category-overview">
      <div className="p-4"><h3 id="category-overview" className="font-semibold">By item category</h3><p className="mt-1 text-sm text-muted-foreground">Open a category for its stages. Choose a stage to compare its workers.</p></div>
      {[...new Set(categorySummaries.map((summary) => summary.itemTypeId))].map((itemTypeId) => {
        const rows = categorySummaries.filter((summary) => summary.itemTypeId === itemTypeId);
        return <details key={itemTypeId} className="group border-t" open={selectedItemType.length === 1}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40">
            <span className="font-medium">{itemTypeById.get(itemTypeId)?.name ?? "Unknown category"}</span>
            <span className="flex items-center gap-4 text-sm text-muted-foreground">{rows.length} stage groups<span className="transition-transform group-open:rotate-90" aria-hidden="true">›</span></span>
          </summary>
          <div className="divide-y border-t bg-muted/10 px-4">
            {rows.map((summary) => <div key={`${summary.stageId}:${summary.effortMode}`} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div><Link className="inline-flex min-h-10 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline" href={buildWorkersHref({ ...hrefArgs, itemType: [itemTypeId], stage: [summary.stageId] })}>{stageById.get(summary.stageId)?.name ?? "Unknown stage"}<span aria-hidden="true">↗</span></Link><p className="text-xs text-muted-foreground">{effortLabel(summary.effortMode)} · {summary.workerCount} workers · {summary.completedStages} completions</p></div>
              <div className="flex flex-wrap items-center gap-4 text-sm tabular-nums">
                {summary.effortMode === "units" || summary.effortMode === "hybrid" ? <span>{unitsFormat.format(summary.creditedUnits)} units</span> : null}
                {summary.effortMode === "hours" || summary.effortMode === "hybrid" ? <span>{(summary.creditedMinutes / 60).toFixed(1)}h</span> : null}
                {data.canViewContributionAmounts && summary.effortMode !== "none" ? <span className="font-medium">{formatMoney(summary.contributionAmount)}</span> : null}
              </div>
            </div>)}
          </div>
        </details>;
      })}
      {!categorySummaries.length ? <p className="px-4 pb-4 text-sm text-muted-foreground">No completed work matches these filters. Try a wider date range or select more workers.</p> : null}
    </section>

    <Card><CardHeader><CardTitle>Weekly worker trend</CardTitle><CardDescription>{currentMetricLabel} by completion week for up to five workers matching the report filters.</CardDescription></CardHeader><CardContent><WorkerLineChart data={weeklyChartData} valueKind={activeMetric === "contribution" ? "money" : activeMetric === "hours" ? "hours" : activeMetric === "units" ? "units" : "count"} workers={trendWorkerIds.map((workerId) => ({ key: workerId, label: workerById.get(workerId)?.name ?? "Unknown worker" }))} /></CardContent></Card>
  </div>;
}

export default async function DashboardWorkersPage(props: { searchParams?: Promise<ReportSearchParams> }) {
  return WorkerContributionsReportPage({ backHref: "/dashboard?tab=workers", backLabel: "Back to dashboard", basePath: "/dashboard/workers", searchParams: props.searchParams });
}
