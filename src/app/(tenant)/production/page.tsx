import Link from "next/link";
import {
  AlertCircle,
  ArrowUpRight,
  Circle,
  GitBranch,
  PlayCircle,
  UserRound,
  X
} from "lucide-react";

import { getProductionItemPageData, getProductionPageData } from "@/features/production/queries";
import { StatusBadge } from "@/components/design-system/status-badge";
import { PageHeader } from "@/components/layout/page-header";
import { ItemTypeIcon } from "@/components/item-types/item-type-icon";
import { ProductionFilterBar } from "@/components/production/production-filter-bar";
import { ItemWorkflowPanel } from "@/components/production/item-workflow-panel";
import { hasPermission } from "@/lib/permissions/roles";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DeliveryType } from "@/types/database";

const deliveryLabels: Record<DeliveryType, string> = {
  store_pickup: "Store pickup",
  self_delivery: "Self delivery",
  courier: "Courier"
};

function daysUntil(date: string | null) {
  if (!date) {
    return null;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${date}T00:00:00`);
  return Math.ceil((target.getTime() - today.getTime()) / 86_400_000);
}

function formatDate(value: string | null) {
  if (!value) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(new Date(`${value}T00:00:00`));
}

function getDueLabel(days: number | null) {
  if (days === null) {
    return "No due date";
  }

  if (days < 0) {
    return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} late`;
  }

  if (days === 0) {
    return "Due today";
  }

  return `Due in ${days} day${days === 1 ? "" : "s"}`;
}

function getCurrentStepLabel(stageName: string | undefined, isDelivered: boolean, isProductionComplete: boolean, hasWorkflow: boolean) {
  if (isDelivered) return "Delivered";
  if (isProductionComplete) return "Production complete";
  if (!stageName) {
    return hasWorkflow ? "No active step" : "Workflow not set up";
  }

  if (!isDelivered && stageName.toLowerCase() === "delivered") {
    return "Delivery / handoff";
  }

  return stageName;
}

function ProductionProgress({ completed, total }: { completed: number; total: number }) {
  if (!total) return <span className="text-xs text-muted-foreground">No stages</span>;

  return (
    <div className="space-y-1.5">
      <div className="h-1.5 max-w-44 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full rounded-full bg-primary" style={{ width: `${(completed / total) * 100}%` }} />
      </div>
      <p className="text-xs tabular-nums text-muted-foreground">{completed}/{total} stages complete</p>
    </div>
  );
}

function ProductionStatus({ value }: { value: string }) {
  if (value === "production_held") return <Badge variant="warning">Owner review required</Badge>;
  if (value === "production_complete") return <Badge variant="success">Production complete</Badge>;
  return <StatusBadge value={value} />;
}

