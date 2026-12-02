export type WorkerContributionMetric = "contribution" | "hours" | "stages" | "units";

export function normalizeContributionFilterIds(value: string | string[] | undefined) {
  const ids = [...new Set((Array.isArray(value) ? value : [value ?? ""]).flatMap((entry) => entry.split(",")).map((entry) => entry.trim()).filter(Boolean))];
  return ids.includes("__none__") ? ["__none__"] : ids;
}

export type WorkerContributionLog = {
  calculatedContributionAmount: number;
  completedAt: string;
  creditedMinutes: number;
  creditedUnits: number;
  effortMode: "none" | "units" | "hours" | "hybrid";
  itemTypeId: string;
  stageId: string;
  rateConfigured: boolean;
  stageInstanceId: string;
  workgroupId: string | null;
  workerId: string;
};

export type WorkerContributionCategorySummary = {
  completedStages: number;
  contributionAmount: number;
  creditedMinutes: number;
  creditedUnits: number;
  effortMode: WorkerContributionLog["effortMode"];
  itemTypeId: string;
  stageId: string;
  workerCount: number;
};

export function filterWorkerContributionLogs(
  logs: WorkerContributionLog[],
  filters: { itemTypeId?: string; stageId?: string; workerIds?: string[]; workgroupId?: string; itemTypeIds?: string[]; stageIds?: string[]; workgroupIds?: string[] },
) {
  return logs.filter((log) => (!filters.itemTypeId || log.itemTypeId === filters.itemTypeId)
    && (!filters.stageId || log.stageId === filters.stageId)
    && (!filters.workgroupId || log.workgroupId === filters.workgroupId)
    && (!filters.itemTypeIds?.length || filters.itemTypeIds.includes(log.itemTypeId))
    && (!filters.stageIds?.length || filters.stageIds.includes(log.stageId))
    && (!filters.workgroupIds?.length || (log.workgroupId !== null && filters.workgroupIds.includes(log.workgroupId)))
    && (!filters.workerIds?.length || filters.workerIds.includes(log.workerId)));
}

export type WorkerContributionSummary = {
  completedStages: number;
  contributionAmount: number;
  creditedMinutes: number;
  creditedUnits: number;
  pricedAssignments: number;
  totalAssignments: number;
  workerId: string;
};

function rounded(value: number, digits = 2) {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function mondayOfWeek(value: string) {
  const date = new Date(value);
  const dayFromMonday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayFromMonday);
  return date.toISOString().slice(0, 10);
}

