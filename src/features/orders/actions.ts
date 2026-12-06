"use server";

import { createHash, randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";

import { assertPermission } from "@/lib/permissions/roles";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireTenantContext } from "@/lib/tenant/context";
import { allocateOrderDiscount, calculateOrderTotals, discountAmount as resolveDiscount, readDiscount, validDiscount } from "@/features/orders/totals";
import { orderReferenceImages, referenceImagesError } from "@/features/orders/reference-images";
import { garmentSizes } from "./garment-sizes";
import type { DeliveryType, GstTreatment, Json, OrderSource } from "@/types/database";

export type FormActionState = {
  ok: boolean;
  message: string | null;
};

export type CreateOrderFormState = FormActionState & {
  reviewOrders: boolean;
  retryOrder?: boolean;
};

const optionalText = z
  .string()
  .trim()
  .transform((value) => (value.length ? value : null));

const orderSourceSchema = z.enum(["walk_in", "shopify_manual", "whatsapp", "other"]);
const deliveryTypeSchema = z.enum(["store_pickup", "self_delivery", "courier"]);
const gstTreatmentSchema = z.enum(["taxable_exclusive", "taxable_inclusive", "exempt_or_nil", "non_gst", "not_applicable"]);
const maxOrderMoney = 9_999_999_999.99;
const maxItemQuantity = 2_147_483_647;

const initialPaymentDetailsSchema = z.object({
  initialPaymentModeId: optionalText.pipe(z.string().uuid().nullable()),
  initialPaymentDate: optionalText.pipe(z.string().date().nullable()),
  initialPaymentReference: optionalText,
  initialPaymentNotes: optionalText
});

class InvalidInitialPayment extends Error {}
class InvalidOrderInput extends Error {}
class OrderRequestConflict extends Error {}
const orderCreationResult = z.object({ order_id: z.string().uuid(), item_ids: z.array(z.string().uuid()), replayed: z.boolean().default(true) });

const createOrderSchema = z.object({
  referenceOrderId: optionalText,
  source: orderSourceSchema,
  sourceOther: z.string().trim().max(120),
  customerId: z.string().uuid("Select a customer from the search results before creating the order."),
  orderDate: z.string().date(),
  promisedDeliveryDate: optionalText.pipe(z.string().date().nullable()),
  deliveryType: deliveryTypeSchema,
  deliveryAddress: optionalText,
  orderGstTreatment: gstTreatmentSchema.default("not_applicable"),
  orderGstRate: z.coerce.number().min(0).max(100),
  notes: optionalText,
  initialPaymentAmount: z.coerce.number().finite().min(0).multipleOf(0.01),
  items: z.array(
    z.object({
      rowId: z.string().min(1).max(100),
      catalogueId: z.string().regex(/^gid:\/\/shopify\/ProductVariant\/[1-9][0-9]{0,31}$/).nullable(),
      itemTypeId: z.string().uuid(),
      customerMeasurementId: z.string().uuid().nullable(),
      standardSizeId: z.string().uuid().nullable(),
      garmentSize: z.enum(garmentSizes).nullable(),
      name: z.string().trim().min(1),
      description: z.string().nullable(),
      color: z.string().nullable(),
      quantity: z.number().int().positive().max(maxItemQuantity),
      unitPrice: z.number().min(0).max(maxOrderMoney).multipleOf(0.01),
      discountAmount: z.number().min(0),
      workflowId: z.string().uuid(),
      expectedCompletionDate: z.string().date().nullable(),
      deliveryTypeOverride: deliveryTypeSchema.nullable(),
      notes: z.string().nullable()
    })
  ).min(1, "Add at least one order item.")
});

const recordOrderPaymentSchema = z.object({
  orderId: z.string().uuid(),
  amount: z.coerce.number().positive("Payment amount must be greater than zero."),
  paymentModeId: optionalText,
  paymentDate: z.string().min(1, "Payment date is required."),
  referenceNumber: optionalText,
  notes: optionalText
});

const updateOrderDetailsSchema = z.object({
  orderId: z.string().uuid(),
  referenceOrderId: optionalText,
  source: orderSourceSchema,
  sourceOther: z.string().trim().max(120).optional(),
  orderDate: z.string().min(1, "Order date is required."),
  promisedDeliveryDate: optionalText,
  deliveryType: deliveryTypeSchema,
  deliveryAddress: optionalText,
  notes: optionalText
});

const updateOrderItemSchema = z.object({
  orderItemId: z.string().uuid(),
  name: z.string().trim().min(1, "Item name is required."),
  description: optionalText,
  color: optionalText,
  expectedCompletionDate: optionalText,
  deliveryTypeOverride: deliveryTypeSchema.nullable(),
  customerMeasurementId: z.string().uuid().nullable(),
  standardSizeId: z.string().uuid().nullable(),
  garmentSize: z.enum(garmentSizes).nullable().optional(),
  notes: optionalText
});

