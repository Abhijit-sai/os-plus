// Fictional data for the production, order detail, and customer profile preview routes.
const timestamp = "2026-12-01T05:12:00.000Z";
const context = { tenant: { id: "preview-tenant", name: "Fictional studio" }, membership: { role: "manager" as const } };
const buyer = { id: "returning", name: "Mira Shah", phone: null, email: null, notes: null, created_at: timestamp, updated_at: timestamp };
const order = { id: "local-order", order_number: "ORD-000141", reference_order_id: "PH-141", customer_id: buyer.id,
  source: "walk_in", order_status: "in_progress", payment_status: "partially_paid", order_date: "2026-12-01",
  promised_delivery_date: "2026-12-04", delivery_type: "store_pickup", delivery_address: null, notes: "Fictional order.",
  tracking_token: "fictional-tracking", subtotal: 4800, total_amount: 4800, amount_paid: 2000, discount_amount: 0,
  gst_treatment: "not_applicable", gst_rate: 0, taxable_amount: 0, gst_amount: 0 };
const imported = { ...order, id: "shopify-order", order_number: "ORD-000142", reference_order_id: "PT-2418",
  source: "shopify", payment_status: "paid", delivery_type: null, total_amount: 3600, amount_paid: 0 };
const line = { id: "shirt", name: "Linen shirt", order_id: order.id, item_status: "in_progress", item_type_id: "shirt",
  workflow_id: "stages", quantity: 1, final_price: 4800, expected_completion_date: "2026-12-04", created_at: timestamp,
  description: "Contrast stitching", notes: null, customer_status_id: null, delivery_type_override: null,
  customer_measurement_id: null, standard_size_id: null };
const pants = { ...line, id: "ready", name: "Wide-leg trousers", order_id: imported.id, description: "Hem to 38 inches" };
const workflow = { id: "stages", name: "Garment production", is_active: true };
const stage = { id: "cutting", name: "Cutting", effort_tracking_mode: "none" };
const design = { ...stage, id: "design", name: "Design" };
const stitching = { ...stage, id: "stitching", name: "Stitching" };
const worker = { id: "worker", name: "Fictional Cutter" };
const workgroup = { id: "workgroup", name: "Cutters" };
const itemType = { id: "shirt", name: "Shirt", is_active: true };
const measurement = { id: "fit", customer_id: buyer.id, item_type_id: itemType.id, reference_name: "Standard fit",
  is_default: true, created_at: timestamp, updated_at: timestamp, measurement_data_json: { Chest: "38 in", Sleeve: "23 in" }, notes: "Fictional fit record." };
const standardSize = { id: "size", size_label: "M", updated_at: timestamp, measurement_data_json: { Waist: "32 in" } };
const historyRow = { order, itemCount: 1, amountPaid: 2000, pendingAmount: 2800, totalAmount: 4800 };
const paymentAmount = { total: "3600.00", received: "3600.00", refunded: "0.00", net: "3600.00", outstanding: "0.00" };
const sourcePayment = { availability: "available", currency: "INR", presentmentCurrency: "INR", status: "PAID", statusLabel: "Paid",
  amounts: paymentAmount, presentmentAmounts: paymentAmount, observedAt: timestamp, sourceUpdatedAt: timestamp,
  validation: "source_consistent", reasons: [], productionHeld: false };