export function previousContributionWeek(today = new Date()) {
  const end = new Date(`${mondayOfWeek(today.toISOString())}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 6);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

export function formatContributionPeriod(startDate: string, endDate: string) {
  const formatter = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return formatter.formatRange(new Date(`${startDate}T00:00:00.000Z`), new Date(`${endDate}T00:00:00.000Z`));
}

export function aggregateWorkerContributions(logs: WorkerContributionLog[]) {
  const summaries = new Map<string, WorkerContributionSummary & { stageIds: Set<string> }>();

  for (const log of logs) {
    const summary = summaries.get(log.workerId) ?? {
      completedStages: 0,
      contributionAmount: 0,
      creditedMinutes: 0,
      creditedUnits: 0,
      pricedAssignments: 0,
      stageIds: new Set<string>(),
      totalAssignments: 0,
      workerId: log.workerId,
    };
    summary.contributionAmount = rounded(summary.contributionAmount + log.calculatedContributionAmount);
    summary.creditedMinutes += log.creditedMinutes;
    summary.creditedUnits = rounded(summary.creditedUnits + log.creditedUnits);
    summary.pricedAssignments += log.rateConfigured ? 1 : 0;
    summary.totalAssignments += 1;
    summary.stageIds.add(log.stageInstanceId);
    summaries.set(log.workerId, summary);
  }

  return [...summaries.values()]
    .map(({ stageIds, ...summary }) => ({ ...summary, completedStages: stageIds.size }))
    .sort((first, second) => first.workerId.localeCompare(second.workerId));
}

type ContributionOption = { id: string; name: string };

export function selectWeeklyUnitLeaders({
  logs, itemTypes, stages, workgroups, workers
}: {
  logs: WorkerContributionLog[];
  itemTypes: ContributionOption[];
  stages: ContributionOption[];
  workgroups: ContributionOption[];
  workers: ContributionOption[];
}) {
  const itemTypeNames = new Map(itemTypes.map(({ id, name }) => [id, name]));
  const stageNames = new Map(stages.map(({ id, name }) => [id, name]));
  const workgroupNames = new Map(workgroups.map(({ id, name }) => [id, name]));
  const workerNames = new Map(workers.map(({ id, name }) => [id, name]));
  const scopes = new Map<string, { itemTypeId: string; stageId: string; workgroupId: string; label: string; logs: WorkerContributionLog[] }>();

  for (const log of logs) {
    const itemType = itemTypeNames.get(log.itemTypeId);
    const stage = stageNames.get(log.stageId);
    const workgroup = log.workgroupId && workgroupNames.get(log.workgroupId);
    if (!itemType || !stage || !workgroup || !log.workgroupId || !workerNames.has(log.workerId)) continue;
    const key = JSON.stringify([log.itemTypeId, log.stageId, log.workgroupId]);
    const scope = scopes.get(key) ?? {
      itemTypeId: log.itemTypeId,
      stageId: log.stageId,
      workgroupId: log.workgroupId,
      label: `${stage} · ${itemType} · ${workgroup}`,
      logs: []
    };
    scope.logs.push(log);
    scopes.set(key, scope);
  }

  const eligible = Array.from(scopes.values(), ({ logs: scopeLogs, ...scope }) => ({
    ...scope,
    ranks: aggregateWorkerContributions(scopeLogs)
      .filter((worker) => worker.creditedUnits > 0)
      .map(({ workerId, creditedUnits }) => ({ workerId, name: workerNames.get(workerId) ?? "Worker", creditedUnits }))
      .sort((a, b) => b.creditedUnits - a.creditedUnits || a.name.localeCompare(b.name) || a.workerId.localeCompare(b.workerId))
  })).filter((scope) => scope.ranks.length >= 2);

  // Show one comparable group, preferring the one with the most workers with recorded units.
  eligible.sort((a, b) => b.ranks.length - a.ranks.length || a.label.localeCompare(b.label));
  const selected = eligible[0];
  return selected ? {
    ...selected,
    ranks: selected.ranks.slice(0, 3).map((worker, _index, leaders) => ({
      ...worker,
      rank: leaders.findIndex((entry) => entry.creditedUnits === worker.creditedUnits) + 1
    }))
  } : null;
}

export function aggregateContributionCategories(logs: WorkerContributionLog[]) {
  const summaries = new Map<string, WorkerContributionCategorySummary & { stageIds: Set<string>; workerIds: Set<string> }>();

  for (const log of logs) {
    const key = `${log.itemTypeId}:${log.stageId}:${log.effortMode}`;
    const summary = summaries.get(key) ?? {
      completedStages: 0,
      contributionAmount: 0,
      creditedMinutes: 0,
      creditedUnits: 0,
      effortMode: log.effortMode,
      itemTypeId: log.itemTypeId,
      stageId: log.stageId,
      stageIds: new Set<string>(),
      workerCount: 0,
      workerIds: new Set<string>(),
    };
    summary.contributionAmount = rounded(summary.contributionAmount + log.calculatedContributionAmount);
    summary.creditedMinutes += log.creditedMinutes;
    summary.creditedUnits = rounded(summary.creditedUnits + log.creditedUnits);
    summary.stageIds.add(log.stageInstanceId);
    summary.workerIds.add(log.workerId);
    summaries.set(key, summary);
  }

  return [...summaries.values()].map(({ stageIds, workerIds, ...summary }) => ({
    ...summary,
    completedStages: stageIds.size,
    workerCount: workerIds.size,
  }));
}

function logMetricValue(log: WorkerContributionLog, metric: WorkerContributionMetric) {
  if (metric === "contribution") return log.calculatedContributionAmount;
  if (metric === "hours") return log.creditedMinutes / 60;
  if (metric === "units") return log.creditedUnits;
  return 1;
}

export function buildWeeklyContributionTrend(
  logs: WorkerContributionLog[],
  workerIds: string[],
  metric: WorkerContributionMetric,
) {
  const weeks = new Map<string, { stageKeys: Set<string>; values: Record<string, number> }>();

  for (const log of logs) {
    if (!workerIds.includes(log.workerId)) continue;
    const weekStart = mondayOfWeek(log.completedAt);
    const week = weeks.get(weekStart) ?? {
      stageKeys: new Set<string>(),
      values: Object.fromEntries(workerIds.map((workerId) => [workerId, 0])),
    };
    const stageKey = `${log.workerId}:${log.stageInstanceId}`;
    if (metric !== "stages" || !week.stageKeys.has(stageKey)) {
      week.values[log.workerId] = rounded(week.values[log.workerId] + logMetricValue(log, metric), 6);
    }
    week.stageKeys.add(stageKey);
    weeks.set(weekStart, week);
  }

  return [...weeks.entries()]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([weekStart, week]) => ({ weekStart, values: week.values }));
}