const addItemsToExistingOrderSchema = z.object({
  orderId: z.string().uuid("The order reference is invalid."),
  idempotencyKey: z.string().uuid("The save request is invalid. Reopen the dialog and try again."),
  items: createOrderSchema.shape.items.min(1)
});

function getActionErrorMessage(error: unknown) {
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => issue.message).join(" ");
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Something went wrong. Please try again.";
}

function getAddItemsErrorMessage(error: unknown) {
  const message = getActionErrorMessage(error);

  if (message.includes("ORDER_CANCELLED")) {
    return "Items cannot be added to a cancelled order.";
  }

  if (message.includes("ORDER_FULLY_DELIVERED")) {
    return "Items cannot be added after the order is fully delivered.";
  }

  if (message.includes("ORDER_NOT_FOUND")) {
    return "This order is unavailable or belongs to another tenant.";
  }

  if (message.includes("ORDER_NOT_LEGACY_ITEM_RUNTIME")) {
    return "This order uses a different production runtime and cannot accept Boutique items.";
  }

  if (message.includes("ITEM_TYPE_NOT_FOUND")) {
    return "One of the selected item types is no longer available.";
  }

  if (message.includes("WORKFLOW_NOT_FOUND")) {
    return "One of the selected workflows is no longer available.";
  }

  if (message.includes("WORKFLOW_ITEM_TYPE_MISMATCH")) {
    return "A selected workflow does not match its item type.";
  }

  if (message.includes("WORKFLOW_HAS_NO_ACTIVE_STAGES") || message.includes("WORKFLOW_STAGE_REFERENCE_INVALID")) {
    return "A selected workflow is not ready for production. Check its active stages and try again.";
  }

  if (message.includes("MEASUREMENT_CUSTOMER_MISMATCH")) {
    return "A selected measurement does not belong to this order customer.";
  }

  if (message.includes("MEASUREMENT_ITEM_TYPE_MISMATCH")) {
    return "A selected customer measurement does not match its item type.";
  }

  if (message.includes("MEASUREMENT_NOT_FOUND")) {
    return "A selected customer measurement is no longer available.";
  }

  if (message.includes("STANDARD_SIZE_ITEM_TYPE_MISMATCH")) {
    return "A selected standard size does not match its item type.";
  }

  if (message.includes("STANDARD_SIZE_NOT_FOUND")) {
    return "A selected standard size is no longer available.";
  }

  if (message.includes("IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST")) {
    return "This save request changed after it started. Reopen the dialog and try again.";
  }

  if (message.includes("COMMAND_ALREADY_PROCESSING")) {
    return "These items are already being added. Wait a moment before trying again.";
  }

  return message;
}

async function getAuthorizedOrderContext() {
  const context = await requireTenantContext();
  assertPermission(context.membership.role, "orders:manage");
  return context;
}

function parseItems(formData: FormData, creation = false) {
  const items = [];
  const rowIds = formData.getAll("itemRowId").map((value) => String(value));
  const itemIndexes = rowIds.length ? rowIds : Array.from({ length: 5 }).map((_, index) => String(index + 1));

  for (const index of itemIndexes) {
    const name = String(formData.get(`itemName_${index}`) ?? "").trim();
    const itemTypeId = String(formData.get(`itemTypeId_${index}`) ?? "").trim();
    const workflowId = String(formData.get(`workflowId_${index}`) ?? "").trim();
    const catalogueId = creation ? String(formData.get(`catalogueVariant_${index}`) || "") || null : null;

    if (!name && !itemTypeId && !workflowId && !catalogueId && (!creation || !orderReferenceImages(formData, index).length)) {
      continue;
    }

    const fitReference = String(formData.get(`fitReference_${index}`) ?? "").trim();
    const customerMeasurementId = fitReference.startsWith("customer:") ? fitReference.replace("customer:", "") : null;
    const standardSizeId = fitReference.startsWith("standard:") ? fitReference.replace("standard:", "") : null;

    const quantity = Number(formData.get(`itemQuantity_${index}`) || 1);
    const unitPrice = Number(formData.get(`itemUnitPrice_${index}`) || 0);
    const discount = readDiscount(formData, "itemDiscount", "_" + index);
    const subtotal = quantity * unitPrice;
    if (creation && Number.isFinite(subtotal) && subtotal >= 0 && !validDiscount(subtotal, discount.value, discount.mode))
      throw new InvalidOrderInput("An item discount cannot exceed that item's subtotal.");
    items.push({
      rowId: index,
      catalogueId,
      itemTypeId,
      customerMeasurementId,
      standardSizeId,
      garmentSize: creation ? formData.get(`garmentSize_${index}`) || null : null,
      name,
      description: String(formData.get(`itemDescription_${index}`) ?? "").trim() || null,
      color: String(formData.get(`itemColor_${index}`) ?? "").trim() || null,
      quantity,
      unitPrice,
      discountAmount: resolveDiscount(subtotal, discount.value, discount.mode),
      workflowId,
      expectedCompletionDate: String(formData.get(`expectedCompletionDate_${index}`) ?? "").trim() || null,
      deliveryTypeOverride: String(formData.get(`deliveryTypeOverride_${index}`) ?? "").trim() || null,
      notes: String(formData.get(`itemNotes_${index}`) ?? "").trim() || null
    });
  }

  return items;
}

