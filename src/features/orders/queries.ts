import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireTenantContext } from "@/lib/tenant/context";
import { getAttachmentsForEntities } from "@/features/attachments/queries";
import type { ItemHistory, ItemStageInstance, ItemStageWorkLog } from "@/types/database";
import { getShopifyOperationalSummaries } from "./shopify-operational";
import { getShopifyPaymentDisplay } from "./shopify-payments";
import { shopifyCommercialReadScope, shopifyCommercialSummarySchema } from "./shopify-commercial";

export async function getOrdersPageData(search?: string | null, filters: {
  source?: string; status?: string; payment?: string; view?: string; page?: number;
} = {}) {
  const context = await requireTenantContext();
  const supabase = createSupabaseServiceRoleClient();
  const trimmedSearch = search?.trim();

  const selected = (value?: string) => !value || value === "all" ? null : value;
  const commercialScope = await shopifyCommercialReadScope(context.tenant.id, context.membership.role, context.membership.clerk_user_id);
  const page = commercialScope && Number.isInteger(filters.page) && (filters.page ?? 0) >= 1 && (filters.page ?? 0) <= 201 ? filters.page! : 1;
  const listArguments = {
    p_tenant_id: context.tenant.id,
    p_search: trimmedSearch || null,
    p_source: selected(filters.source),
    p_status: selected(filters.status),
    p_payment: selected(filters.payment),
    p_view: filters.view ?? "all",
    p_limit: 50,
  };
  const orders = commercialScope
    ? await supabase.rpc("list_shopify_commercial_orders", { ...listArguments, ...commercialScope, p_limit: 51, p_offset: (page - 1) * 50 })
    : await supabase.rpc("list_operational_orders", listArguments);
  if (orders.error) throw new Error("Unable to load orders. Please try again.");
  const hasNextPage = commercialScope !== null && page < 201 && (orders.data?.length ?? 0) > 50;
  const pageLimitReached = commercialScope !== null && page === 201 && (orders.data?.length ?? 0) > 50;
  const listedOrders = (orders.data ?? []).slice(0, 50);
  const orderIds = listedOrders.map(order => order.id);
  const customerIds = Array.from(new Set(listedOrders.map(order => order.customer_id).filter((id): id is string => typeof id === "string")));
  const importedIds = listedOrders.filter(order => order.source === "shopify").map(order => order.id);
  const [customers, orderItems, commercialResult] = await Promise.all([
    customerIds.length ? supabase
      .from("customers")
      .select("id, name, phone")
      .eq("tenant_id", context.tenant.id)
      .in("id", customerIds)
      .is("deleted_at", null)
      .order("name") : Promise.resolve({ data: [], error: null }),
    orderIds.length ? supabase
      .from("operational_order_items")
      .select("id, order_id, item_status")
      .eq("tenant_id", context.tenant.id)
      .in("order_id", orderIds)
      .is("deleted_at", null)
      : Promise.resolve({ data: [], error: null }),
    commercialScope && importedIds.length ? supabase.rpc("read_shopify_commercial_summaries", { ...commercialScope, p_order_ids: importedIds })
      : Promise.resolve({ data: [], error: null }),
  ]);

  for (const result of [orders, customers, orderItems, commercialResult]) {
    if (result.error) {
      throw new Error(`Unable to load orders: ${result.error.message}`);
    }
  }

  const orderItemIds = (orderItems.data ?? []).map((item) => item.id);
  const stageInstances = orderItemIds.length
    ? await supabase
        .from("item_stage_instances")
        .select("id, order_item_id, status")
        .eq("tenant_id", context.tenant.id)
        .in("order_item_id", orderItemIds)
        .is("deleted_at", null)
    : { data: [], error: null };

  if (stageInstances.error) {
    throw new Error(`Unable to load order progress: ${stageInstances.error.message}`);
  }

  const shopifySummaries = await getShopifyOperationalSummaries(supabase, context.tenant.id, listedOrders.filter(order => order.source === "shopify").map(order => order.id));
  return {
    context,
    page, hasNextPage, pageLimitReached,
    shopifyCommercialSummaries: shopifyCommercialSummarySchema.parse(commercialResult.data),
    shopifySummaries,
    orders: listedOrders,
    customers: customers.data ?? [],
    orderItems: orderItems.data ?? [],
    stageInstances: stageInstances.data ?? [],
    search: trimmedSearch ?? ""
  };
}

