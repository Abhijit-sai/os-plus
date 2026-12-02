import { previousContributionWeek, type WorkerContributionLog } from "@/features/dashboard/worker-contributions";
import { indiaBusinessDate } from "@/features/orders/delivery-date";

const context = { tenant: { id: "fictional-studio", store_name: "Fictional studio" }, membership: { role: "owner_admin" as const } };
const workers = [
  { id: "maya", name: "Maya", status: "active" },
  { id: "reena", name: "Reena", status: "active" },
  { id: "amir", name: "Amir", status: "active" }
];
const stages = [{ id: "cutting", name: "Cutting" }];
const references = [
  { id: "blocked-order", reference_order_id: "PT-2420", order_number: "ORD-000147" },
  { id: "due-order", reference_order_id: "PT-2418", order_number: "ORD-000142" },
  { id: "pickup-order", reference_order_id: "PT-2412", order_number: "ORD-000138", delivery_type: "store_pickup" }
];

export async function getDashboardAttentionOrderReferences(orderIds: string[]) {
  return references.filter((order) => orderIds.includes(order.id));
}

export async function getDashboardPageData() {
  const today = indiaBusinessDate();
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const items = [
    { id: "blocked", order_id: "blocked-order", name: "Embroidered kurta", item_status: "blocked", expected_completion_date: null, workflow_id: "workflow", final_price: 1200 },
    { id: "due", order_id: "due-order", name: "Linen shirt", item_status: "in_production", expected_completion_date: today, workflow_id: "workflow", final_price: 1800 },
    { id: "pickup", order_id: "pickup-order", name: "Cotton trousers", item_status: "ready_for_pickup", expected_completion_date: today, workflow_id: "workflow", final_price: 1400 }
  ];
  return {
    context, items, workers, stages, workflows: [{ id: "workflow", name: "Garment production" }],
    stageInstances: [{ id: "block-stage", stage_master_id: "cutting", status: "blocked", notes: "Fit confirmation pending" }],
    workflowInstances: [{ order_item_id: "blocked", current_stage_instance_id: "block-stage" }],
    orders: [{ id: "due-order", order_number: "ORD-000142", order_date: today, order_status: "in_progress", total_amount: 1800, amount_paid: 600 }],
    orderPayments: [{ order_id: "due-order", payment_date: today, amount: 600 }],
    workLogs: [],
    expenses: [],
    dues: [{ id: "fabric-due", party_name: "Sample fabric supplier", type: "payable", status: "open", amount: 250, amount_settled: 0, due_date: yesterday }],
    attendance: [{ attendance_date: today, worker_id: "maya", status: "absent" }]
  };
}

export async function getWorkerContributionReportData({ startDate, endDate }: { startDate: string; endDate: string }) {
  const week = previousContributionWeek();
  const logs: WorkerContributionLog[] = workers.map((worker, index) => ({
    calculatedContributionAmount: (index + 1) * 100,
    completedAt: week.startDate + "T12:00:00Z",
    creditedMinutes: 60 + index * 15,
    creditedUnits: [24, 19, 17][index],
    effortMode: "hybrid",
    itemTypeId: "shirt",
    rateConfigured: true,
    stageId: "cutting",
    stageInstanceId: "stage-" + worker.id,
    workgroupId: "tailors",
    workerId: worker.id
  }));
  return {
    context, workers, stages: [...stages, { id: "packing", name: "Packing" }],
    itemTypes: [{ id: "shirt", name: "Shirts" }, { id: "trouser", name: "Trousers" }],
    workgroups: [{ id: "tailors", name: "Tailors" }, { id: "packing-team", name: "Packing team" }],
    canViewContributionAmounts: true,
    logs: logs.filter((log) => log.completedAt.slice(0, 10) >= startDate && log.completedAt.slice(0, 10) <= endDate)
  };
}

export function ChatWaitingWidget() {
  return null;
}