function parseFitReference(value: FormDataEntryValue | null) {
  const fitReference = String(value ?? "").trim();

  if (fitReference.startsWith("customer:")) {
    return {
      customerMeasurementId: fitReference.replace("customer:", "") || null,
      standardSizeId: null
    };
  }

  if (fitReference.startsWith("standard:")) {
    return {
      customerMeasurementId: null,
      standardSizeId: fitReference.replace("standard:", "") || null
    };
  }

  return {
    customerMeasurementId: null,
    standardSizeId: null
  };
}

async function revalidateOrderSurfaces(orderId: string, trackingToken?: string | null) {
  revalidatePath("/orders");
  revalidatePath("/production");
  revalidatePath("/dashboard");
  revalidatePath(`/orders/${orderId}`);

  if (trackingToken) {
    revalidatePath(`/track/${trackingToken}`);
  }
}

function createTrackingToken() {
  return randomBytes(24).toString("base64url");
}

export async function createOrderAction(formData: FormData) {
  const context = await getAuthorizedOrderContext();
  const requestId = z.string().uuid().parse(formData.get("requestId"));
  const parsed = createOrderSchema.parse({
    referenceOrderId: formData.get("referenceOrderId") ?? "",
    source: formData.get("source") || "walk_in",
    sourceOther: formData.get("source") === "other" ? formData.get("sourceOther") ?? "" : "",
    customerId: formData.get("customerId"),
    orderDate: formData.get("orderDate"),
    promisedDeliveryDate: formData.get("promisedDeliveryDate") ?? "",
    deliveryType: formData.get("deliveryType") || "store_pickup",
    deliveryAddress: formData.get("deliveryAddress") ?? "",
    orderGstTreatment: formData.get("orderGstTreatment") || "not_applicable",
    orderGstRate: formData.get("orderGstRate") || 0,
    notes: formData.get("notes") ?? "",
    initialPaymentAmount: formData.get("initialPaymentAmount") || 0,
    items: parseItems(formData, true)
  });
  if (parsed.source === "other" && !parsed.sourceOther)
    throw new InvalidOrderInput("Enter the order source for Other.");
  if (new Set(parsed.items.map((item) => item.rowId)).size !== parsed.items.length)
    throw new InvalidOrderInput("Remove the duplicate garment row and try again.");
  const imagesByRow = new Map(parsed.items.map((item) => [item.rowId, orderReferenceImages(formData, item.rowId)]));
  const uploadValidation = referenceImagesError([...imagesByRow.values()].flat());
  if (uploadValidation) throw new InvalidOrderInput(uploadValidation);
  const payment = parsed.initialPaymentAmount > 0
    ? initialPaymentDetailsSchema.parse({
        initialPaymentModeId: formData.get("initialPaymentModeId") ?? "",
        initialPaymentDate: formData.get("initialPaymentDate") ?? "",
        initialPaymentReference: formData.get("initialPaymentReference") ?? "",
        initialPaymentNotes: formData.get("initialPaymentNotes") ?? ""
      })
    : null;
  const lineBalances = parsed.items.map((item) => item.quantity * item.unitPrice - item.discountAmount);
  const merchandiseTotal = lineBalances.reduce((sum, amount) => sum + amount, 0);
  const orderDiscountInput = readDiscount(formData, "orderDiscount");
  if (!validDiscount(merchandiseTotal, orderDiscountInput.value, orderDiscountInput.mode))
    throw new InvalidOrderInput("The order discount cannot exceed the subtotal after item discounts.");
  const orderDiscount = resolveDiscount(merchandiseTotal, orderDiscountInput.value, orderDiscountInput.mode);
  const discountShares = allocateOrderDiscount(lineBalances, orderDiscount);
  const { subtotal, totalAmount, amountPaid } = calculateOrderTotals({
    items: parsed.items,
    orderDiscount,
    gstRate: parsed.orderGstRate,
    gstTreatment: parsed.orderGstTreatment,
    payment: parsed.initialPaymentAmount,
  });
  if (subtotal > maxOrderMoney || totalAmount > maxOrderMoney)
    throw new InvalidOrderInput("The order total is too large. Review the garment quantities and prices.");
  if (parsed.initialPaymentAmount > totalAmount) {
    throw new InvalidInitialPayment("The payment cannot exceed the order total.");
  }

  const supabase = createSupabaseServiceRoleClient();
  const actor = context.membership.clerk_user_id;
  const files = await Promise.all([...imagesByRow].map(async ([row, images]) => [row, await Promise.all(images.map(async (image) => ({
    name: image.name, type: image.type, digest: createHash("sha256").update(Buffer.from(await image.arrayBuffer())).digest("hex"),
  })))]));
  const requestHash = createHash("sha256").update(JSON.stringify({ parsed, payment, files })).digest("hex");
  const saved = await supabase.from("command_idempotency").select("request_hash, result_json, status")
    .eq("tenant_id", context.tenant.id).eq("command_type", "CreateBoutiqueOrder").eq("idempotency_key", `${actor}:${requestId}`).maybeSingle();
  if (saved.error) throw new Error("Unable to check the order request.");
  if (saved.data) {
    if (saved.data.request_hash !== requestHash) throw new OrderRequestConflict();
    if (saved.data.status !== "completed") throw new Error("Order request is still processing.");
    const order = orderCreationResult.parse(saved.data.result_json);
    await revalidateOrderSurfaces(order.order_id);
    revalidatePath("/finance");
    redirect(`/orders/${order.order_id}${files.some(([, images]) => images.length) ? "?referenceUpload=review" : ""}`);
  }
  if (parsed.items.some((item) => item.garmentSize)) {
    const sizes = await supabase.from("order_items").select("garment_size").eq("tenant_id", context.tenant.id).limit(1);
    if (sizes.error) throw new InvalidOrderInput("Garment sizes require the order details database update.");
  }
  const catalogueIds = [...new Set(parsed.items.flatMap((item) => item.catalogueId ? [item.catalogueId] : []))];
  if (catalogueIds.length > 50) throw new InvalidOrderInput("Use up to 50 distinct Shopify variants per order.");
  const catalogue = catalogueIds.length ? await (async () => {
    const readiness = await supabase.from("order_items").select("catalogue_snapshot")
      .eq("tenant_id", context.tenant.id).limit(1);
    if (readiness.error) throw new InvalidOrderInput("The Shopify SKU link is unavailable. Try again or choose a custom garment.");
    const { verifyOrderCatalogueSelection } = await import("./shopify-catalogue");
    try {
      const verified = await verifyOrderCatalogueSelection(context, catalogueIds);
      if (catalogueIds.some((id) => !verified.has(id))) throw new Error("Variant unavailable");
      return verified;
    } catch {
      throw new InvalidOrderInput("A selected Shopify variant could not be verified. Choose it again or use a custom garment.");
    }
  })() : new Map<string, never>();
  const itemTypeIds = Array.from(new Set(parsed.items.map((item) => item.itemTypeId)));
  const workflowIds = Array.from(new Set(parsed.items.map((item) => item.workflowId)));
  const measurementIds = Array.from(
    new Set(parsed.items.map((item) => item.customerMeasurementId).filter((measurementId): measurementId is string => Boolean(measurementId)))
  );
  const standardSizeIds = Array.from(
    new Set(parsed.items.map((item) => item.standardSizeId).filter((standardSizeId): standardSizeId is string => Boolean(standardSizeId)))
  );

  const [customer, itemTypes, workflows, activeStages, paymentMode] = await Promise.all([
    supabase
      .from("customers")
      .select("id")
      .eq("tenant_id", context.tenant.id)
      .eq("id", parsed.customerId)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("item_types")
      .select("id")
      .eq("tenant_id", context.tenant.id)
      .in("id", itemTypeIds)
      .eq("is_active", true)
      .is("deleted_at", null),
    supabase
      .from("workflows")
      .select("id, item_type_id")
      .eq("tenant_id", context.tenant.id)
      .in("id", workflowIds)
      .eq("is_active", true)
      .is("deleted_at", null),
    supabase
      .from("workflow_stages")
      .select("workflow_id")
      .eq("tenant_id", context.tenant.id)
      .in("workflow_id", workflowIds)
      .eq("is_active", true)
      .is("deleted_at", null),
    payment?.initialPaymentModeId
      ? supabase
          .from("payment_modes")
          .select("id")
          .eq("tenant_id", context.tenant.id)
          .eq("id", payment.initialPaymentModeId)
          .eq("is_active", true)
          .is("deleted_at", null)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null })
  ]);

  if (customer.error) {
    throw new Error(`Unable to validate customer: ${customer.error.message}`);
  }

  if (!customer.data) {
    throw new Error("Selected customer does not belong to this tenant.");
  }

  if (itemTypes.error) {
    throw new Error(`Unable to validate item types: ${itemTypes.error.message}`);
  }

  if ((itemTypes.data ?? []).length !== itemTypeIds.length) {
    throw new InvalidOrderInput("Choose a currently available garment type for each item.");
  }

  if (workflows.error) {
    throw new Error(`Unable to validate workflows: ${workflows.error.message}`);
  }

  if (activeStages.error) {
    throw new Error("Unable to validate workflow stages.");
  }
  const workflowById = new Map((workflows.data ?? []).map((workflow) => [workflow.id, workflow]));
  const workflowsWithStages = new Set((activeStages.data ?? []).map((stage) => stage.workflow_id));
  for (const item of parsed.items) {
    const workflow = workflowById.get(item.workflowId);
    if (!workflow || (workflow.item_type_id && workflow.item_type_id !== item.itemTypeId) || !workflowsWithStages.has(item.workflowId)) {
      throw new InvalidOrderInput(`Choose an active workflow with stages for ${item.name}.`);
    }
  }

  if (paymentMode.error) {
    throw new Error(`Unable to validate payment mode: ${paymentMode.error.message}`);
  }

  if (payment?.initialPaymentModeId && !paymentMode.data) {
    throw new InvalidInitialPayment("Select an available payment method or leave it blank.");
  }

  if (measurementIds.length) {
    const { data: measurements, error: measurementError } = await supabase
      .from("customer_measurements")
      .select("id, customer_id, item_type_id")
      .eq("tenant_id", context.tenant.id)
      .in("id", measurementIds)
      .is("deleted_at", null);

    if (measurementError) {
      throw new Error(`Unable to validate measurements: ${measurementError.message}`);
    }

    if ((measurements ?? []).length !== measurementIds.length) {
      throw new Error("One or more selected measurements do not belong to this tenant.");
    }

    const measurementById = new Map((measurements ?? []).map((measurement) => [measurement.id, measurement]));

    for (const item of parsed.items) {
      if (!item.customerMeasurementId) {
        continue;
      }

      const measurement = measurementById.get(item.customerMeasurementId);

      if (!measurement || measurement.customer_id !== parsed.customerId) {
        throw new Error("Selected measurement does not belong to this customer.");
      }

      if (measurement.item_type_id && measurement.item_type_id !== item.itemTypeId) {
        throw new Error("Selected measurement does not match the item type.");
      }
    }
  }

  if (standardSizeIds.length) {
    const { data: standardSizes, error: standardSizeError } = await supabase
      .from("item_type_standard_sizes")
      .select("id, item_type_id")
      .eq("tenant_id", context.tenant.id)
      .in("id", standardSizeIds)
      .eq("is_active", true)
      .is("deleted_at", null);

    if (standardSizeError) {
      throw new Error(`Unable to validate standard sizes: ${standardSizeError.message}`);
    }

    if ((standardSizes ?? []).length !== standardSizeIds.length) {
      throw new Error("One or more selected standard sizes do not belong to this tenant.");
    }

    const standardSizeById = new Map((standardSizes ?? []).map((standardSize) => [standardSize.id, standardSize]));

    for (const item of parsed.items) {
      if (!item.standardSizeId) {
        continue;
      }

      const standardSize = standardSizeById.get(item.standardSizeId);

      if (!standardSize || standardSize.item_type_id !== item.itemTypeId) {
        throw new Error("Selected standard size does not match the item type.");
      }
    }
  }

  const result = await supabase.rpc("create_boutique_order", {
    p_tenant_id: context.tenant.id,
    p_actor_id: actor,
    p_request_id: requestId,
    p_request_hash: requestHash,
    p_order: {
      reference_order_id: parsed.referenceOrderId,
      source: parsed.source,
      source_other: parsed.sourceOther || null,
      customer_id: parsed.customerId,
      order_date: parsed.orderDate,
      promised_delivery_date: parsed.promisedDeliveryDate,
      delivery_type: parsed.deliveryType,
      delivery_address: parsed.deliveryAddress,
      gst_treatment: parsed.orderGstTreatment,
      gst_rate: parsed.orderGstRate,
      notes: parsed.notes,
      tracking_token: createTrackingToken(),
    },
    p_items: parsed.items.map((item, index) => {
      const snapshot = item.catalogueId ? catalogue.get(item.catalogueId) : undefined;
      return {
        item_type_id: item.itemTypeId,
        customer_measurement_id: item.customerMeasurementId,
        standard_size_id: item.standardSizeId,
        name: item.name,
        description: item.description,
        color: item.color,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        discount_amount: Math.round((item.discountAmount + discountShares[index]) * 100) / 100,
        workflow_id: item.workflowId,
        expected_completion_date: item.expectedCompletionDate,
        delivery_type_override: item.deliveryTypeOverride,
        notes: item.notes,
        catalogue_snapshot: snapshot ?? null,
        garment_size: item.garmentSize,
      };
    }),
    p_payment: payment && {
      amount: amountPaid, mode_id: payment.initialPaymentModeId,
      date: payment.initialPaymentDate ?? parsed.orderDate,
      reference: payment.initialPaymentReference, notes: payment.initialPaymentNotes,
    },
  });
  if (result.error) {
    const code = result.error.message;
    if (result.error.code === "PGRST202") throw new InvalidOrderInput("Order creation requires the latest database update. Contact your administrator.");
    if (code === "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST") throw new OrderRequestConflict();
    if (code === "ORDER_CUSTOMER_NOT_FOUND") throw new InvalidOrderInput("Select a currently available customer.");
    if (code === "CREATE_ORDER_FORBIDDEN") throw new InvalidOrderInput("Your role cannot create orders.");
    if (code === "PAYMENT_MODE_NOT_FOUND") throw new InvalidInitialPayment("Choose an active payment method or leave it unspecified.");
    if (code === "PAYMENT_EXCEEDS_ORDER_TOTAL" || code === "ORDER_FULLY_PAID") {
      throw new InvalidInitialPayment("Review the payment amount and order total.");
    }
    if (/^(ITEM_TYPE_NOT_FOUND|WORKFLOW_NOT_FOUND|WORKFLOW_ITEM_TYPE_MISMATCH|WORKFLOW_HAS_NO_ACTIVE_STAGES|WORKFLOW_STAGE_REFERENCE_INVALID|MEASUREMENT_NOT_FOUND|MEASUREMENT_CUSTOMER_MISMATCH|MEASUREMENT_ITEM_TYPE_MISMATCH|STANDARD_SIZE_NOT_FOUND|STANDARD_SIZE_ITEM_TYPE_MISMATCH)$/.test(code)) {
      throw new InvalidOrderInput(getAddItemsErrorMessage(new Error(code)));
    }
    throw new Error("Unable to confirm the order save.");
  }
  const order = orderCreationResult.parse(result.data);
  let uploadFailed = false;
  if (!order.replayed && files.some(([, images]) => images.length)) {
    try {
      const { createAttachmentAction } = await import("@/features/attachments/actions");
      for (const [index, item] of parsed.items.entries()) {
        for (const file of imagesByRow.get(item.rowId) ?? []) {
          const upload = new FormData();
          upload.set("entityType", "order_item");
          upload.set("entityId", order.item_ids[index]);
          upload.set("file", file);
          try {
            await createAttachmentAction(upload);
          } catch {
            uploadFailed = true;
          }
        }
      }
    } catch {
      uploadFailed = true;
    }
  }
  await revalidateOrderSurfaces(order.order_id);
  revalidatePath("/finance");
  const uploadNotice = uploadFailed ? "?referenceUpload=partial"
    : order.replayed && files.some(([, images]) => images.length) ? "?referenceUpload=review" : "";
  redirect(`/orders/${order.order_id}${uploadNotice}`);
}