export async function getNewOrderPageData(customerId?: string) {
  const context = await requireTenantContext();
  const supabase = createSupabaseServiceRoleClient();

  const [customers, itemTypes, workflows, paymentModes, customerMeasurements, measurementFields, standardSizes] = await Promise.all([
    supabase
      .from("customers")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("item_types")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("workflows")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("payment_modes")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("customer_measurements")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .is("deleted_at", null)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabase
      .from("item_type_measurement_fields")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("sort_order"),
    supabase
      .from("item_type_standard_sizes")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("sort_order")
  ]);

  for (const result of [customers, itemTypes, workflows, paymentModes, customerMeasurements, measurementFields, standardSizes]) {
    if (result.error) {
      throw new Error(`Unable to load new order data: ${result.error.message}`);
    }
  }

  const recentCustomers = customers.data ?? [];
  const requestedCustomer = z.string().uuid().safeParse(customerId);
  if (requestedCustomer.success && !recentCustomers.some((customer) => customer.id === requestedCustomer.data)) {
    const selected = await supabase.from("customers").select("*").eq("tenant_id", context.tenant.id)
      .eq("id", requestedCustomer.data).is("deleted_at", null).maybeSingle();
    if (selected.error) throw new Error(`Unable to load the selected customer: ${selected.error.message}`);
    if (selected.data) recentCustomers.unshift(selected.data);
  }

  return {
    context,
    customers: recentCustomers,
    itemTypes: itemTypes.data ?? [],
    workflows: workflows.data ?? [],
    paymentModes: paymentModes.data ?? [],
    customerMeasurements: customerMeasurements.data ?? [],
    measurementFields: measurementFields.data ?? [],
    standardSizes: standardSizes.data ?? []
  };
}

