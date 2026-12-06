import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { getOrderDetailPageData } from "@/features/orders/queries";
import { getImportedShopifyOrders,getRetainedShopifyBusinessOrder,getShopifyDraftPreviews } from "@/features/orders/shopify-imported";
import { ShopifyImportedOrder } from "@/components/orders/shopify-imported-order";
import { CatalogueThumbnail } from "@/components/orders/garment-catalogue-picker";
import { catalogueSnapshot } from "@/features/orders/catalogue-contract";
import { PackingSlipSheet } from "@/components/orders/packing-slip-sheet";
import { ShopifyDraftSetupForm } from "@/components/orders/shopify-draft-setup-form";
import { ShopifyDeliveryAssignment } from "@/components/orders/shopify-delivery-assignment";
import { getShopifyManagerSetup } from "@/features/orders/shopify-setup";
import {shopifyDraftSetupAction,searchShopifySetupOptions} from "@/features/orders/shopify-setup-actions";
import { localOrderReceivable } from "@/features/orders/financial-display";
import { hasPermission } from "@/lib/permissions/roles";
import { AttachmentPanel } from "@/components/attachments/attachment-panel";
import { OrderMessageDialog } from "@/components/communications/order-message-dialog";
import { StatusBadge } from "@/components/design-system/status-badge";
import { ItemTypeIcon } from "@/components/item-types/item-type-icon";
import { AddPaymentDialog } from "@/components/orders/add-payment-dialog";
import { ShopifyPaymentPanel } from "@/components/orders/shopify-payment-panel";
import { AddOrderItemsDialog } from "@/components/orders/add-order-items-dialog";
import { CustomerContextSheet } from "@/components/orders/customer-context-sheet";
import { EditOrderDialog } from "@/components/orders/edit-order-dialog";
import { ItemWorkflowPanel } from "@/components/production/item-workflow-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import type { GstTreatment, ItemTypeMeasurementField } from "@/types/database";

const orderDateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
});

const gstTreatmentLabels: Record<GstTreatment, string> = {
  exempt_or_nil: "Exempt / nil rated",
  non_gst: "Non-GST supply",
  not_applicable: "Not applicable",
  taxable_exclusive: "GST added on top",
  taxable_inclusive: "GST included in amount"
};

function formatMoney(amount: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount);
}

function formatRupees(amount: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount);
}