/** Validation can be edited. An uncertain response can retry the original request. */
export async function createOrderFormAction(
  _previousState: CreateOrderFormState,
  formData: FormData,
): Promise<CreateOrderFormState> {
  try {
    await createOrderAction(formData);
    return { ok: true, message: null, reviewOrders: false };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof z.ZodError) {
      const issue = error.issues[0];
      if (issue?.path[0] === "customerId") {
        return { ok: false, message: "Select a customer from the search results before creating the order.", reviewOrders: false };
      }
      const fields: Record<string, string> = {
        itemTypeId: "item type", workflowId: "workflow", name: "item name", quantity: "quantity",
        unitPrice: "unit price", discountAmount: "discount", orderDate: "order date",
        promisedDeliveryDate: "promised delivery date", expectedCompletionDate: "expected completion date",
        orderGstRate: "GST rate", initialPaymentAmount: "initial payment",
        initialPaymentModeId: "payment method", initialPaymentDate: "payment date",
        initialPaymentReference: "payment reference", initialPaymentNotes: "payment notes",
      };
      const field = fields[String(issue?.path.at(-1))] ?? "required details";
      const item = issue?.path[0] === "items" && typeof issue.path[1] === "number" ? ` for item ${issue.path[1] + 1}` : "";
      return { ok: false, message: `Review the ${field}${item} and try again.`, reviewOrders: false };
    }
    if (error instanceof InvalidInitialPayment || error instanceof InvalidOrderInput) {
      return { ok: false, message: error.message, reviewOrders: false };
    }
    if (error instanceof OrderRequestConflict) {
      return { ok: false, message: "This save request already belongs to a different order submission. Check the order list before trying again.", reviewOrders: true };
    }
    if (error instanceof Error && error.message === "Permission denied: orders:manage") {
      return { ok: false, message: "Your role cannot create orders. Ask an owner or manager to create this order.", reviewOrders: false };
    }
    return { ok: false, message: "The save could not be confirmed. Retry the same order to finish saving it or recover the existing order.", reviewOrders: true, retryOrder: true };
  }
}