export async function getProductionItemPageData(itemId: string) {
  const status = itemId === "blocked" ? "blocked" : itemId === "running" ? "in_progress" : "ready_to_start";
  const instance = { id: "instance", order_item_id: itemId, current_stage_instance_id: "stage-row", status: "in_progress" };
  const stageInstance = { id: "stage-row", stage_master_id: stage.id, order_item_id: itemId, workflow_stage_id: "template",
    status, sequence_number: 2, contribution_revision: 1, started_at: itemId === "running" ? timestamp : null, completed_at: null,
    notes: itemId === "blocked" ? "Measurements are missing" : null, effort_tracking_mode_snapshot: status === "ready_to_start" ? null : "none" };
  return { context: itemId === "readonly" ? { ...context, membership: { role: "viewer" } } : context,
    order: imported, item: { ...pants, id: itemId, item_status: status }, workflow, workflows: [workflow], itemType,
    workflowInstance: instance, stageInstances: [
      { ...stageInstance, id: "design-row", stage_master_id: design.id, status: "completed", sequence_number: 1, started_at: timestamp, completed_at: timestamp, notes: null },
      stageInstance,
      { ...stageInstance, id: "stitching-row", stage_master_id: stitching.id, status: "not_started", sequence_number: 3, started_at: null, notes: null },
    ], stages: [design, stage, stitching], workflowStages: [],
    workers: [worker], workgroups: [workgroup], workerWorkgroups: [{ worker_id: worker.id, workgroup_id: workgroup.id }],
    stageWorkgroups: [{ stage_master_id: stage.id, workgroup_id: workgroup.id }],
    workLogs: itemId === "running" ? [{ id: "active-log", order_item_id: itemId, stage_instance_id: stageInstance.id, worker_id: worker.id, status: "in_progress", started_at: timestamp }] : [],
    history: [],
    contributionRules: [], contributionCorrections: [], canCorrectCompletedContributions: false, canViewContributionAmounts: false,
    linkedMeasurement: itemId === "ready" ? measurement : null,
    linkedStandardSize: itemId === "running" ? standardSize : null,
    shopifySummary: { held: itemId === "held" } };
}

export async function getProductionPageData() {
  const details = await Promise.all(["ready", "running", "blocked", "held", "pickup", "dispatch", "completed", "delivered"].map(getProductionItemPageData));
  const [ready, running, blocked, held, pickup, dispatch, completed, delivered] = details;
  const heldOrder = { ...imported, id: "fixture-held", reference_order_id: "PT-2420" };
  const deliveryOrder = { ...imported, id: "fixture-delivery", reference_order_id: "PT-2421" };
  const assistant = { id: "assistant", name: "Fictional Assistant" };
  const items = [
    { ...ready.item, item_status: "not_started", expected_completion_date: null },
    { ...line, id: running.item.id, item_status: "in_production" },
    { ...blocked.item, name: "Embroidered kurta with a long custom name that wraps on smaller screens", order_id: order.id, expected_completion_date: "2020-01-01" },
    { ...held.item, name: "Hold for Shopify review", order_id: heldOrder.id },
    { ...pickup.item, name: "Cotton trousers", order_id: order.id, item_status: "ready_for_pickup", expected_completion_date: "2020-01-01" },
    { ...dispatch.item, name: "Linen blazer", order_id: order.id, item_status: "ready_for_dispatch", delivery_type_override: "courier" },
    { ...completed.item, name: "Silk waistcoat", order_id: deliveryOrder.id, item_status: "completed" },
    { ...delivered.item, name: "Delivered jacket", order_id: order.id, item_status: "delivered" },
  ];
  const finishedIds = new Set([pickup.item.id, dispatch.item.id, completed.item.id, delivered.item.id]);
  const workflowInstances = details.map(({ item, workflowInstance }) => ({
    ...workflowInstance,
    id: item.id + "-flow",
    current_stage_instance_id: finishedIds.has(item.id) ? null : item.id + "-" + workflowInstance.current_stage_instance_id
  }));
  const stageInstances = details.flatMap(({ item, stageInstances }) => stageInstances.map((row) => ({
    ...row,
    id: item.id + "-" + row.id,
    workflow_instance_id: item.id + "-flow",
    status: finishedIds.has(item.id) ? "completed" : row.status
  })));
  const workLogs = running.workLogs.flatMap((log) => [
    { ...log, stage_instance_id: running.item.id + "-" + log.stage_instance_id },
    { ...log, id: "assistant-log", worker_id: assistant.id, stage_instance_id: running.item.id + "-" + log.stage_instance_id }
  ]);
  return { context, items, orders: [imported, order, heldOrder, deliveryOrder], customers: [buyer], itemTypes: [itemType],
    workflows: [workflow], workflowStages: ready.stages.map((stage, index) => ({
      workflow_id: workflow.id, stage_master_id: stage.id, sequence_number: index + 1
    })), workflowInstances, stageInstances,
    stages: ready.stages, workLogs, workers: [worker, assistant],
    shopifySummaries: [{ orderId: imported.id, held: false }, { orderId: heldOrder.id, held: true }, { orderId: deliveryOrder.id, held: false }] };
}

