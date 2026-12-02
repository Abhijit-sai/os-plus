import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getWorkerContributionReportData } from "@/features/dashboard/queries";
import { formatContributionPeriod, previousContributionWeek, selectWeeklyUnitLeaders } from "@/features/dashboard/worker-contributions";

export async function WeeklyWorkerLeaderboard() {
  const week = previousContributionWeek();
  const period = formatContributionPeriod(week.startDate, week.endDate);
  let leaders: ReturnType<typeof selectWeeklyUnitLeaders> = null;
  let unavailable = false;
  try {
    leaders = selectWeeklyUnitLeaders(await getWorkerContributionReportData(week));
  } catch {
    unavailable = true;
  }

  const params = new URLSearchParams({
    range: "custom", start: week.startDate, end: week.endDate, metric: "units", sort: "highest",
  });
  if (leaders) {
    params.set("itemType", leaders.itemTypeId);
    params.set("stage", leaders.stageId);
    params.set("workgroup", leaders.workgroupId);
  } else {
    params.set("range", "last_week");
    params.delete("metric");
    params.delete("start");
    params.delete("end");
  }
  const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

  return (
    <Card aria-labelledby="weekly-worker-leaderboard">
      <CardHeader>
        <CardTitle id="weekly-worker-leaderboard" className="text-base">Weekly leaderboard</CardTitle>
        {leaders && <p className="text-sm font-medium text-teal-800 dark:text-teal-300 [overflow-wrap:anywhere]">{leaders.label}</p>}
        <CardDescription>{period}{leaders && " · Credited units"}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {leaders ? (
          <ol className="divide-y border-y">
            {leaders.ranks.map((worker) => (
              <li key={worker.workerId} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-2 py-2.5 text-sm">
                <span className="tabular-nums text-muted-foreground">{worker.rank}.</span>
                <span className="font-medium [overflow-wrap:anywhere]">{worker.name}</span>
                <span className="tabular-nums">{number.format(worker.creditedUnits)} units</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted-foreground">
            {unavailable ? "Weekly contributions are temporarily unavailable." : "A ranking needs two workers with credited units in the same garment type, stage, and workgroup."}
          </p>
        )}
        <Link href={`/dashboard/workers?${params}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-teal-800 underline-offset-4 hover:underline dark:text-teal-300">
          View worker contributions <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      </CardContent>
    </Card>
  );
}