export async function addOrderItemsFormAction(
  _previousState: FormActionState,
  formData: FormData
): Promise<FormActionState> {
  try {
    const context = await getAuthorizedOrderContext();
    const parsed = addItemsToExistingOrderSchema.parse({
      orderId: formData.get("orderId"),
      idempotencyKey: formData.get("idempotencyKey"),
      items: parseItems(formData)
    });
    const supabase = createSupabaseServiceRoleClient();
    const orderResult = await supabase
      .from("local_operational_orders")
      .select("tracking_token")
      .eq("tenant_id", context.tenant.id)
      .eq("id", parsed.orderId)
      .is("deleted_at", null)
      .maybeSingle();

    if (orderResult.error) {
      throw new Error(`Unable to validate order: ${orderResult.error.message}`);
    }

    if (!orderResult.data) {
      throw new Error("ORDER_NOT_FOUND");
    }

    const rpcItems = parsed.items.map((item) => ({
      item_type_id: item.itemTypeId,
      customer_measurement_id: item.customerMeasurementId,
      standard_size_id: item.standardSizeId,
      name: item.name,
      description: item.description,
      color: item.color,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      discount_amount: item.discountAmount,
      workflow_id: item.workflowId,
      expected_completion_date: item.expectedCompletionDate,
      delivery_type_override: item.deliveryTypeOverride,
      notes: item.notes
    })) satisfies Json[];

    const result = await supabase.rpc("add_items_to_existing_order", {
      p_tenant_id: context.tenant.id,
      p_order_id: parsed.orderId,
      p_items: rpcItems,
      p_actor_id: context.membership.clerk_user_id,
      p_idempotency_key: parsed.idempotencyKey
    });

    if (result.error) {
      throw new Error(result.error.message);
    }

    const trackingToken = orderResult.data.tracking_token;
    await revalidateOrderSurfaces(parsed.orderId, trackingToken);
    revalidatePath("/production");
    revalidatePath("/finance");
    revalidatePath("/dashboard");

    return {
      ok: true,
      message: parsed.items.length === 1 ? "1 item added." : `${parsed.items.length} items added.`
    };
  } catch (error) {
    return {
      ok: false,
      message: getAddItemsErrorMessage(error)
    };
  }
}