export async function getOrderDetailPageData(orderId: string) {
  const isShopify = orderId === "shopify-order" || orderId === "held-order";
  const localSale = { ...order, promised_delivery_date: null };
  const sale = orderId === "paid-order" ? { ...order, amount_paid: order.total_amount, payment_status: "paid" }
    : orderId === "unpaid-order" ? { ...localSale, amount_paid: 0, payment_status: "unpaid" }
    : isShopify ? imported : localSale;
  const item = isShopify ? pants : { ...line, customer_measurement_id: measurement.id };
  const items = orderId === "shopify-order" ? [item, {
    ...item,
    id: "long-garment",
    name: "Long garment with contrast hand embroidery, hand-painted lettering and matching fabric panels — CustomFinishReferenceWithNoWordBreaks1234567890"
  }] : [item];
  const mode = { id: "upi", name: "UPI", is_active: true };
  const payments = isShopify || !sale.amount_paid ? [] : [{ id: "receipt", amount: sale.amount_paid, payment_date: "2026-12-01", payment_mode_id: mode.id }];
  const iteration = await getProductionItemPageData("running");
  const stages = items.flatMap(({ id }) => iteration.stageInstances.map((row) => ({ ...row, id: `${id}-${row.id}`, order_item_id: id })));
  return { context, order: sale, customer: buyer, items, payments, itemTypes: [itemType],
    workflows: [workflow], paymentModes: [mode], workflowInstances: items.map(({ id }) => ({
      ...iteration.workflowInstance, id: `${id}-flow`, order_item_id: id,
      current_stage_instance_id: `${id}-${iteration.workflowInstance.current_stage_instance_id}`
    })),
    workflowStages: [], stageInstances: stages, stageMasters: iteration.stages,
    workLogs: iteration.workLogs.map((log) => ({ ...log, order_item_id: item.id, stage_instance_id: `${item.id}-${log.stage_instance_id}` })),
    workers: [worker], workerWorkgroups: iteration.workerWorkgroups, stageWorkgroups: iteration.stageWorkgroups, workgroups: [workgroup], contributionRules: [],
    contributionCorrections: [], itemHistory: [], customerStatuses: [], customerOrders: [], customerOrderItems: [],
    customerMeasurements: [measurement], measurementFields: [], orderItemAttachments: [], standardSizes: [],
    orderMessages: isShopify ? [] : [{ id: "queued-link", trigger_type: "manual_tracking_link", status: "queued", channel: "email",
      recipient_email: "preview@example.invalid", created_at: timestamp, body_text: "Fictional tracking link." }],
    shopifySummary: isShopify ? { held: orderId === "held-order" } : null,
    shopifyPayment: isShopify ? { ...sourcePayment, productionHeld: orderId === "held-order" } : null };
}

export async function getCustomerDetailPageData(customerId: string) {
  const returning = customerId === "returning";
  return { context, customer: returning ? buyer : { ...buyer, id: "new", name: "Nila Rao" }, customerAddresses: [], customerAttachments: [],
    itemTypes: [itemType], measurementFields: [], measurements: returning ? [measurement] : [],
    orderHistoryRows: returning ? [historyRow] : [], activeOrderRows: returning ? [historyRow] : [], orderItems: returning ? [line] : [],
    summary: { totalOrders: 1, activeOrders: 1, totalBooked: 4800, pendingAmount: 2800, totalPaid: 2000, measurementCount: 1, defaultMeasurements: 1 } };
}

export async function getImportedShopifyOrders() { return []; }
export async function getRetainedShopifyBusinessOrder() {
  return { availability: "available", number: imported.order_number, sourceNumber: imported.reference_order_id,
    customer: buyer, cancelledAt: null, fulfillmentStatus: "UNFULFILLED", createdAt: timestamp,
    shippingAddress: null, billingAddress: null, note: null, currency: "INR", subtotal: "3600", discount: "0", shipping: "0", tax: "0",
    payment: sourcePayment, lines: [{ id: "gid://shopify/LineItem/1", title: pants.name, quantity: 1, currentQuantity: 1,
      unitCurrency: "INR", unitPrice: "3600.00", currentLineSubtotal: "3600.00",
      properties: [{ name: "Custom hem", value: "38 inches" }] }] };
}
export async function getShopifyDraftPreviews(order: unknown) { return order; }