export async function getOrderDetailPageData(orderId: string) {
  const context = await requireTenantContext();
  const supabase = createSupabaseServiceRoleClient();
  const canViewContributionAmounts = context.membership.role === "owner_admin";

  const order = await supabase
    .from("operational_orders")
    .select("*")
    .eq("tenant_id", context.tenant.id)
    .eq("id", orderId)
    .is("deleted_at", null)
    .maybeSingle();

  if (order.error) {
    throw new Error(`Unable to load order: ${order.error.message}`);
  }

  if (!order.data) {
    notFound();
  }

  const [customer, items, payments, itemTypes, workflows, paymentModes, customerOrders, customerMeasurements, measurementFields, standardSizes] = await Promise.all([
    supabase
      .from("customers")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("id", order.data.customer_id)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("order_items")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("order_id", order.data.id)
      .is("deleted_at", null)
      .order("created_at"),
    supabase
      .from("order_payments")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("order_id", order.data.id)
      .is("deleted_at", null)
      .order("payment_date", { ascending: false }),
    supabase.from("item_types").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
    supabase.from("workflows").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
    supabase.from("payment_modes").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
    supabase
      .from("local_operational_orders")
      .select("id, order_number, order_date, promised_delivery_date, total_amount, amount_paid, payment_status, order_status")
      .eq("tenant_id", context.tenant.id)
      .eq("customer_id", order.data.customer_id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("customer_measurements")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("customer_id", order.data.customer_id)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(8),
    supabase
      .from("item_type_measurement_fields")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("sort_order"),
    supabase
      .from("item_type_standard_sizes")
      .select("*")
      .eq("tenant_id", context.tenant.id)
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("sort_order")
  ]);

  for (const result of [customer, items, payments, itemTypes, workflows, paymentModes, customerOrders, customerMeasurements, measurementFields, standardSizes]) {
    if (result.error) {
      throw new Error(`Unable to load order detail: ${result.error.message}`);
    }
  }

  const itemIds = (items.data ?? []).map((item) => item.id);
  const orderItemAttachments = await getAttachmentsForEntities({
    tenantId: context.tenant.id,
    entityType: "order_item",
    entityIds: itemIds
  });
  const orderMessages = await supabase
    .from("communication_message_queue")
    .select("*")
    .eq("tenant_id", context.tenant.id)
    .eq("order_id", order.data.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(10);

  if (orderMessages.error) {
    throw new Error(`Unable to load order messages: ${orderMessages.error.message}`);
  }

  const customerOrderIds = (customerOrders.data ?? []).map((customerOrder) => customerOrder.id);
  const stageInstancesPromise = canViewContributionAmounts
    ? supabase.from("item_stage_instances").select("*").eq("tenant_id", context.tenant.id).in("order_item_id", itemIds).is("deleted_at", null).order("sequence_number")
    : supabase.from("item_stage_instances")
      .select("id, tenant_id, workflow_instance_id, order_item_id, workflow_stage_id, stage_master_id, sequence_number, status, planned_start_at, planned_end_at, started_at, completed_at, customer_status_id, notes, effort_tracking_mode_snapshot, contribution_revision, created_at, updated_at, created_by, updated_by, deleted_at")
      .eq("tenant_id", context.tenant.id).in("order_item_id", itemIds).is("deleted_at", null).order("sequence_number");
  const workLogsPromise = canViewContributionAmounts
    ? supabase.from("item_stage_work_logs").select("*").eq("tenant_id", context.tenant.id).in("order_item_id", itemIds).is("deleted_at", null).order("created_at", { ascending: false })
    : supabase.from("item_stage_work_logs")
      .select("id, tenant_id, stage_instance_id, order_item_id, worker_id, workgroup_id, started_at, paused_at, resumed_at, completed_at, duration_minutes, credited_units, credited_minutes, status, notes, created_by, created_at, updated_at, updated_by, deleted_at")
      .eq("tenant_id", context.tenant.id).in("order_item_id", itemIds).is("deleted_at", null).order("created_at", { ascending: false });
  const contributionRulesPromise = canViewContributionAmounts
    ? supabase.from("item_type_stage_contribution_rules").select("*").eq("tenant_id", context.tenant.id).eq("is_active", true).is("deleted_at", null)
    : Promise.resolve({ data: [], error: null });
  const itemHistoryPromise = canViewContributionAmounts
    ? supabase.from("item_history").select("*").eq("tenant_id", context.tenant.id).in("order_item_id", itemIds).order("created_at", { ascending: false }).limit(80)
    : supabase.from("item_history").select("id, tenant_id, order_item_id, event_type, notes, created_by, created_at").eq("tenant_id", context.tenant.id).in("order_item_id", itemIds).order("created_at", { ascending: false }).limit(80);
  const [workflowInstances, stageInstances, workflowStages, stageMasters, workLogs, workers, workerWorkgroups, stageWorkgroups, workgroups, contributionRules, contributionCorrections, itemHistory, customerStatuses, customerOrderItems] = itemIds.length
    ? await Promise.all([
        supabase
          .from("item_workflow_instances")
          .select("*")
          .eq("tenant_id", context.tenant.id)
          .in("order_item_id", itemIds)
          .is("deleted_at", null),
        stageInstancesPromise,
        supabase.from("workflow_stages").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
        supabase.from("stage_master").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
        workLogsPromise,
        supabase.from("workers").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
        supabase.from("worker_workgroups").select("*").eq("tenant_id", context.tenant.id),
        supabase.from("stage_workgroups").select("*").eq("tenant_id", context.tenant.id),
        supabase.from("workgroups").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
        contributionRulesPromise,
        supabase
          .from("item_stage_contribution_corrections")
          .select("id, tenant_id, stage_instance_id, order_item_id, reason, created_by, created_at")
          .eq("tenant_id", context.tenant.id)
          .in("order_item_id", itemIds)
          .order("created_at", { ascending: false })
          .limit(100),
        itemHistoryPromise,
        supabase.from("customer_statuses").select("*").eq("tenant_id", context.tenant.id).is("deleted_at", null),
        customerOrderIds.length
          ? supabase
              .from("order_items")
              .select("id, order_id")
              .eq("tenant_id", context.tenant.id)
              .in("order_id", customerOrderIds)
              .is("deleted_at", null)
          : Promise.resolve({ data: [], error: null })
      ])
    : await Promise.resolve([
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null }
      ]);

  for (const result of [workflowInstances, stageInstances, workflowStages, stageMasters, workLogs, workers, workerWorkgroups, stageWorkgroups, workgroups, contributionRules, contributionCorrections, itemHistory, customerStatuses, customerOrderItems]) {
    if (result.error) {
      throw new Error(`Unable to load order production detail: ${result.error.message}`);
    }
  }

  const [shopifySummary] = order.data.source === "shopify" ? await getShopifyOperationalSummaries(supabase, context.tenant.id, [order.data.id]) : [];
  const shopifyPayment = order.data.source === "shopify"
    ? await getShopifyPaymentDisplay(supabase, context.tenant.id, context.membership.clerk_user_id, order.data.id)
    : null;
  return {
    context,
    shopifySummary: shopifySummary ?? null,
    shopifyPayment,
    order: order.data,
    customer: customer.data,
    items: items.data ?? [],
    payments: payments.data ?? [],
    itemTypes: itemTypes.data ?? [],
    workflows: workflows.data ?? [],
    paymentModes: paymentModes.data ?? [],
    workflowInstances: workflowInstances.data ?? [],
    stageInstances: canViewContributionAmounts ? (stageInstances.data ?? []) as ItemStageInstance[] : (stageInstances.data ?? []).map((stage): ItemStageInstance => ({
      ...stage,
      contribution_rule_id_snapshot: null,
      contribution_method_snapshot: null,
      contribution_rate_snapshot: null,
      contribution_allocation_basis_snapshot: null,
      contribution_item_value_snapshot: null,
      contribution_pool_snapshot: null,
    })),
    workflowStages: workflowStages.data ?? [],
    stageMasters: stageMasters.data ?? [],
    workLogs: canViewContributionAmounts ? (workLogs.data ?? []) as ItemStageWorkLog[] : (workLogs.data ?? []).map((log): ItemStageWorkLog => ({ ...log, calculated_contribution_amount: 0 })),
    workers: workers.data ?? [],
    workerWorkgroups: workerWorkgroups.data ?? [],
    stageWorkgroups: stageWorkgroups.data ?? [],
    workgroups: workgroups.data ?? [],
    contributionRules: contributionRules.data ?? [],
    contributionCorrections: contributionCorrections.data ?? [],
    itemHistory: canViewContributionAmounts ? (itemHistory.data ?? []) as ItemHistory[] : (itemHistory.data ?? []).map((event): ItemHistory => ({ ...event, new_value_json: null, old_value_json: null })),
    customerStatuses: customerStatuses.data ?? [],
    customerOrders: customerOrders.data ?? [],
    customerOrderItems: customerOrderItems.data ?? [],
    customerMeasurements: customerMeasurements.data ?? [],
    measurementFields: measurementFields.data ?? [],
    orderItemAttachments,
    orderMessages: orderMessages.data ?? [],
    standardSizes: standardSizes.data ?? []
  };
}