export async function updateOrderDetailsAction(formData: FormData) {
  const context = await getAuthorizedOrderContext();
  const parsed = updateOrderDetailsSchema.parse({
    orderId: formData.get("orderId"),
    referenceOrderId: formData.get("referenceOrderId"),
    source: formData.get("source") || "walk_in",
    sourceOther: formData.get("sourceOther") ?? undefined,
    orderDate: formData.get("orderDate"),
    promisedDeliveryDate: formData.get("promisedDeliveryDate"),
    deliveryType: formData.get("deliveryType") || "store_pickup",
    deliveryAddress: formData.get("deliveryAddress"),
    notes: formData.get("notes")
  });

  const supabase = createSupabaseServiceRoleClient();
  const { data: order, error: orderError } = await supabase
    .from("local_operational_orders")
    .select("*")
    .eq("tenant_id", context.tenant.id)
    .eq("id", parsed.orderId)
    .is("deleted_at", null)
    .maybeSingle();

  if (orderError) {
    throw new Error(`Unable to validate order: ${orderError.message}`);
  }

  if (!order) {
    throw new Error("Order does not belong to this tenant.");
  }

  const { error } = await supabase
    .from("orders")
    .update({
      reference_order_id: parsed.referenceOrderId,
      source: parsed.source as OrderSource,
      ...(parsed.source === "other" && parsed.sourceOther ? { source_other: parsed.sourceOther }
        : order.source_other && (parsed.source !== "other" || parsed.sourceOther === "") ? { source_other: null } : {}),
      order_date: parsed.orderDate,
      promised_delivery_date: parsed.promisedDeliveryDate,
      delivery_type: parsed.deliveryType as DeliveryType,
      delivery_address: parsed.deliveryAddress,
      notes: parsed.notes,
      updated_by: context.membership.clerk_user_id
    })
    .eq("tenant_id", context.tenant.id)
    .eq("id", parsed.orderId);

  if (error) {
    throw new Error(`Unable to update order details: ${error.message}`);
  }

  await revalidateOrderSurfaces(order.id, order.tracking_token);
}