function getMeasurementEntries(measurementData: unknown) {
  if (!measurementData || Array.isArray(measurementData) || typeof measurementData !== "object") {
    return [];
  }

  return Object.entries(measurementData).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

function formatMeasurementEntries({
  entries,
  standards
}: {
  entries: [string, string][];
  standards: ItemTypeMeasurementField[];
}) {
  const standardByKey = new Map(standards.map((field) => [field.field_key, field]));
  const standardKeyOrder = new Map(standards.map((field, index) => [field.field_key, index]));

  return [...entries]
    .sort(([firstKey], [secondKey]) => {
      const firstIndex = standardKeyOrder.get(firstKey) ?? Number.MAX_SAFE_INTEGER;
      const secondIndex = standardKeyOrder.get(secondKey) ?? Number.MAX_SAFE_INTEGER;

      if (firstIndex !== secondIndex) {
        return firstIndex - secondIndex;
      }

      return firstKey.localeCompare(secondKey);
    })
    .map(([key, value]) => {
      const standard = standardByKey.get(key);

      return {
        key,
        label: standard?.field_label ?? key,
        unit: standard?.unit ?? null,
        value
      };
    });
}

function StageStatusIndicator({ status }: { status: string }) {
  return <StatusBadge value={status} />;
}

function messagePurpose(triggerType: string | null) {
  if (triggerType === "manual_tracking_link") return "Tracking link";
  if (triggerType === "manual_payment_reminder") return "Payment reminder";
  return triggerType?.replaceAll("_", " ") ?? "Manual message";
}

export default async function OrderDetailPage({
  params, searchParams
}: {
  params: Promise<{ orderId: string }>;
  searchParams?: Promise<{ referenceUpload?: string }>;
}) {
  const { orderId } = await params;
  const { referenceUpload } = (await searchParams) ?? {};
  const [imported] = await getImportedShopifyOrders(orderId);
  if (imported) {
    const setup=imported.availability==="available"?await getShopifyManagerSetup(orderId):null;
    const display=setup?await getShopifyDraftPreviews(imported,setup):imported;
    if (!setup || display.availability !== "available") return <ShopifyImportedOrder order={display} />;
    let productionHoldReason: string | undefined;
    if (display.cancelledAt) {
      productionHoldReason = "This order was cancelled in Shopify.";
    } else if (display.currency !== "INR") {
      productionHoldReason = "This order uses a currency other than INR and needs separate handling.";
    } else if (display.payment.availability !== "available" || display.payment.productionHeld ||
      display.payment.validation !== "source_consistent" || !display.payment.status ||
      display.payment.status === "REFUNDED" || display.payment.status === "PARTIALLY_REFUNDED") {
      productionHoldReason = "Review the Shopify payment details before starting production.";
    } else if (display.lines.some((line) => line.isGiftCard || !line.requiresShipping || line.currentQuantity !== line.quantity)) {
      productionHoldReason = "This order contains items with changed quantities or items that need separate handling.";
    }
    return <ShopifyImportedOrder order={display} setup={
      <ShopifyDraftSetupForm
        key={`${setup.sourceRevisionId}:${setup.version}`}
        view={setup}
        lines={display.lines}
        sourceCustomerName={display.customer.name}
        productionHoldReason={productionHoldReason}
        submitAction={shopifyDraftSetupAction}
        searchOptions={searchShopifySetupOptions}
      />
    } />;
  }
  const {
    context,
    shopifySummary,
    shopifyPayment,
    order,
    customer,
    items,
    payments,
    itemTypes,
    workflows,
    paymentModes,
    workflowInstances,
    stageInstances,
    workflowStages,
    stageMasters,
    workLogs,
    workers,
    workerWorkgroups,
    stageWorkgroups,
    workgroups,
    contributionRules,
    contributionCorrections,
    itemHistory,
    customerStatuses,
    customerOrders,
    customerOrderItems,
    customerMeasurements,
    measurementFields,
    orderItemAttachments,
    orderMessages,
    standardSizes
  } = await getOrderDetailPageData(orderId);
  const retainedSource=order.source==="shopify"?await getRetainedShopifyBusinessOrder(orderId):null;
  const sourceCustomizations = retainedSource?.availability === "available"
    ? retainedSource.lines.filter((line) => line.properties.length > 0)
    : [];
  const itemTypeById = new Map(itemTypes.map((itemType) => [itemType.id, itemType]));
  const workflowById = new Map(workflows.map((workflow) => [workflow.id, workflow]));
  const paymentModeById = new Map(paymentModes.map((paymentMode) => [paymentMode.id, paymentMode]));
  const stageById = new Map(stageMasters.map((stage) => [stage.id, stage]));
  const workerById = new Map(workers.map((worker) => [worker.id, worker]));
  const customerStatusById = new Map(customerStatuses.map((status) => [status.id, status]));
  const customerMeasurementById = new Map(customerMeasurements.map((measurement) => [measurement.id, measurement]));
  const standardSizeById = new Map(standardSizes.map((standardSize) => [standardSize.id, standardSize]));
  const workflowInstanceByItemId = new Map(workflowInstances.map((instance) => [instance.order_item_id, instance]));
  const attachmentsByItemId = orderItemAttachments.reduce((groups, attachment) => {
    const rows = groups.get(attachment.entity_id) ?? [];
    rows.push(attachment);
    groups.set(attachment.entity_id, rows);
    return groups;
  }, new Map<string, typeof orderItemAttachments>());
  const stagesByItemId = new Map<string, typeof stageInstances>();
  const activeLogByStageId = new Map(
    workLogs
      .filter((log) => log.status === "in_progress")
      .map((log) => [log.stage_instance_id, log])
  );

  stageInstances.forEach((stageInstance) => {
    const existing = stagesByItemId.get(stageInstance.order_item_id) ?? [];
    existing.push(stageInstance);
    stagesByItemId.set(stageInstance.order_item_id, existing);
  });

  const isShopify = order.source === "shopify";
  const localOrder = !isShopify && order.delivery_type ? { ...order, delivery_type: order.delivery_type } : null;
  const reference = order.reference_order_id?.trim();
  const sourceLabel = order.source === "other" && order.source_other ? order.source_other : order.source === "walk_in" ? "Walk-in" : order.source.replaceAll("_", " ");
  const deliveredBy = order.promised_delivery_date;
  const promisedDate = deliveredBy ? orderDateFormatter.format(new Date(deliveredBy)) : null;
  const canManageOrders = hasPermission(context.membership.role, "orders:manage");
  const canManageProduction = hasPermission(context.membership.role, "production:manage");
  const canAssignDelivery = isShopify && !order.delivery_type && shopifySummary?.held === false &&
    order.order_status !== "cancelled" && canManageOrders;
  const outstandingAmount = localOrderReceivable(order);
  const trackingPath = `/track/${order.tracking_token}`;
  const latestPayment = !isShopify ? payments[0] : undefined;
  const latestMessage = !isShopify ? orderMessages[0] : undefined;
  const effectivelyDeliveredItemIds = new Set(
    items
      // Delivery is recorded by the workflow transition, never inferred from editable stage names.
      .filter((item) => item.item_status === "delivered")
      .map((item) => item.id)
  );
  const deliveredItems = effectivelyDeliveredItemIds.size;
  const productionCompleteItems = items.filter(
    (item) => item.item_status === "completed" || effectivelyDeliveredItemIds.has(item.id)
  ).length;
  const fulfillmentLabel =
    deliveredItems === items.length && items.length
      ? "delivered"
      : deliveredItems > 0
        ? "partially_delivered"
        : productionCompleteItems === items.length && items.length
          ? "production_complete"
          : "in_progress";
  const displayOrderStatus =
    fulfillmentLabel === "delivered" || fulfillmentLabel === "partially_delivered"
      ? fulfillmentLabel
      : order.order_status;
  const productionStarted =
    items.some((item) => item.item_status !== "not_started") ||
    workflowInstances.some((instance) => instance.status !== "not_started") ||
    stageInstances.some((stage) =>
      ["in_progress", "paused", "completed", "skipped", "blocked"].includes(stage.status)
    ) ||
    workLogs.length > 0;
  const isFullyDelivered =
    order.order_status === "delivered" ||
    (items.length > 0 && items.every((item) => item.item_status === "delivered"));

  const customerMessages = localOrder && (
    <Card className="mb-4">
      <CardHeader>
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
          <div>
            <CardTitle>Queue a message</CardTitle>
            <CardDescription>
              Queue dry-run tracking links and payment reminders. Live WhatsApp/email sending is still disabled.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <OrderMessageDialog
              channel="whatsapp"
              customer={customer}
              order={localOrder}
              tenant={context.tenant}
              trackingUrl={trackingPath}
              triggerType="manual_tracking_link"
            />
            <OrderMessageDialog
              channel="email"
              customer={customer}
              order={localOrder}
              tenant={context.tenant}
              trackingUrl={trackingPath}
              triggerType="manual_tracking_link"
            />
            {outstandingAmount > 0 ? (
              <>
                <OrderMessageDialog
                  channel="whatsapp"
                  customer={customer}
                  order={localOrder}
                  tenant={context.tenant}
                  trackingUrl={trackingPath}
                  triggerType="manual_payment_reminder"
                />
                <OrderMessageDialog
                  channel="email"
                  customer={customer}
                  order={localOrder}
                  tenant={context.tenant}
                  trackingUrl={trackingPath}
                  triggerType="manual_payment_reminder"
                />
              </>
            ) : null}
          </div>
        </div>
      </CardHeader>
      {orderMessages.length ? (
        <CardContent className="border-t pt-4">
          <div className="space-y-3">
            <p className="text-sm font-medium">Recent message history</p>
            <div className="grid gap-3 lg:grid-cols-2">
              {orderMessages.slice(0, 4).map((message) => (
                <div key={message.id} className="rounded-md border bg-muted/10 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{messagePurpose(message.trigger_type)}</p>
                    <Badge variant="neutral">{message.status}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {message.channel} · {message.recipient_phone ?? message.recipient_email} · {new Date(message.created_at).toLocaleString("en-IN")}
                  </p>
                  <p className="mt-2 line-clamp-2 text-muted-foreground">{message.body_text}</p>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      ) : null}
    </Card>
  );

  return (
    <div className="mx-auto max-w-[84rem]">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Link href="/orders" className="inline-flex min-h-9 items-center font-medium underline underline-offset-4 hover:text-foreground">Orders</Link>
        <span aria-hidden="true">/</span>
        <span className="break-all" aria-current="page">{order.order_number}</span>
      </nav>
      <header className="mt-2 flex flex-wrap items-start justify-between gap-x-5 gap-y-4 border-b pb-5 sm:pb-6">
        <div className="min-w-0 space-y-2.5">
          <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
            {isShopify && reference ? `Shopify order ${reference}` : `Order ${order.order_number}`}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {reference && !isShopify && <p className="min-w-0 break-words">Reference <span className="font-medium text-foreground">{reference}</span></p>}
            <CustomerContextSheet customer={customer} measurements={customerMeasurements} orders={customerOrders} orderItems={customerOrderItems} currentOrderId={order.id} />
            {!isShopify && <span>{sourceLabel}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge value={displayOrderStatus} />
            {fulfillmentLabel === "production_complete" && <StatusBadge value={fulfillmentLabel} />}
            {!promisedDate && <Badge variant="warning">Promised date not set</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <PackingSlipSheet orderId={order.id} />
          {localOrder && canManageOrders && <>
            <AddOrderItemsDialog
              orderId={order.id}
              customerId={order.customer_id}
              orderStatus={order.order_status}
              isFullyDelivered={isFullyDelivered}
              productionStarted={productionStarted}
              itemTypes={itemTypes.filter((itemType) => itemType.is_active)}
              workflows={workflows.filter((workflow) => workflow.is_active)}
              measurements={customerMeasurements}
              measurementFields={measurementFields}
              standardSizes={standardSizes}
            />
            <EditOrderDialog
              order={localOrder}
              items={items}
              itemTypes={itemTypes}
              measurements={customerMeasurements}
              standardSizes={standardSizes}
            />
          </>}
        </div>
      </header>
      {referenceUpload === "partial" && <p role="status" className="mt-4 rounded-md border p-3 text-sm">
        Order created. Some reference images could not be saved. Add any missing images under Item attachments.
      </p>}
      {referenceUpload === "review" && <p role="status" className="mt-4 rounded-md border p-3 text-sm">
        Order recovered. Check Item attachments and add any reference images that are missing.
      </p>}
      {isShopify && shopifySummary?.held !== false ? <div role="alert" className="mt-5 rounded-md border border-destructive/30 p-4 text-sm">
        <p className="font-medium">Production is on hold for owner review</p>
        <p className="mt-1 text-muted-foreground">Shopify source changes require an owner decision. Existing assignments and history are preserved; new starts and completions are blocked.</p>
      </div> : null}
      <div className="grid gap-x-6 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,34%)] xl:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-5 pt-5">
          <section aria-labelledby="order-garments" className="space-y-3">
            <h2 id="order-garments" className="text-xl font-semibold tracking-tight">Garments</h2>
            <div className="divide-y border-b">
              {items.map((item) => {
                const itemStages = (stagesByItemId.get(item.id) ?? []).sort((a, b) => a.sequence_number - b.sequence_number);
                const workflowInstance = workflowInstanceByItemId.get(item.id);
                const currentStage =
                  itemStages.find((stage) => stage.id === workflowInstance?.current_stage_instance_id &&
                    !["completed", "skipped"].includes(stage.status)) ??
                  itemStages.find((stage) => ["ready_to_start", "in_progress", "paused", "blocked"].includes(stage.status)) ??
                  null;
                const activeLog = currentStage ? activeLogByStageId.get(currentStage.id) : null;
                const activeWorker = activeLog ? workerById.get(activeLog.worker_id) : null;
                const completedStageCount = itemStages.filter((stage) => stage.status === "completed").length;
                const customerStatus = item.customer_status_id ? customerStatusById.get(item.customer_status_id) : null;
                const effectiveItemStatus = effectivelyDeliveredItemIds.has(item.id) ? "delivered" : item.item_status;
                // The final stage's mapping is selected when it becomes ready, before delivery.
                const publicStatus = customerStatus && (!customerStatus.is_final_status || effectiveItemStatus === "delivered")
                  ? customerStatus.name
                  : effectiveItemStatus;
                const workflowComplete = workflowInstance?.status === "completed" ||
                  ["completed", "delivered"].includes(effectiveItemStatus) ||
                  (itemStages.length > 0 && itemStages.every((stage) => ["completed", "skipped"].includes(stage.status)));
                const internalStageLabel = currentStage
                  ? stageById.get(currentStage.stage_master_id)?.name ?? "Unknown"
                  : workflowComplete ? "Completed" : effectiveItemStatus === "not_started" ? "Not started" : "No active stage";
                const linkedMeasurement = item.customer_measurement_id ? customerMeasurementById.get(item.customer_measurement_id) : null;
                const linkedStandardSize = item.standard_size_id ? standardSizeById.get(item.standard_size_id) : null;
                const garmentSize = linkedStandardSize?.size_label ?? item.garment_size;
                const fitReference = linkedStandardSize
                  ? `${linkedStandardSize.size_label} standard size`
                  : linkedMeasurement
                    ? linkedMeasurement.reference_name?.trim() ||
                      (linkedMeasurement.item_type_id && itemTypeById.get(linkedMeasurement.item_type_id)?.name) ||
                      "Saved measurements"
                    : null;
                const attachments = attachmentsByItemId.get(item.id) ?? [];
                const linkedMeasurementEntries = linkedMeasurement ? getMeasurementEntries(linkedMeasurement.measurement_data_json) : [];
                const linkedStandardSizeEntries = linkedStandardSize ? getMeasurementEntries(linkedStandardSize.measurement_data_json) : [];
                const linkedMeasurementStandards = linkedMeasurement?.item_type_id
                  ? measurementFields
                      .filter((field) => field.item_type_id === linkedMeasurement.item_type_id)
                      .sort((a, b) => a.sort_order - b.sort_order)
                  : [];
                const linkedStandardSizeStandards = linkedStandardSize
                  ? measurementFields
                      .filter((field) => field.item_type_id === linkedStandardSize.item_type_id)
                      .sort((a, b) => a.sort_order - b.sort_order)
                  : [];
                const linkedMeasurementDisplayEntries = formatMeasurementEntries({
                  entries: linkedMeasurementEntries,
                  standards: linkedMeasurementStandards
                });
                const linkedStandardSizeDisplayEntries = formatMeasurementEntries({
                  entries: linkedStandardSizeEntries,
                  standards: linkedStandardSizeStandards
                });

                const catalogue = catalogueSnapshot(item.catalogue_snapshot);
                return (
                  <div key={item.id} className="min-w-0 py-3">
                    <div className="flex items-start gap-x-3 sm:gap-x-4">
                      {catalogue?.image && <CatalogueThumbnail image={catalogue.image} name="" />}
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="break-words text-base font-semibold sm:text-lg">{item.name} × {item.quantity}</h3>
                        {garmentSize && <p className="text-xs text-muted-foreground">Size {garmentSize}</p>}
                        {catalogue && <p className="break-words text-xs text-muted-foreground">
                          {['Shopify', catalogue.variant, catalogue.sku && `SKU ${catalogue.sku}`].filter(Boolean).join(' · ')}
                        </p>}
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <p className="min-w-0 break-words font-medium">{internalStageLabel}</p>
                          {(currentStage || internalStageLabel.toLowerCase() !== effectiveItemStatus.replaceAll("_", " ")) && (
                            <StatusBadge value={currentStage?.status ?? effectiveItemStatus} />
                          )}
                        </div>
                      </div>
                      {itemStages.length > 0 && (
                        <div className="shrink-0">
                          <Dialog
                            title={`${item.name} workflow`}
                            compactHeader
                            className="max-w-2xl"
                            placement="side"
                            trigger={
                              <span className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md border px-3 text-sm font-medium hover:bg-accent">
                                View workflow
                              </span>
                            }
                          >
                            <ItemWorkflowPanel
                              item={item}
                              order={order}
                              shopifySummary={shopifySummary}
                              workflow={workflowById.get(item.workflow_id) ?? null}
                              workflows={workflows}
                              itemType={itemTypeById.get(item.item_type_id) ?? null}
                              workflowInstance={workflowInstance ?? null}
                              stageInstances={itemStages}
                              workflowStages={workflowStages.filter((workflowStage) => workflowStage.workflow_id === item.workflow_id)}
                              stages={stageMasters}
                              workers={workers}
                              workerWorkgroups={workerWorkgroups}
                              stageWorkgroups={stageWorkgroups}
                              workgroups={workgroups}
                              workLogs={workLogs.filter((log) => log.order_item_id === item.id)}
                              contributionRules={contributionRules.filter((rule) => rule.item_type_id === item.item_type_id)}
                              contributionCorrections={contributionCorrections.filter((correction) => correction.order_item_id === item.id)}
                              canManageProduction={canManageProduction}
                              canCorrectCompletedContributions={context.membership.role === "owner_admin"}
                              canViewContributionAmounts={context.membership.role === "owner_admin"}
                              history={itemHistory.filter((event) => event.order_item_id === item.id)}
                              linkedMeasurement={linkedMeasurement ?? null}
                              linkedStandardSize={linkedStandardSize ?? null}
                              variant="pane"
                            />
                          </Dialog>
                        </div>
                      )}
                    </div>
                    {itemStages.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <div className="flex w-36 max-w-full gap-1 sm:w-44" aria-hidden="true">
                          {itemStages.map((stage) => (
                            <span key={stage.id} className={`h-1.5 min-w-0 flex-1 rounded-full ${stage.status === "completed" ? "bg-emerald-700 dark:bg-emerald-400" : "bg-muted-foreground/20"}`} />
                          ))}
                        </div>
                        <span className="text-sm text-muted-foreground">{completedStageCount} of {itemStages.length} stages complete</span>
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm text-muted-foreground">
                      {currentStage && <p className="min-w-0 break-words">{activeWorker ? `Assigned to ${activeWorker.name}` : "Worker unassigned"}</p>}
                      {fitReference && <p className="min-w-0 break-words">Fit · {fitReference}</p>}
                      {attachments.length > 0 && <p>{attachments.length} {attachments.length === 1 ? "attachment" : "attachments"}</p>}
                    </div>
                    <details className="mt-1">
                      <summary className="min-h-9 cursor-pointer py-2 text-sm text-muted-foreground hover:text-foreground">Garment details</summary>
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
                      <ItemTypeIcon
                        emoji={itemTypeById.get(item.item_type_id)?.icon_emoji}
                        kind={itemTypeById.get(item.item_type_id)?.icon_kind}
                        name={itemTypeById.get(item.item_type_id)?.icon_name}
                        color={itemTypeById.get(item.item_type_id)?.icon_color}
                      />
                      {itemTypeById.get(item.item_type_id)?.name ?? "Unknown type"} · {workflowById.get(item.workflow_id)?.name ?? "Unknown workflow"}
                    </p>
                    {item.description && <p className="mt-2 break-words text-sm text-muted-foreground">{item.description}</p>}
                    <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="font-medium">Internal stage</p>
                        <p className="text-muted-foreground">
                          {internalStageLabel}
                        </p>
                      </div>
                      <div>
                        <p className="font-medium">Assigned worker</p>
                        <p className="text-muted-foreground">{activeWorker?.name ?? "None"}</p>
                      </div>
                      <div>
                        <p className="font-medium">Public status</p>
                        <p className="text-muted-foreground">{publicStatus.replaceAll("_", " ")}</p>
                      </div>
                      <div>
                        <p className="font-medium">Expected</p>
                        <p className="text-muted-foreground">{item.expected_completion_date ?? "not set"}</p>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                      <p className="text-muted-foreground">Qty {item.quantity}</p>
                      <p className="text-muted-foreground">Final ₹{formatMoney(item.final_price)}</p>
                      <p className="text-muted-foreground">
                        Delivery {item.delivery_type_override?.replace("_", " ") ?? "uses order"}
                      </p>
                    </div>
                    {linkedStandardSize || linkedMeasurement ? (
                      <div className="mt-4 rounded-md border bg-muted/20 p-3 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">Fit reference</p>
                            <p className="text-muted-foreground">
                              {fitReference}
                            </p>
                          </div>
                          {linkedStandardSize ? (
                            <span className="rounded-full bg-neutral-950 px-2 py-1 text-xs text-white">standard</span>
                          ) : linkedMeasurement?.is_default ? (
                            <span className="rounded-full bg-neutral-950 px-2 py-1 text-xs text-white">default</span>
                          ) : null}
                        </div>
                        {linkedStandardSizeDisplayEntries.length || linkedMeasurementDisplayEntries.length ? (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {(linkedStandardSize ? linkedStandardSizeDisplayEntries : linkedMeasurementDisplayEntries).slice(0, 6).map(({ key, label, unit, value }) => (
                              <div key={key} className="rounded-md bg-background px-2 py-1 text-xs">
                                <span className="font-medium">{label}</span>
                                <span className="text-muted-foreground">
                                  : {value}
                                  {unit ? ` ${unit}` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                        {linkedMeasurement?.notes ? <p className="mt-2 text-xs text-muted-foreground">{linkedMeasurement.notes}</p> : null}
                      </div>
                    ) : null}
                    <div className="mt-4">
                      <AttachmentPanel
                        attachments={attachments}
                        description="Design references, measurement photos, fabric notes, and item-level files for staff."
                        entityId={item.id}
                        entityType="order_item"
                        title="Item attachments"
                      />
                    </div>
                    {itemStages.length ? (
                      <div className="mt-4 overflow-x-auto">
                        <div className="flex min-w-max gap-2">

                            {itemStages.map((stage) => (
                              <div key={stage.id} className="w-40 rounded-md border bg-background p-2">
                                <div className="space-y-2">
                                  <p className="line-clamp-2 text-xs font-medium">
                                    {stage.sequence_number}. {stageById.get(stage.stage_master_id)?.name ?? "Stage"}
                                  </p>
                                  <StageStatusIndicator status={stage.status} />
                                </div>
                              </div>
                            ))}
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-muted-foreground">Workflow stages are not initialized for this item yet.</p>
                    )}
                    {item.notes ? <p className="mt-3 text-sm text-muted-foreground">{item.notes}</p> : null}
                    </details>
                  </div>
                );
              })}
              {!items.length ? <p className="text-sm text-muted-foreground">No items on this order.</p> : null}
            </div>
            {sourceCustomizations.length > 0 && <div className="space-y-2 text-sm">
              <h3 className="font-semibold">Shopify customizations</h3>
              <ul className="space-y-2">
                {sourceCustomizations.map((line) => (
                  <li key={line.id} className="break-words">
                    <p className="font-medium">{line.title}</p>
                    <dl className="text-muted-foreground">
                      {line.properties.map((property, index) => (
                        <div key={index}><dt className="inline font-medium">{property.name} </dt><dd className="inline">{property.value}</dd></div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </div>}
          </section>
          <section aria-labelledby="order-delivery" className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div className="min-w-0 space-y-1">
              <h2 id="order-delivery" className="text-xl font-semibold tracking-tight">Delivery</h2>
              <p className="break-words text-sm">
                {order.delivery_type ? <span className="capitalize">{order.delivery_type.replaceAll("_", " ")}</span>
                  : <span className="font-medium text-amber-800 dark:text-amber-300">Not assigned</span>}
                <span className="text-muted-foreground"> · {promisedDate ? `Promised ${promisedDate}` : "Promised date not set"}</span>
              </p>
              {order.delivery_address && <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{order.delivery_address}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {canAssignDelivery && <ShopifyDeliveryAssignment orderId={order.id} />}
              {localOrder && !promisedDate && canManageOrders && !isFullyDelivered && order.order_status !== "cancelled" && (
                <EditOrderDialog
                  order={localOrder}
                  items={items}
                  itemTypes={itemTypes}
                  measurements={customerMeasurements}
                  standardSizes={standardSizes}
                  entryPoint="promisedDate"
                />
              )}
              {!isShopify && <Button asChild variant="link" className="px-1 underline underline-offset-4"><Link href={trackingPath}>Open tracking</Link></Button>}
            </div>
          </section>
        </div>

        <aside aria-label="Order summary" className="min-w-0 border-b py-5 xl:col-start-2 xl:row-start-1 xl:row-span-2 xl:border-b-0 xl:border-l xl:pl-6">
          <div className="space-y-4 xl:sticky xl:top-24">
            <h2 className="text-xl font-semibold tracking-tight">Order summary</h2>
            <dl className="text-sm tabular-nums [&>div]:py-2 [&>div+div]:border-t">
              {isShopify ? <>
                {shopifyPayment?.availability === "available" ? <>
                  <div className="flex justify-between gap-3"><dt>Shopify total</dt><dd className="break-words text-right font-medium">{shopifyPayment.currency} {shopifyPayment.amounts.total}</dd></div>
                  <div className="flex justify-between gap-3"><dt>Shopify payment</dt><dd className="text-right font-medium">{shopifyPayment.statusLabel}</dd></div>
                </> : <div className="flex justify-between gap-3"><dt>Shopify payment</dt><dd className="text-right">Unavailable</dd></div>}
              </> : <>
                <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>{formatRupees(order.subtotal)}</dd></div>
                {order.discount_amount > 0 && <div className="flex justify-between gap-3"><dt>Discount</dt><dd>{formatRupees(order.discount_amount)}</dd></div>}
                <div className="flex justify-between gap-3"><dt>GST</dt><dd>{formatRupees(order.gst_amount)}</dd></div>
                <div className="flex justify-between gap-3 font-medium"><dt>Total</dt><dd>{formatRupees(order.total_amount)}</dd></div>
                <div className="flex justify-between gap-3"><dt>Paid</dt><dd>{formatRupees(order.amount_paid)}</dd></div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 font-semibold">
                  <dt className="text-base">Balance due</dt><dd className="text-xl tracking-tight">{formatRupees(outstandingAmount)}</dd>
                </div>
              </>}
            </dl>
            {!isShopify && canManageOrders && outstandingAmount > 0 && (
              <AddPaymentDialog orderId={order.id} outstandingAmount={outstandingAmount} paymentModes={paymentModes} />
            )}
            {latestPayment && (
              <p className="break-words text-sm text-muted-foreground">
                Last payment · {formatRupees(latestPayment.amount)}
                {latestPayment.payment_mode_id && paymentModeById.has(latestPayment.payment_mode_id)
                  ? ` via ${paymentModeById.get(latestPayment.payment_mode_id)?.name}`
                  : null}
                {" · "}{orderDateFormatter.format(new Date(latestPayment.payment_date))}
              </p>
            )}
            <details>
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium underline underline-offset-4">{isShopify ? "Shopify payment details" : "View payment history"}</summary>
              {isShopify ? <ShopifyPaymentPanel payment={shopifyPayment ?? { availability: "unavailable" }} /> : (
              <div className="space-y-4 pb-4 text-sm">
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Subtotal</p>
                    <p className="text-muted-foreground">₹{formatMoney(order.subtotal)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Discount</p>
                    <p className="text-muted-foreground">₹{formatMoney(order.discount_amount)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Total</p>
                    <p className="text-muted-foreground">₹{formatMoney(order.total_amount)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">GST treatment</p>
                    <p className="text-muted-foreground">{gstTreatmentLabels[order.gst_treatment]}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Taxable</p>
                    <p className="text-muted-foreground">₹{formatMoney(order.taxable_amount)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">GST</p>
                    <p className="text-muted-foreground">
                      ₹{formatMoney(order.gst_amount)}
                      {order.gst_rate > 0 ? ` at ${order.gst_rate}%` : ""}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Paid</p>
                    <p className="text-muted-foreground">₹{formatMoney(order.amount_paid)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Outstanding</p>
                    <p className="text-muted-foreground">₹{formatMoney(outstandingAmount)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Status</p>
                    <StatusBadge value={order.payment_status} />
                  </div>
                </div>
                <Separator />
                <div className="overflow-hidden rounded-md border">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">Date</th>
                        <th className="px-3 py-2 font-medium">Mode</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.slice(0, 4).map((payment) => (
                        <tr key={payment.id} className="border-t">
                          <td className="px-3 py-2">{payment.payment_date}</td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {payment.payment_mode_id ? paymentModeById.get(payment.payment_mode_id)?.name ?? "Unknown" : "No mode"}
                          </td>
                          <td className="px-3 py-2 text-right font-medium">₹{formatMoney(payment.amount)}</td>
                        </tr>
                      ))}
                      {!payments.length ? (
                        <tr>
                          <td className="px-3 py-3 text-muted-foreground" colSpan={3}>
                            No payments recorded yet.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                {payments.length > 4 ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium underline-offset-4 hover:underline">Transaction log</summary>
                    <div className="mt-3 space-y-2">
                      {payments.map((payment) => (
                        <div key={payment.id} className="rounded-md border p-3">
                          <div className="flex justify-between gap-3">
                            <p className="font-medium">₹{formatMoney(payment.amount)}</p>
                            <p className="text-muted-foreground">{payment.payment_date}</p>
                          </div>
                          <p className="text-muted-foreground">
                            {payment.payment_mode_id ? paymentModeById.get(payment.payment_mode_id)?.name ?? "Unknown mode" : "No mode"}
                            {payment.reference_number ? ` · ${payment.reference_number}` : ""}
                          </p>
                          {payment.notes ? <p className="text-muted-foreground">{payment.notes}</p> : null}
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}
              </div>

              )}
            </details>
          </div>
        </aside>
        <div className="min-w-0 xl:col-start-1">
          {!isShopify && <details className="group border-b">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-4 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <span className="block text-xl font-semibold tracking-tight">Customer messages</span>
                {latestMessage && <span className="mt-1 block break-words text-sm text-muted-foreground">
                  Last update · {messagePurpose(latestMessage.trigger_type)} · {latestMessage.status.replaceAll("_", " ")}
                </span>}
              </span>
              <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            {customerMessages}
          </details>}
          <details className="border-b">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Order information</summary>
            <dl className="grid gap-4 pb-4 text-sm sm:grid-cols-3">
              <div><dt className="text-muted-foreground">Order date</dt><dd>{order.order_date}</dd></div>
              <div><dt className="text-muted-foreground">Production complete</dt><dd>{productionCompleteItems}/{items.length} garments</dd></div>
              <div><dt className="text-muted-foreground">Delivered</dt><dd>{deliveredItems}/{items.length} garments</dd></div>
              {isShopify && <div><dt className="text-muted-foreground">Production merchandise</dt><dd>{formatRupees(order.total_amount)} · excludes shipping and tax</dd></div>}
              {order.notes && <div className="sm:col-span-3"><dt className="text-muted-foreground">Notes</dt><dd className="whitespace-pre-wrap break-words">{order.notes}</dd></div>}
            </dl>
          </details>
          {retainedSource && <details className="border-b">
            <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Shopify order details</summary>
            <ShopifyImportedOrder order={retainedSource} embedded />
          </details>}
        </div>
      </div>
    </div>
  );
}