function normalizeFilterValues(value: string | string[] | undefined) {
  if (!value) {
    return [];
  }

  const values = Array.isArray(value) ? value : [value];

  return values
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function normalizeSearchText(value: string) {
  return value.toLocaleLowerCase("en-IN");
}

export default async function ProductionPage({
  searchParams
}: {
  searchParams?: Promise<{
    q?: string;
    queue?: string;
    workflowItemId?: string;
    view?: string;
    itemTypeId?: string | string[];
    workflowId?: string | string[];
  }>;
}) {
  const resolvedSearchParams = await searchParams;
  const search = resolvedSearchParams?.q?.trim() ?? "";
  const queueFilter = resolvedSearchParams?.queue ?? "active";
  const activeView = resolvedSearchParams?.view === "board" ? "board" : "list";
  const selectedWorkflowIds = normalizeFilterValues(resolvedSearchParams?.workflowId).filter((id) => id !== "all");
  const selectedItemTypeIds = normalizeFilterValues(resolvedSearchParams?.itemTypeId).filter((id) => id !== "all");
  const selectedWorkflowSet = new Set(selectedWorkflowIds);
  const selectedItemTypeSet = new Set(selectedItemTypeIds);
  const selectedWorkflowItemId = resolvedSearchParams?.workflowItemId;
  const selectedWorkflowData = selectedWorkflowItemId ? await getProductionItemPageData(selectedWorkflowItemId) : null;
  const { context, items, orders, customers, itemTypes, workflows, workflowStages, workflowInstances, stageInstances, stages, workLogs, workers, shopifySummaries } = await getProductionPageData({ itemTypeIds: selectedItemTypeIds, workflowIds: selectedWorkflowIds });
  const holdByOrder = new Map(shopifySummaries.map(summary => [summary.orderId, summary.held]));
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const itemTypeById = new Map(itemTypes.map((itemType) => [itemType.id, itemType]));
  const workflowById = new Map(workflows.map((workflow) => [workflow.id, workflow]));
  const workflowInstanceByItemId = new Map(workflowInstances.map((instance) => [instance.order_item_id, instance]));
  const stageById = new Map(stages.map((stage) => [stage.id, stage]));
  const workerById = new Map(workers.map((worker) => [worker.id, worker]));
  const activeWorkerIdsByStage = new Map<string, Set<string>>();
  for (const log of workLogs) {
    if (log.status !== "in_progress") continue;
    const workerIds = activeWorkerIdsByStage.get(log.stage_instance_id) ?? new Set<string>();
    workerIds.add(log.worker_id);
    activeWorkerIdsByStage.set(log.stage_instance_id, workerIds);
  }
  const stageInstancesByWorkflowInstanceId = new Map<string, typeof stageInstances>();

  stageInstances.forEach((stageInstance) => {
    const existing = stageInstancesByWorkflowInstanceId.get(stageInstance.workflow_instance_id) ?? [];
    existing.push(stageInstance);
    stageInstancesByWorkflowInstanceId.set(stageInstance.workflow_instance_id, existing);
  });

  const currentStageByWorkflowInstanceId = new Map(
    stageInstances
      .filter((stage) => ["ready_to_start", "in_progress", "paused", "blocked"].includes(stage.status))
      .sort((a, b) => a.sequence_number - b.sequence_number)
      .map((stage) => [stage.workflow_instance_id, stage])
  );
  const productionRows = items.map((item) => {
    const order = orderById.get(item.order_id);
    const customer = order ? customerById.get(order.customer_id) : null;
    const workflow = workflowById.get(item.workflow_id);
    const itemType = itemTypeById.get(item.item_type_id);
    const workflowInstance = workflowInstanceByItemId.get(item.id);
    const currentStage = workflowInstance ? currentStageByWorkflowInstanceId.get(workflowInstance.id) : null;
    const stage = currentStage ? stageById.get(currentStage.stage_master_id) : null;
    const workerIds = currentStage && activeWorkerIdsByStage.get(currentStage.id);
    const workerNames = workerIds ? Array.from(workerIds, (id) => workerById.get(id)?.name ?? "Assigned worker") : [];
    const itemStageInstances = workflowInstance
      ? (stageInstancesByWorkflowInstanceId.get(workflowInstance.id) ?? []).sort((a, b) => a.sequence_number - b.sequence_number)
      : [];
    const completedStageCount = itemStageInstances.filter((stageInstance) => stageInstance.status === "completed").length;
    const dueInDays = daysUntil(item.expected_completion_date);
    // A completed workflow is production progress; only the recorded item state proves delivery.
    const isDelivered = item.item_status === "delivered";
    const isProductionComplete = !isDelivered && ["completed", "ready_for_pickup", "ready_for_dispatch", "dispatched"].includes(item.item_status);
    const isCancelled = item.item_status === "cancelled";
    const isAtRisk = dueInDays !== null && dueInDays <= 2 && !isDelivered && !isProductionComplete && !isCancelled;
    const isDelayed = dueInDays !== null && dueInDays < 0 && !isDelivered && !isProductionComplete && !isCancelled;
    const productionHeld = order?.source === "shopify" && holdByOrder.get(order.id) !== false;
    const isBlocked = currentStage?.status === "blocked" || item.item_status === "blocked";
    const blocker = currentStage?.status === "blocked" ? currentStage.notes?.trim() : null;
    const deliveryType = item.delivery_type_override ?? order?.delivery_type;
    const stageLabel = getCurrentStepLabel(stage?.name, isDelivered, isProductionComplete, Boolean(workflowInstance));
    const status = isDelivered || isProductionComplete
      ? item.item_status === "completed" ? "production_complete" : item.item_status
      : productionHeld ? "production_held"
      : isBlocked ? "blocked"
      : currentStage?.status ?? item.item_status;

    return {
      item,
      order,
      referenceOrderId: order?.reference_order_id?.trim(),
      customer,
      workflow,
      itemType,
      workflowInstance,
      currentStage,
      stage,
      workerNames,
      stageLabel,
      status,
      blocker,
      deliveryLabel: isProductionComplete && order && deliveryType ? deliveryLabels[deliveryType] : null,
      needsDelivery: isProductionComplete && Boolean(order) && !deliveryType,
      completedStageCount,
      totalStageCount: itemStageInstances.length,
      dueInDays,
      isAtRisk,
      isDelayed,
      isProductionComplete,
      isCancelled,
      isDelivered
    };
  });

  const activeRows = productionRows.filter((row) => !row.isDelivered && !row.isProductionComplete && !row.isCancelled);
  const completedRows = productionRows.filter((row) => row.isProductionComplete);
  const deliveredRows = productionRows.filter((row) => row.isDelivered);
  const rowsByOrderId = new Map<string, typeof productionRows>();

  productionRows.forEach((row) => {
    if (!row.order) {
      return;
    }

    rowsByOrderId.set(row.order.id, [...(rowsByOrderId.get(row.order.id) ?? []), row]);
  });

  const readyRows = activeRows.filter((row) => row.currentStage?.status === "ready_to_start");
  const inProgressRows = activeRows.filter((row) => row.currentStage?.status === "in_progress");
  const blockedRows = activeRows.filter((row) => row.currentStage?.status === "blocked" || row.item.item_status === "blocked");
  const uninitializedRows = activeRows.filter((row) => !row.workflowInstance);
  const dueSoonRows = activeRows.filter((row) => row.isAtRisk);
  const delayedRows = activeRows.filter((row) => row.isDelayed);
  const activeItemIds = new Set(activeRows.map((row) => row.item.id));
  const matchesQueueFilter = (row: (typeof productionRows)[number]) =>
    (queueFilter === "active" && !row.isDelivered && !row.isProductionComplete && !row.isCancelled) ||
    (queueFilter === "completed" && row.isProductionComplete) ||
    (queueFilter === "ready" && activeItemIds.has(row.item.id) && row.currentStage?.status === "ready_to_start") ||
    (queueFilter === "in_progress" && activeItemIds.has(row.item.id) && row.currentStage?.status === "in_progress") ||
    (queueFilter === "blocked" && activeItemIds.has(row.item.id) && (row.currentStage?.status === "blocked" || row.item.item_status === "blocked")) ||
    (queueFilter === "due_soon" && row.isAtRisk) ||
    (queueFilter === "delayed" && row.isDelayed) ||
    (queueFilter === "uninitialized" && activeItemIds.has(row.item.id) && !row.workflowInstance) ||
    (queueFilter === "delivered" && row.isDelivered);
  const orderDependencyRows = completedRows.filter((row) => {
    if (!row.order || !["completed", "ready_for_pickup", "ready_for_dispatch", "dispatched"].includes(row.item.item_status)) {
      return false;
    }

    return (rowsByOrderId.get(row.order.id) ?? []).some(
      (siblingRow) =>
        siblingRow.item.id !== row.item.id &&
        !["completed", "ready_for_pickup", "ready_for_dispatch", "dispatched", "delivered", "cancelled"].includes(siblingRow.item.item_status)
    );
  });
  const attentionRows = Array.from(
    new Map([...delayedRows, ...blockedRows, ...readyRows, ...orderDependencyRows].map((row) => [row.item.id, row])).values()
  );
  const searchLower = normalizeSearchText(search);
  const filteredRows = productionRows.filter((row) => {
    const matchesSearch = searchLower
      ? normalizeSearchText(
          [
            row.item.name,
            row.item.description ?? "",
            row.order?.order_number ?? "",
            row.referenceOrderId ?? "",
            row.customer?.name ?? "",
            row.workflow?.name ?? "",
            row.stage?.name ?? "",
          ].join(" ")
        ).includes(searchLower)
      : true;
    const matchesWorkflow = selectedWorkflowIds.length === 0 || selectedWorkflowSet.has(row.item.workflow_id);
    const matchesItemType = selectedItemTypeIds.length === 0 || selectedItemTypeSet.has(row.item.item_type_id);

    return matchesSearch && matchesQueueFilter(row) && matchesWorkflow && matchesItemType;
  });
  const queueOptions = [
    { value: "active", label: "Active workshop", count: activeRows.length },
    { value: "completed", label: "Production complete", count: completedRows.length },
    { value: "ready", label: "Ready", count: readyRows.length },
    { value: "in_progress", label: "In progress", count: inProgressRows.length },
    { value: "blocked", label: "Blocked", count: blockedRows.length },
    { value: "due_soon", label: "Due soon or late", count: dueSoonRows.length },
    { value: "delayed", label: "Delayed", count: delayedRows.length },
    { value: "uninitialized", label: "Uninitialized", count: uninitializedRows.length },
    { value: "delivered", label: "Delivered", count: deliveredRows.length }
  ];
  const listColumns = "lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.75fr)_minmax(0,0.75fr)_minmax(0,0.9fr)_minmax(0,1fr)_1rem]";
  const addWorkflowParams = (params: URLSearchParams, workflowIds = selectedWorkflowIds) => {
    workflowIds.forEach((workflowId) => params.append("workflowId", workflowId));
  };
  const addItemTypeParams = (params: URLSearchParams, itemTypeIds = selectedItemTypeIds) => {
    itemTypeIds.forEach((itemTypeId) => params.append("itemTypeId", itemTypeId));
  };
  const queueHref = (queue: string) => {
    const params = new URLSearchParams();

    if (activeView !== "list") {
      params.set("view", activeView);
    }

    if (search) {
      params.set("q", search);
    }

    if (queue !== "active") {
      params.set("queue", queue);
    }

    if (selectedWorkflowIds.length) {
      addWorkflowParams(params);
    }

    if (selectedItemTypeIds.length) {
      addItemTypeParams(params);
    }

    const query = params.toString();
    return query ? `/production?${query}` : "/production";
  };
  const workflowPaneHref = (itemId: string) => {
    const params = new URLSearchParams();

    if (activeView !== "list") {
      params.set("view", activeView);
    }

    if (search) {
      params.set("q", search);
    }

    if (queueFilter !== "active") {
      params.set("queue", queueFilter);
    }

    if (selectedWorkflowIds.length) {
      addWorkflowParams(params);
    }

    if (selectedItemTypeIds.length) {
      addItemTypeParams(params);
    }

    params.set("workflowItemId", itemId);
    return `/production?${params.toString()}`;
  };
  const closePaneHref = queueHref(queueFilter);
  const viewHref = (view: "list" | "board") => {
    const params = new URLSearchParams();

    if (view === "board") {
      params.set("view", "board");
    }

    if (search) {
      params.set("q", search);
    }

    if (queueFilter !== "active") {
      params.set("queue", queueFilter);
    }

    if (selectedWorkflowIds.length) {
      addWorkflowParams(params);
    }

    if (selectedItemTypeIds.length) {
      addItemTypeParams(params);
    }

    const query = params.toString();
    return query ? `/production?${query}` : "/production";
  };
  const workflowHref = (workflowIds: string[]) => {
    const params = new URLSearchParams();

    if (activeView === "board") {
      params.set("view", "board");
    }

    if (search) {
      params.set("q", search);
    }

    if (queueFilter !== "active") {
      params.set("queue", queueFilter);
    }

    if (workflowIds.length) {
      addWorkflowParams(params, workflowIds);
    }
    if (selectedItemTypeIds.length) {
      addItemTypeParams(params);
    }

    return `/production?${params.toString()}`;
  };
  const itemTypeHref = (itemTypeIds: string[]) => {
    const params = new URLSearchParams();
    if (activeView === "board") params.set("view", "board");
    if (search) params.set("q", search);
    if (queueFilter !== "active") params.set("queue", queueFilter);
    if (selectedWorkflowIds.length) addWorkflowParams(params);
    if (itemTypeIds.length) addItemTypeParams(params, itemTypeIds);
    return `/production?${params.toString()}`;
  };
  const clearSearchHref = () => {
    const params = new URLSearchParams();

    if (activeView === "board") {
      params.set("view", "board");
    }

    if (queueFilter !== "active") {
      params.set("queue", queueFilter);
    }

    if (selectedWorkflowIds.length) {
      addWorkflowParams(params);
    }

    if (selectedItemTypeIds.length) {
      addItemTypeParams(params);
    }

    const query = params.toString();
    return query ? `/production?${query}` : "/production";
  };
  const selectedWorkflowLabel = selectedWorkflowIds.length
    ? selectedWorkflowIds.length === 1
      ? (workflowById.get(selectedWorkflowIds[0])?.name ?? "1 workflow")
      : `${selectedWorkflowIds.length} workflows`
    : "All workflows";
  const selectedItemTypeLabel = selectedItemTypeIds.length
    ? selectedItemTypeIds.length === 1
      ? (itemTypeById.get(selectedItemTypeIds[0])?.name ?? "1 garment type")
      : `${selectedItemTypeIds.length} garment types`
    : "All garment types";
  const workflowStageRows = selectedWorkflowIds.length === 0
    ? workflowStages
    : workflowStages.filter((stage) => selectedWorkflowSet.has(stage.workflow_id));
  const stageColumnSeed = Array.from(
    workflowStageRows.reduce((columns, workflowStage) => {
      const existing = columns.get(workflowStage.stage_master_id);

      if (!existing || workflowStage.sequence_number < existing.sequenceNumber) {
        columns.set(workflowStage.stage_master_id, {
          id: workflowStage.stage_master_id,
          title: stageById.get(workflowStage.stage_master_id)?.name ?? "Unknown stage",
          sequenceNumber: workflowStage.sequence_number
        });
      }

      return columns;
    }, new Map<string, { id: string; title: string; sequenceNumber: number }>())
  )
    .map(([, column]) => column)
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber || a.title.localeCompare(b.title));
  const showUninitializedColumn = queueFilter === "uninitialized" || productionRows.some((row) => !row.workflowInstance);
  const boardColumns = [
    ...(showUninitializedColumn ? [{ id: "uninitialized", title: "Uninitialized", sequenceNumber: -1 }] : []),
    ...stageColumnSeed,
    { id: "completed", title: "Production complete", sequenceNumber: Number.MAX_SAFE_INTEGER - 1 },
    { id: "delivered", title: "Delivered", sequenceNumber: Number.MAX_SAFE_INTEGER }
  ];
  const visibleBoardColumns = queueFilter === "completed" || queueFilter === "delivered"
    ? boardColumns.filter((column) => column.id === queueFilter)
    : boardColumns;
  const boardRows = filteredRows
    .filter((row) =>
      row.isDelivered ||
      row.isProductionComplete ||
      !row.workflowInstance ||
      ["ready_to_start", "in_progress", "blocked", "paused"].includes(row.currentStage?.status ?? "")
    )
    .sort((a, b) => {
      if (a.isDelayed !== b.isDelayed) {
        return a.isDelayed ? -1 : 1;
      }

      if (a.dueInDays === null && b.dueInDays === null) {
        return a.item.name.localeCompare(b.item.name);
      }

      if (a.dueInDays === null) {
        return 1;
      }

      if (b.dueInDays === null) {
        return -1;
      }

      return a.dueInDays - b.dueInDays;
    });
  const rowsByBoardColumnId = new Map<string, typeof boardRows>();

  for (const row of boardRows) {
    const columnId = row.isDelivered ? "delivered" : row.isProductionComplete ? "completed" : row.currentStage?.stage_master_id ?? "uninitialized";
    rowsByBoardColumnId.set(columnId, [...(rowsByBoardColumnId.get(columnId) ?? []), row]);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Production"
        actions={context.membership.role === "owner_admin" ? <Button asChild variant="outline"><Link href="/worker-contributions">Worker contributions</Link></Button> : undefined}
      />

      <ProductionFilterBar
        activeView={activeView}
        allItemTypesHref={itemTypeHref([])}
        allWorkflowsHref={workflowHref([])}
        boardHref={viewHref("board")}
        clearSearchHref={clearSearchHref()}
        listHref={viewHref("list")}
        queueFilter={queueFilter}
        resetHref={activeView === "board" ? "/production?view=board" : "/production"}
        search={search}
        itemTypes={itemTypes}
        selectedItemTypeIds={selectedItemTypeIds}
        selectedItemTypeLabel={selectedItemTypeLabel}
        selectedWorkflowIds={selectedWorkflowIds}
        selectedWorkflowLabel={selectedWorkflowLabel}
        workflows={workflows}
      />

      <nav aria-label="Filter production queue" className="flex flex-wrap gap-2">
        {queueOptions.map((option) => {
          const selected = queueFilter === option.value || (!resolvedSearchParams?.queue && option.value === "active");

          return (
            <Link
              key={option.value}
              href={queueHref(option.value)}
              aria-current={selected ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${
                selected ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"
              }`}
            >
              {option.label} <span className="tabular-nums opacity-75">{option.count}</span>
            </Link>
          );
        })}
      </nav>

      {activeView === "list" ? (
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(16rem,24%)]">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader>
            <CardTitle>Production queue</CardTitle>
            <CardDescription>Select a garment to open its workflow.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className={`hidden gap-3 border-y px-4 py-3 text-xs font-medium uppercase text-muted-foreground lg:grid ${listColumns}`}>
              <span>Item</span>
              <span>Current step</span>
              <span>Progress</span>
              <span>Due</span>
              <span>Status</span>
              <span>Order</span>
              <span className="sr-only">Open</span>
            </div>
            <div className="divide-y">
              {filteredRows.map((row) => (
                  <Link
                    key={row.item.id}
                    href={workflowPaneHref(row.item.id)}
                    scroll={false}
                    className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-4 text-sm transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${listColumns}`}
                  >
                    <div className="col-start-1 row-start-1 min-w-0 lg:col-auto lg:row-auto">
                      <p className="flex items-start gap-2 font-medium">
                        <ItemTypeIcon emoji={row.itemType?.icon_emoji} kind={row.itemType?.icon_kind} name={row.itemType?.icon_name} color={row.itemType?.icon_color} />
                        <span className="[overflow-wrap:anywhere]">{row.item.name}</span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {row.itemType?.name ?? "Unknown garment"} · {row.customer?.name ?? "Unknown customer"} · {row.workflow?.name ?? "Unknown workflow"}
                      </p>
                    </div>
                    <div className="col-span-2 row-start-3 min-w-0 space-y-1 lg:col-auto lg:row-auto">
                      <p className="font-medium [overflow-wrap:anywhere]">{row.stageLabel}</p>
                      {row.currentStage && !row.isProductionComplete && !row.isDelivered && (
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.workerNames.join(", ") || "Worker unassigned"}</p>
                      )}
                      {row.blocker && row.status === "blocked" && (
                        <p className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]" title={row.blocker}>{row.blocker}</p>
                      )}
                    </div>
                    <div className="col-span-2 row-start-5 min-w-0 lg:col-auto lg:row-auto">
                      <ProductionProgress completed={row.completedStageCount} total={row.totalStageCount} />
                    </div>
                    <div className="col-start-2 row-start-4 min-w-0 text-right lg:col-auto lg:row-auto lg:text-left">
                      <p className={row.isDelayed ? "font-medium text-destructive" : row.isAtRisk ? "font-medium text-amber-700" : "font-medium"}>
                        {row.isDelivered || row.isProductionComplete ? formatDate(row.item.expected_completion_date) : getDueLabel(row.dueInDays)}
                      </p>
                      {!row.isDelivered && !row.isProductionComplete && row.item.expected_completion_date && (
                        <p className="text-xs text-muted-foreground">{formatDate(row.item.expected_completion_date)}</p>
                      )}
                    </div>
                    <div className="col-start-1 row-start-4 min-w-0 justify-self-start space-y-1 lg:col-auto lg:row-auto">
                      <ProductionStatus value={row.status} />
                      {row.needsDelivery && <p className="text-xs font-medium text-amber-800 dark:text-amber-300">Delivery not assigned</p>}
                      {row.deliveryLabel && <p className="text-xs text-muted-foreground">{row.deliveryLabel}</p>}
                    </div>
                    <div className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs lg:col-auto lg:row-auto lg:block lg:text-sm">
                      {row.referenceOrderId && (
                        <p className="font-medium [overflow-wrap:anywhere]">Ref {row.referenceOrderId}</p>
                      )}
                      <p className="text-muted-foreground">{row.order?.order_number ?? "Unknown"}</p>
                    </div>
                    <div className="col-start-2 row-start-1 justify-self-end lg:col-auto lg:row-auto">
                      <ArrowUpRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </div>
                  </Link>
              ))}
            </div>
            {!filteredRows.length ? (
              <div className="p-8 text-center">
                <p className="font-medium">No production items found</p>
                <p className="mt-1 text-sm text-muted-foreground">Try changing the search or queue filter.</p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Attention board</CardTitle>
              <CardDescription>Ready, blocked, delayed, or order-blocking items.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {attentionRows.slice(0, 8).map((row) => {
                const attentionStatus = row.status === "production_held" || row.status === "blocked"
                  ? row.status
                  : row.isDelayed
                    ? "delayed"
                    : row.currentStage?.status === "ready_to_start"
                      ? "ready_to_start"
                      : "order blocked";

                return (
                  <Link
                    key={`${row.item.id}-${attentionStatus}`}
                    href={workflowPaneHref(row.item.id)}
                    scroll={false}
                    className="block space-y-2 rounded-md border p-3 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere]" title={row.item.name}>{row.item.name}</p>
                        <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </div>
                      {row.referenceOrderId && (
                        <p className="text-sm font-medium [overflow-wrap:anywhere]">Ref {row.referenceOrderId}</p>
                      )}
                      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {row.order?.order_number ?? "Unknown order"} · {row.stageLabel}
                      </p>
                    </div>
                    <div><ProductionStatus value={attentionStatus} /></div>
                    {attentionStatus === "order blocked" ? (
                      <p className="text-xs text-muted-foreground">Another item in this order is not ready yet</p>
                    ) : (
                      <div className="space-y-1 text-xs text-muted-foreground">
                        {attentionStatus === "blocked" && row.blocker && (
                          <p className="line-clamp-2 [overflow-wrap:anywhere]" title={row.blocker}>{row.blocker}</p>
                        )}
                        <p>{getDueLabel(row.dueInDays)}{row.item.expected_completion_date && ` · ${formatDate(row.item.expected_completion_date)}`}</p>
                      </div>
                    )}
                  </Link>
                );
              })}
              {!attentionRows.length ? (
                <p className="text-sm text-muted-foreground">No urgent production items right now.</p>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
      ) : (
        <div className="min-w-0 overflow-x-auto rounded-[14px] border bg-muted/20 p-3" aria-label="Production board" role="region">
          <div className="flex min-w-max gap-3">
            {visibleBoardColumns.map((column) => {
              const columnRows = rowsByBoardColumnId.get(column.id) ?? [];
              const readyCount = columnRows.filter((row) => row.currentStage?.status === "ready_to_start").length;
              const inProgressCount = columnRows.filter((row) => row.currentStage?.status === "in_progress").length;
              const delayedCount = columnRows.filter((row) => row.isDelayed).length;
              const blockedCount = columnRows.filter((row) => row.status === "blocked").length;
              const showsStageCounts = !["uninitialized", "completed", "delivered"].includes(column.id);

              return (
                <section key={column.id} className="flex max-h-[calc(100dvh-11rem)] min-h-64 w-[min(20rem,calc(100vw-4rem))] shrink-0 flex-col rounded-[12px] border bg-background sm:max-h-[calc(100dvh-16rem)]">
                  <div className="border-b p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full bg-foreground" />
                          <h3 className="truncate text-sm font-semibold">{column.title}</h3>
                          <span className="text-sm text-muted-foreground">{columnRows.length}</span>
                        </div>
                        {showsStageCounts && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <Circle className="h-3 w-3" />
                            {readyCount} ready
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <PlayCircle className="h-3 w-3" />
                            {inProgressCount} active
                          </span>
                          {delayedCount ? (
                            <span className="inline-flex items-center gap-1 text-destructive">
                              <AlertCircle className="h-3 w-3" />
                              {delayedCount} late
                            </span>
                          ) : null}
                          {blockedCount > 0 && <span>{blockedCount} blocked</span>}
                        </div>}
                      </div>
                    </div>
                  </div>
                  <div className="flex-1 space-y-3 overflow-y-auto p-3">
                    {columnRows.map((row) => (
                        <Link
                          key={row.item.id}
                          href={workflowPaneHref(row.item.id)}
                          scroll={false}
                          className="block space-y-2 rounded-[10px] border bg-card p-3 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        >
                          <div className="flex items-start gap-2">
                            <ItemTypeIcon emoji={row.itemType?.icon_emoji} kind={row.itemType?.icon_kind} name={row.itemType?.icon_name} color={row.itemType?.icon_color} />
                            <p className="min-w-0 flex-1 text-sm font-semibold leading-snug [overflow-wrap:anywhere]">{row.item.name}</p>
                            <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <ProductionStatus value={row.status} />
                            {!row.isProductionComplete && !row.isDelivered && (
                              <span className={row.isDelayed ? "font-medium text-destructive" : row.isAtRisk ? "font-medium text-amber-700" : "text-muted-foreground"}>
                                {getDueLabel(row.dueInDays)}
                              </span>
                            )}
                          </div>
                          {row.blocker && row.status === "blocked" && (
                            <p className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]" title={row.blocker}>{row.blocker}</p>
                          )}
                          {row.needsDelivery && <p className="text-xs font-medium text-amber-800 dark:text-amber-300">Delivery not assigned</p>}
                          {row.deliveryLabel && <p className="text-xs text-muted-foreground">{row.deliveryLabel}</p>}
                          {row.totalStageCount > 0 && <ProductionProgress completed={row.completedStageCount} total={row.totalStageCount} />}
                          <div className="min-w-0 text-xs text-muted-foreground">
                            {row.referenceOrderId && (
                              <p className="font-medium text-foreground [overflow-wrap:anywhere]">Ref {row.referenceOrderId}</p>
                            )}
                            <p className="[overflow-wrap:anywhere]">
                              {row.order?.order_number ?? "Unknown"} · {row.customer?.name ?? "Unknown customer"}
                            </p>
                            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                              {row.currentStage && !row.isProductionComplete && !row.isDelivered && (
                                <span className="inline-flex min-w-0 items-start gap-1">
                                  <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="[overflow-wrap:anywhere]">{row.workerNames.join(", ") || "Worker unassigned"}</span>
                                </span>
                              )}
                              <span className="inline-flex min-w-0 items-start gap-1">
                                <GitBranch className="h-3.5 w-3.5 shrink-0" />
                                <span className="[overflow-wrap:anywhere]">{row.workflow?.name ?? "Unknown workflow"}</span>
                              </span>
                            </div>
                          </div>
                        </Link>
                    ))}
                    {!columnRows.length ? (
                      <div className="rounded-[10px] border border-dashed p-4 text-center text-sm text-muted-foreground">
                        No items
                      </div>
                    ) : null}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
      {selectedWorkflowData ? (
        <div className="fixed inset-0 z-50 flex justify-end p-4">
          <Link href={closePaneHref} scroll={false} aria-label="Close workflow pane" className="absolute inset-0 cursor-default bg-black/30" />
          <div className="relative z-10 h-full w-full max-w-5xl overflow-y-auto rounded-[14px] border bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold leading-tight">Workflow</h2>
                {search && <p className="mt-1 break-words text-sm text-muted-foreground">Search · {search}</p>}
              </div>
              <Button asChild type="button" variant="ghost" size="icon" aria-label="Close">
              <Link href={closePaneHref} scroll={false}>
                  <X className="h-4 w-4" />
                </Link>
              </Button>
            </div>
            <ItemWorkflowPanel {...selectedWorkflowData} canManageProduction={hasPermission(context.membership.role, "production:manage")} variant="pane" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