export async function updateOrderItemAction(formData: FormData) {
  const context = await getAuthorizedOrderContext();
  const deliveryOverrideValue = String(formData.get("deliveryTypeOverride") ?? "").trim() || null;
  const fitReference = parseFitReference(formData.get("fitReference"));
  const parsed = updateOrderItemSchema.parse({
    orderItemId: formData.get("orderItemId"),
    name: formData.get("name"),
    description: formData.get("description"),
    color: formData.get("color"),
    expectedCompletionDate: formData.get("expectedCompletionDate"),
    deliveryTypeOverride: deliveryOverrideValue,
    customerMeasurementId: fitReference.customerMeasurementId,
    standardSizeId: fitReference.standardSizeId,
    garmentSize: formData.has("garmentSize") ? formData.get("garmentSize") || null : undefined,
    notes: formData.get("notes")
  });

  const supabase = createSupabaseServiceRoleClient();
  const { data: item, error: itemError } = await supabase
    .from("order_items")
    .select("id, order_id, item_type_id")
    .eq("tenant_id", context.tenant.id)
    .eq("id", parsed.orderItemId)
    .is("deleted_at", null)
    .maybeSingle();

  if (itemError) {
    throw new Error(`Unable to validate order item: ${itemError.message}`);
  }

  if (!item) {
    throw new Error("Order item does not belong to this tenant.");
  }

  const { data: order, error: orderError } = await supabase
    .from("local_operational_orders")
    .select("id, customer_id, tracking_token")
    .eq("tenant_id", context.tenant.id)
    .eq("id", item.order_id)
    .is("deleted_at", null)
    .maybeSingle();

  if (orderError) {
    throw new Error(`Unable to validate order: ${orderError.message}`);
  }

  if (!order) {
    throw new Error("Order does not belong to this tenant.");
  }

  if (parsed.customerMeasurementId) {
    const { data: measurement, error: measurementError } = await supabase
      .from("customer_measurements")
      .select("id, customer_id, item_type_id")
      .eq("tenant_id", context.tenant.id)
      .eq("id", parsed.customerMeasurementId)
      .is("deleted_at", null)
      .maybeSingle();

    if (measurementError) {
      throw new Error(`Unable to validate measurement: ${measurementError.message}`);
    }

    if (!measurement || measurement.customer_id !== order.customer_id) {
      throw new Error("Selected measurement does not belong to this order customer.");
    }

    if (measurement.item_type_id && measurement.item_type_id !== item.item_type_id) {
      throw new Error("Selected measurement does not match this item type.");
    }
  }

  if (parsed.standardSizeId) {
    const { data: standardSize, error: standardSizeError } = await supabase
      .from("item_type_standard_sizes")
      .select("id, item_type_id")
      .eq("tenant_id", context.tenant.id)
      .eq("id", parsed.standardSizeId)
      .eq("is_active", true)
      .is("deleted_at", null)
      .maybeSingle();

    if (standardSizeError) {
      throw new Error(`Unable to validate standard size: ${standardSizeError.message}`);
    }

    if (!standardSize) {
      throw new Error("Selected standard size does not belong to this tenant.");
    }

    if (standardSize.item_type_id !== item.item_type_id) {
      throw new Error("Selected standard size does not match this item type.");
    }
  }

  const { error } = await supabase
    .from("order_items")
    .update({
      name: parsed.name,
      description: parsed.description,
      color: parsed.color,
      expected_completion_date: parsed.expectedCompletionDate,
      delivery_type_override: parsed.deliveryTypeOverride as DeliveryType | null,
      customer_measurement_id: parsed.customerMeasurementId,
      standard_size_id: parsed.standardSizeId,
      ...(parsed.garmentSize !== undefined ? { garment_size: parsed.garmentSize } : {}),
      notes: parsed.notes,
      updated_by: context.membership.clerk_user_id
    })
    .eq("tenant_id", context.tenant.id)
    .eq("id", parsed.orderItemId);

  if (error) {
    throw new Error(`Unable to update order item: ${error.message}`);
  }

  await revalidateOrderSurfaces(order.id, order.tracking_token);
  revalidatePath(`/production/items/${item.id}/workflow`);
}

