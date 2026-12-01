import Link from "next/link";
import { ArrowUpRight, CalendarDays, CheckCircle2, ChevronDown, UserRound } from "lucide-react";

import {
  initializeItemWorkflowAction,
} from "@/features/production/actions";
import { StageContributionEditor } from "@/components/production/stage-contribution-editor";
import { StatusBadge } from "@/components/design-system/status-badge";
import { ItemTypeIcon } from "@/components/item-types/item-type-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangeWorkflowDialog, CorrectStageDialog } from "@/components/production/workflow-action-dialogs";
import type { ShopifyOperationalSummary } from "@/features/orders/shopify-operational";
import type {
  ItemHistory,
  ItemStageInstance,
  ItemStageContributionCorrection,
  ItemStageWorkLog,
  ItemTypeStageContributionRule,
  ItemType,
  ItemTypeStandardSize,
  Json,
  Order,
  OrderItem,
  StageMaster,
  StageWorkgroup,
  Worker,
  WorkerWorkgroup,
  Workgroup,
  Workflow,
  WorkflowStage,
  ItemWorkflowInstance,
  CustomerMeasurement
} from "@/types/database";

function jsonObject(value: Json) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function stringValue(value: Json | undefined) {
  return typeof value === "string" ? value : null;
}

function formatDateTime(value: string | null) {
  if (!value) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatStatus(value: string | null) {
  return value ? value.replaceAll("_", " ") : "not set";
}

function getMeasurementEntries(measurementData: Json) {
  if (!measurementData || Array.isArray(measurementData) || typeof measurementData !== "object") {
    return [];
  }

  return Object.entries(measurementData).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

function describeHistoryEvent(
  event: ItemHistory,
  stageInstanceById: Map<string, { stage_master_id: string; sequence_number: number }>,
  stageById: Map<string, { name: string }>,
  workerById: Map<string, { name: string }>
) {
  const data = jsonObject(event.new_value_json);
  const oldData = jsonObject(event.old_value_json);
  const stageInstanceId = stringValue(data.stage_instance_id);
  const nextStageInstanceId = stringValue(data.next_stage_instance_id);
  const workerId = stringValue(data.worker_id);
  const workflowId = stringValue(data.workflow_id);
  const stageInstance = stageInstanceId ? stageInstanceById.get(stageInstanceId) : null;
  const nextStageInstance = nextStageInstanceId ? stageInstanceById.get(nextStageInstanceId) : null;
  const stageName = stageInstance ? stageById.get(stageInstance.stage_master_id)?.name : null;
  const nextStageName = nextStageInstance ? stageById.get(nextStageInstance.stage_master_id)?.name : null;
  const workerName = workerId ? workerById.get(workerId)?.name : null;

  if (event.event_type === "workflow_assigned") {
    return {
      title: "Workflow initialized",
      detail: workflowId ? "Workflow instance created for this item." : "Workflow instance created."
    };
  }

  if (event.event_type === "stage_started") {
    return {
      title: `${stageName ?? "Stage"} started`,
      detail: workerName ? `Assigned to ${workerName}.` : "Stage work started."
    };
  }

  if (event.event_type === "stage_completed") {
    return {
      title: `${stageName ?? "Stage"} completed`,
      detail: nextStageName ? `Next stage is ready: ${nextStageName}.` : "Workflow completed for this item."
    };
  }

  if (event.event_type === "stage_corrected") {
    const oldStatus = stringValue(oldData.status);
    const newStatus = stringValue(data.status);
    const oldWorkerId = stringValue(oldData.active_worker_id);
    const newWorkerId = stringValue(data.worker_id);
    const oldStartedAt = stringValue(oldData.started_at);
    const newStartedAt = stringValue(data.started_at);
    const oldCompletedAt = stringValue(oldData.completed_at);
    const newCompletedAt = stringValue(data.completed_at);
    const changes = [];

    if (oldStatus !== newStatus) {
      changes.push(`status ${formatStatus(oldStatus)} to ${formatStatus(newStatus)}`);
    }

    if (oldWorkerId !== newWorkerId && newWorkerId) {
      changes.push(`worker ${workerById.get(newWorkerId)?.name ?? "updated"}`);
    }

    if (oldStartedAt !== newStartedAt && newStartedAt) {
      changes.push(`started ${formatDateTime(newStartedAt)}`);
    }

    if (oldCompletedAt !== newCompletedAt && newCompletedAt) {
      changes.push(`completed ${formatDateTime(newCompletedAt)}`);
    }

    return {
      title: `${stageName ?? "Stage"} corrected`,
      detail: changes.length ? `Changed ${changes.join("; ")}.` : "Stage record was corrected."
    };
  }

  return {
    title: event.event_type.replaceAll("_", " "),
    detail: "Workflow event recorded."
  };
}

function StageDot({ status }: { status: string }) {
  if (status === "completed") {
    return <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Completed" />;
  }

  return <span className={`mt-1 h-3 w-3 rounded-full ${status === "in_progress" ? "bg-primary" : status === "ready_to_start" ? "bg-amber-500" : status === "blocked" ? "bg-destructive" : "bg-muted-foreground/30"}`} />;
}

function HistoryTimeline({
  history,
  stageInstanceById,
  stageById,
  workerById
}: {
  history: ItemHistory[];
  stageInstanceById: Map<string, { stage_master_id: string; sequence_number: number }>;
  stageById: Map<string, { name: string }>;
  workerById: Map<string, { name: string }>;
}) {
  return (
    <div className="space-y-0">
      {history.map((event) => {
        const description = describeHistoryEvent(event, stageInstanceById, stageById, workerById);

        return (
          <div key={event.id} className="grid grid-cols-[96px_24px_1fr] gap-3 text-sm">
            <div className="py-3 text-right text-xs text-muted-foreground">
              {new Intl.DateTimeFormat("en-IN", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit"
              }).format(new Date(event.created_at))}
            </div>
            <div className="relative flex justify-center">
              <span className="absolute bottom-0 top-0 w-px bg-border" />
              <span className="relative mt-4 h-3 w-3 rounded-full border bg-background ring-4 ring-background" />
            </div>
            <div className="border-b py-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium">{description.title}</p>
                <StatusBadge value={event.event_type} />
              </div>
              <p className="mt-1 text-muted-foreground">{description.detail}</p>
              {event.notes ? <p className="mt-1 text-muted-foreground">{event.notes}</p> : null}
            </div>
          </div>
        );
      })}
      {!history.length ? <p className="text-sm text-muted-foreground">No history yet.</p> : null}
    </div>
  );
}

export function ItemWorkflowPanel({
  item,
  order,
  workflow,
  workflows,
  itemType,
  workflowInstance,
  stageInstances,
  workflowStages,
  stages,
  workers,
  workerWorkgroups,
  stageWorkgroups,
  workgroups,
  workLogs,
  contributionRules,
  contributionCorrections,
  canManageProduction,
  canCorrectCompletedContributions,
  canViewContributionAmounts,
  history,
  linkedMeasurement,
  linkedStandardSize,
  shopifySummary = null,
  variant = "page"
}: {
  item: OrderItem;
  order: Pick<Order, "source" | "order_number" | "reference_order_id"> | null;
  workflow: Workflow | null;
  workflows: Workflow[];
  itemType: ItemType | null;
  workflowInstance: ItemWorkflowInstance | null;
  stageInstances: ItemStageInstance[];
  workflowStages: WorkflowStage[];
  stages: StageMaster[];
  workers: Worker[];
  workerWorkgroups: WorkerWorkgroup[];
  stageWorkgroups: StageWorkgroup[];
  workgroups: Workgroup[];
  workLogs: ItemStageWorkLog[];
  contributionRules: ItemTypeStageContributionRule[];
  contributionCorrections: Array<Pick<ItemStageContributionCorrection, "created_at" | "id" | "order_item_id" | "reason" | "stage_instance_id">>;
  canManageProduction: boolean;
  canCorrectCompletedContributions: boolean;
  canViewContributionAmounts: boolean;
  history: ItemHistory[];
  linkedMeasurement?: CustomerMeasurement | null;
  linkedStandardSize?: ItemTypeStandardSize | null;
  shopifySummary?: ShopifyOperationalSummary | null;
  variant?: "page" | "pane";
}) {
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const workerById = new Map(workers.map((worker) => [worker.id, worker]));
  const stageInstanceById = new Map(stageInstances.map((stageInstance) => [stageInstance.id, stageInstance]));
  const workgroupById = new Map(workgroups.map((workgroup) => [workgroup.id, workgroup]));
  const activeLogsByStageId = new Map(workLogs.filter((log) => log.status === "in_progress").map((log) => [log.stage_instance_id, log]));
  const workflowStageById = new Map(workflowStages.map((workflowStage) => [workflowStage.id, workflowStage]));
  const contributionRuleByStageId = new Map(contributionRules.map((rule) => [rule.stage_master_id, rule]));
  const workerWorkgroupIdsByWorkerId = new Map<string, Set<string>>();

  workerWorkgroups.forEach((mapping) => {
    const existing = workerWorkgroupIdsByWorkerId.get(mapping.worker_id) ?? new Set<string>();
    existing.add(mapping.workgroup_id);
    workerWorkgroupIdsByWorkerId.set(mapping.worker_id, existing);
  });

  const orderedStages = [...stageInstances].sort((a, b) => a.sequence_number - b.sequence_number);
  const openStages = orderedStages.filter((stage) => ["ready_to_start", "in_progress", "paused", "blocked"].includes(stage.status));
  const activeStage = openStages.find((stage) => stage.id === workflowInstance?.current_stage_instance_id) ?? openStages[0];
  const nextStage = activeStage && orderedStages.find((stage) =>
    stage.sequence_number > activeStage.sequence_number && !["completed", "skipped"].includes(stage.status)
  );
  const activeWorkerIds = new Set(workLogs
    .filter((log) => log.stage_instance_id === activeStage?.id && log.status === "in_progress")
    .map((log) => log.worker_id));
  const activeWorkerNames = Array.from(activeWorkerIds, (id) => workerById.get(id)?.name ?? "Worker");
  const completedStageCount = stageInstances.filter((stage) => stage.status === "completed").length;
  const hasStartedWork =
    workflowInstance?.status !== "not_started" ||
    stageInstances.some((stage) => Boolean(stage.started_at) || !["not_started", "ready_to_start"].includes(stage.status)) ||
    Boolean(workLogs.length);
  const fitReference = linkedStandardSize
    ? `${linkedStandardSize.size_label} standard size`
    : linkedMeasurement?.reference_name?.trim() || (linkedMeasurement ? "Saved measurements" : null);
  const measurementEntries = getMeasurementEntries(linkedStandardSize?.measurement_data_json ?? linkedMeasurement?.measurement_data_json ?? null);
  const fitPreview = measurementEntries.slice(0, 2).map(([label, value]) => `${label} ${value}`).join(" · ");
  const isShopify = order?.source === "shopify";
  const referenceOrderId = order?.reference_order_id?.trim();
  const productionHeld = isShopify && shopifySummary?.held !== false;

  const blocked = activeStage?.status === "blocked" || item.item_status === "blocked";
  const blockerNote = activeStage?.status === "blocked" ? activeStage.notes?.trim() : null;
  const reviewFit = Boolean(!productionHeld && blockerNote && /\b(measurements?|sizing|fit)\b/i.test(blockerNote));
  const fitId = "fit-" + item.id;
  const activeStageName = activeStage ? stageById.get(activeStage.stage_master_id)?.name ?? "Stage" : null;
  const workStatus = activeStage?.status ?? item.item_status;
  const dueDate = item.expected_completion_date
    ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(item.expected_completion_date))
    : "Not set";

  function stageEditor(stageInstance: ItemStageInstance, primary = false) {
    if (!canManageProduction || productionHeld || !["ready_to_start", "in_progress", "completed"].includes(stageInstance.status) ||
      (stageInstance.status !== "ready_to_start" && stageInstance.effort_tracking_mode_snapshot === null)) return null;

    const stage = stageById.get(stageInstance.stage_master_id);
    const stageLogs = workLogs.filter((log) => log.stage_instance_id === stageInstance.id);
    const allowedWorkgroupIds = stageWorkgroups.filter((mapping) => mapping.stage_master_id === stageInstance.stage_master_id).map((mapping) => mapping.workgroup_id);
    const hasEligibleWorker = workers.some((worker) => allowedWorkgroupIds.some((id) => workerWorkgroupIdsByWorkerId.get(worker.id)?.has(id)));
    if (!allowedWorkgroupIds.length || (!hasEligibleWorker && !stageLogs.length)) {
      if (stageInstance.status === "completed") return null;
      const groups = allowedWorkgroupIds.map((id) => workgroupById.get(id)?.name).filter(Boolean).join(", ");
      return <p className="text-sm text-muted-foreground">{allowedWorkgroupIds.length
        ? "No active workers are mapped to this stage’s workgroups" + (groups ? ": " + groups : ".")
        : "No workgroup is configured for this stage."}</p>;
    }

    return <StageContributionEditor
      allowedWorkgroupIds={allowedWorkgroupIds}
      canCorrectCompleted={canCorrectCompletedContributions}
      canViewContributionAmounts={canViewContributionAmounts}
      configuredRule={canViewContributionAmounts ? contributionRuleByStageId.get(stageInstance.stage_master_id) ?? null : null}
      itemFinalValue={canViewContributionAmounts ? item.final_price : 0}
      itemQuantity={item.quantity}
      logs={canViewContributionAmounts ? stageLogs : stageLogs.map((log) => ({ ...log, calculated_contribution_amount: 0 }))}
      mode={stageInstance.status === "ready_to_start" ? stage?.effort_tracking_mode ?? "none" : stageInstance.effort_tracking_mode_snapshot ?? "none"}
      primary={primary}
      stage={canViewContributionAmounts ? stageInstance : {
        ...stageInstance,
        contribution_allocation_basis_snapshot: null,
        contribution_item_value_snapshot: null,
        contribution_method_snapshot: null,
        contribution_pool_snapshot: null,
        contribution_rate_snapshot: null,
        contribution_rule_id_snapshot: null,
      }}
      stageName={stage?.name ?? "stage"}
      workerWorkgroups={workerWorkgroups}
      workers={workers}
      workgroups={workgroups}
    />;
  }

  return (
    <div className="max-w-4xl space-y-5">
      <div className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-3 ${variant === "pane" ? "pr-11" : ""}`}>
        <div className="min-w-0 space-y-1">
          <h2 className="break-words text-2xl font-semibold tracking-tight">{item.name}</h2>
          <p className="text-sm [overflow-wrap:anywhere]">
            {referenceOrderId && <>Ref {referenceOrderId} · </>}{order?.order_number ?? "Unknown order"}
          </p>
          <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
            <ItemTypeIcon emoji={itemType?.icon_emoji} kind={itemType?.icon_kind} name={itemType?.icon_name} color={itemType?.icon_color} />
            <span className="break-words">{itemType?.name ?? "Unknown type"} · {workflow?.name ?? "Unknown workflow"}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageProduction && !isShopify && workflows.length > 1 ? (
            <ChangeWorkflowDialog orderItemId={item.id} currentWorkflowId={item.workflow_id} workflows={workflows} hasStartedWork={hasStartedWork} />
          ) : null}
          {variant === "pane" ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/production/items/${item.id}/workflow`} className="gap-2">
                <ArrowUpRight className="h-4 w-4" />
                Open full page
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      {productionHeld ? <div role="alert" className="rounded-md border border-destructive/30 p-4 text-sm">
        <p className="font-medium">Production held · owner review required</p>
        <p className="mt-1 text-muted-foreground">Shopify has new or incomplete source information. Assignments and history remain visible; work cannot start or complete until reviewed.</p>
      </div> : null}
      {canManageProduction && !isShopify && !workflowInstance ? (
        <Card>
          <CardHeader>
            <CardTitle>Initialize workflow</CardTitle>
            <CardDescription>This item was created before workflow execution instances existed.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={initializeItemWorkflowAction}>
              <input type="hidden" name="orderItemId" value={item.id} />
              <Button type="submit">Create workflow instance</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <section aria-label="Current work" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
          <div className="min-w-0 space-y-2">
            <p className="text-sm text-muted-foreground">Current stage</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 className="break-words text-xl font-semibold tracking-tight">{activeStageName ?? "No active stage"}</h3>
              {productionHeld ? <StatusBadge value="on hold" />
                : <StatusBadge value={blocked ? "blocked" : workStatus} />}
            </div>
            <div className="flex flex-wrap items-start gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {activeStage && <p className="flex min-w-0 items-start gap-1.5">
                <UserRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span className="break-words">Worker · {activeWorkerNames.join(", ") || "Unassigned"}</span>
              </p>}
              <p className="flex items-center gap-1.5"><CalendarDays className="size-4" aria-hidden="true" /> Due <span>{dueDate}</span></p>
            </div>
          </div>
          {!blocked && activeStage && stageEditor(activeStage, true)}
        </div>
        {blocked && !productionHeld && <p className="break-words text-sm">{blockerNote || "No blocker reason has been recorded."}</p>}
        {!blocked && !productionHeld && activeStage?.status === "in_progress" && activeStage.started_at && (
          <p className="text-sm text-muted-foreground">Started {formatDateTime(activeStage.started_at)}</p>
        )}
        {reviewFit && <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto"><a href={"#" + fitId}>Review measurements</a></Button>}
      </section>

      <section aria-label="Workflow stages" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold">Workflow</h3>
          {orderedStages.length > 0 && <p className="text-sm text-muted-foreground">{completedStageCount} of {orderedStages.length} stages complete</p>}
        </div>
        {orderedStages.length > 0 ? (
          <ol className="space-y-0.5" role="list">
            {orderedStages.map((stage) => {
              const current = stage.id === activeStage?.id;
              return (
                <li key={stage.id} aria-current={current ? "step" : undefined} className={`flex min-h-9 items-center gap-2.5 rounded-md px-2 text-sm ${current ? "bg-muted font-semibold" : ""}`}>
                  {stage.status === "completed" ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  ) : <span className={`size-3.5 shrink-0 rounded-full border ${current ? "border-[5px] border-primary" : "border-muted-foreground/50"}`} aria-hidden="true" />}
                  <span className="min-w-0 break-words">{stageById.get(stage.stage_master_id)?.name ?? "Unknown stage"}</span>
                  {stage.id === nextStage?.id
                    ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Next</span>
                    : ["completed", "skipped", "blocked"].includes(stage.status) && <span className="ml-auto text-xs"><StatusBadge value={stage.status} /></span>}
                </li>
              );
            })}
          </ol>
        ) : <p className="text-sm text-muted-foreground">No stages have been created for this item.</p>}
      </section>

      <details id={fitId} open={reviewFit || undefined} className="group scroll-mt-6 border-y">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="block font-semibold">Fit reference</span>
            {fitReference && <span className="mt-1 block break-words text-muted-foreground">{fitReference}{fitPreview && ` · ${fitPreview}`}</span>}
          </span>
          <span className="inline-flex items-center gap-1.5 underline underline-offset-4">
            View measurements <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          </span>
        </summary>
        <div className="pb-4">
          {fitReference ? (
            <div className="space-y-3">
              <p className="break-words text-sm text-muted-foreground">
                Updated {formatDateTime(linkedStandardSize?.updated_at ?? linkedMeasurement?.updated_at ?? null)}
                {!linkedStandardSize && linkedMeasurement?.notes ? ` · ${linkedMeasurement.notes}` : ""}
              </p>
              {measurementEntries.length ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {measurementEntries.map(([key, value]) => (
                    <div key={key} className="rounded-md bg-muted px-3 py-2 text-sm">
                      <span className="font-medium">{key}</span>
                      <span className="text-muted-foreground">: {value}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No measurement fields saved.</p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No measurements available for this item.</p>
          )}
        </div>
      </details>

      <details className="border-b">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Stage records and contributions</summary>
        <Card>
          <CardHeader>
            <CardTitle>Workflow Stages</CardTitle>
            <CardDescription>Move the item through stages or correct the operational record.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {orderedStages.map((stageInstance) => {
              const stage = stageById.get(stageInstance.stage_master_id);
              const activeLog = activeLogsByStageId.get(stageInstance.id);
              const stageWorkgroupIds = stageWorkgroups.filter((mapping) => mapping.stage_master_id === stageInstance.stage_master_id).map((mapping) => mapping.workgroup_id);
              const eligibleWorkers = workers.filter((worker) => stageWorkgroupIds.some((id) => workerWorkgroupIdsByWorkerId.get(worker.id)?.has(id)));

              return (
                <div key={stageInstance.id} className="rounded-md border p-3">
                  <div className="flex gap-3">
                    <StageDot status={stageInstance.status} />
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                        <div>
                          <div className="space-y-1">
                            <p className="font-medium">{stageInstance.sequence_number}. {stage?.name ?? "Unknown stage"}</p>
                            <div><StatusBadge value={stageInstance.status} /></div>
                          </div>
                          <p className="mt-2 text-xs text-muted-foreground">
                            Started {formatDateTime(stageInstance.started_at)} · Completed {formatDateTime(stageInstance.completed_at)}
                            {activeLog ? ` · ${workerById.get(activeLog.worker_id)?.name ?? "Worker"} active` : ""}
                          </p>
                        </div>
                        <div className="flex items-start gap-2">
                          {canManageProduction && !isShopify && stageInstance.effort_tracking_mode_snapshot === null && stageInstance.status !== "ready_to_start" ? (
                            <CorrectStageDialog
                              stageInstance={stageInstance}
                              stageName={stage?.name ?? "stage"}
                              activeLog={activeLog ?? null}
                              eligibleWorkers={eligibleWorkers}
                            />
                          ) : null}
                        </div>
                      </div>
                      {stageInstance.id !== activeStage?.id && stageEditor(stageInstance)}
                      {workflowStageById.get(stageInstance.workflow_stage_id)?.allows_multiple_workers === false ? <p className="text-xs text-muted-foreground">This workflow stage currently allows one worker only.</p> : null}
                    </div>
                  </div>
                </div>
              );
            })}
            {!stageInstances.length ? <p className="text-sm text-muted-foreground">No stage instances yet.</p> : null}
          </CardContent>
        </Card>
      </details>

      <details className="border-b">
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">History</summary>
        <Card>
          <CardHeader>
            <CardTitle>Recent History</CardTitle>
            <CardDescription>Timeline of major workflow events for this item.</CardDescription>
          </CardHeader>
          <CardContent>
             <HistoryTimeline history={history} stageInstanceById={stageInstanceById} stageById={stageById} workerById={workerById} />
             {contributionCorrections.length ? (
               <div className="mt-5 border-t pt-4">
                 <h3 className="text-sm font-semibold">Contribution correction audit</h3>
                 <div className="mt-2 space-y-2">
                   {contributionCorrections.map((correction) => (
                     <div className="rounded-md border p-3 text-sm" key={correction.id}>
                       <p className="font-medium">{stageById.get(stageInstanceById.get(correction.stage_instance_id)?.stage_master_id ?? "")?.name ?? "Stage"}</p>
                       <p className="text-muted-foreground">{correction.reason} · {formatDateTime(correction.created_at)}</p>
                     </div>
                   ))}
                 </div>
               </div>
             ) : null}
          </CardContent>
        </Card>
      </details>
    </div>
  );
}