export async function recordOrderPaymentAction(formData: FormData) {
  const context = await getAuthorizedOrderContext();
  const parsed = recordOrderPaymentSchema.parse({
    orderId: formData.get("orderId"),
    amount: formData.get("amount"),
    paymentModeId: formData.get("paymentModeId"),
    paymentDate: formData.get("paymentDate"),
    referenceNumber: formData.get("referenceNumber"),
    notes: formData.get("notes")
  });

  const supabase = createSupabaseServiceRoleClient();
  const { error } = await supabase.rpc("record_order_payment", {
    p_tenant_id: context.tenant.id,
    p_order_id: parsed.orderId,
    p_amount: parsed.amount,
    p_payment_mode_id: parsed.paymentModeId,
    p_payment_date: parsed.paymentDate,
    p_reference_number: parsed.referenceNumber,
    p_notes: parsed.notes,
    p_actor_id: context.membership.clerk_user_id
  });
  if (error) {
    if (error.message.includes("ORDER_NOT_FOUND")) throw new Error("Order does not belong to this tenant.");
    if (error.message.includes("PAYMENT_MODE_NOT_FOUND")) throw new Error("Selected payment mode does not belong to this tenant.");
    if (error.message.includes("ORDER_FULLY_PAID")) throw new Error("This order is already fully paid.");
    if (error.message.includes("PAYMENT_EXCEEDS_ORDER_TOTAL")) throw new Error("Payment cannot exceed the order's outstanding amount.");
    throw new Error(`Unable to record order payment: ${error.message}`);
  }

  revalidatePath("/orders");
  revalidatePath(`/orders/${parsed.orderId}`);
  revalidatePath("/finance");
}

export async function recordOrderPaymentFormAction(_previousState: FormActionState, formData: FormData): Promise<FormActionState> {
  try {
    await recordOrderPaymentAction(formData);
    return { ok: true, message: null };
  } catch (error) {
    return {
      ok: false,
      message: getActionErrorMessage(error)
    };
  }
}
