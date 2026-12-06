import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { hasPermission } from "@/lib/permissions/roles";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { requireTenantContext } from "@/lib/tenant/context";
import { getSupabaseUrl } from "@/lib/env/supabase";
import { safeShopifyImageUrl } from "@/integrations/shopify/image-reference";
import type { ShopifyCommercialDetails } from "@/integrations/shopify/commercial-order";
import type { DeliveryType } from "@/types/database";
import { catalogueSnapshot } from "./catalogue-contract";
import { indiaBusinessDate } from "./delivery-date";
import { getImportedShopifyOrders, getRetainedShopifyBusinessOrder } from "./shopify-imported";

export type PackingLine = { id: string; name: string; variant: string | null; sku: string | null; quantity: number; image: string | null };
type Address = { label: string; lines: string[] };
export type PackingGroup = { label: string; address: Address | null; items: PackingLine[] };
export type PackingSlip = {
  id: string;
  store: string;
  logo: string | null;
  storeAddress: string | null;
  reference: string | null;
  number: string;
  date: string | null;
  billing: Address | null;
  groups: PackingGroup[];
  quantity: number;
  unavailable?: boolean;
};

const deliveryLabels: Record<DeliveryType, string> = {
  store_pickup: "Store pickup", self_delivery: "Self delivery", courier: "Courier",
};

function safeTenantLogo(url: string | null, slug: string) {
  try {
    const image = new URL(url ?? "");
    const origin = new URL(getSupabaseUrl()).origin;
    return image.protocol === "https:" && image.origin === origin && !image.username && !image.password &&
      image.pathname.startsWith(`/storage/v1/object/public/tenant-assets/${encodeURIComponent(slug)}/logo/`)
      ? image.href : null;
  } catch {
    return null;
  }
}

function sourceAddress(label: string, address: ShopifyCommercialDetails["shippingAddress"]) {
  if (!address) return null;
  const lines = [
    [address.firstName, address.lastName].filter(Boolean).join(" "),
    address.address1, address.address2,
    [address.city, address.province, address.zip].filter(Boolean).join(", "),
    address.countryCodeV2, label === "Ship to" ? address.phone : null,
  ].filter((value): value is string => Boolean(value));
  return lines.length ? { label, lines } : null;
}

const totalQuantity = (groups: PackingGroup[]) => groups.reduce((total, group) =>
  total + group.items.reduce((sum, item) => sum + item.quantity, 0), 0);

export async function getPackingSlip(id: string): Promise<PackingSlip> {
  if (!z.string().uuid().safeParse(id).success) notFound();
  const context = await requireTenantContext();
  if (!hasPermission(context.membership.role, "orders:view")) notFound();
  const tenant = context.tenant;
  const common = { id, store: tenant.store_name, logo: safeTenantLogo(tenant.logo_url, tenant.slug), storeAddress: tenant.registered_address };
  const [draft] = await getImportedShopifyOrders(id);
  if (draft) {
    if (draft.availability !== "available") {
      return { ...common, number: draft.number, date: null, reference: null, billing: null, groups: [], quantity: 0, unavailable: true };
    }
    const groups = [{
      label: "Shopify order", address: sourceAddress("Ship to", draft.shippingAddress),
      items: draft.lines.filter((line) => line.requiresShipping && line.currentQuantity > 0).map((line) => ({
        id: line.id, name: line.title, variant: line.variant, sku: line.sku,
        quantity: line.currentQuantity, image: safeShopifyImageUrl(line.image?.url),
      })),
    }];
    return {
      ...common, reference: draft.sourceNumber, number: draft.number,
      date: indiaBusinessDate(new Date(draft.createdAt)), billing: sourceAddress("Bill to", draft.billingAddress),
      groups, quantity: totalQuantity(groups),
    };
  }

  const db = createSupabaseServiceRoleClient();
  const parent = await db.from("operational_orders")
    .select("id, order_number, reference_order_id, customer_id, order_date, delivery_type, delivery_address, source")
    .eq("tenant_id", tenant.id).eq("id", id).is("deleted_at", null).maybeSingle();
  if (parent.error) throw new Error("Unable to load packing slip.");
  if (!parent.data) notFound();
  const order = parent.data;
  const [customer, items, sizes, retained] = await Promise.all([
    db.from("customers").select("name, phone").eq("tenant_id", tenant.id)
      .eq("id", order.customer_id).is("deleted_at", null).maybeSingle(),
    // Select the row so orders can still print before the additive catalogue column is installed.
    db.from("order_items").select("*").eq("tenant_id", tenant.id)
      .eq("order_id", id).is("deleted_at", null).neq("item_status", "cancelled").order("created_at").order("id"),
    db.from("item_type_standard_sizes").select("id, size_label").eq("tenant_id", tenant.id),
    order.source === "shopify" ? getRetainedShopifyBusinessOrder(id) : null,
  ]);
  const source = retained?.availability === "available" ? retained : null;
  const links = source
    ? await db.from("shopify_order_item_links").select("order_item_id, line_gid").eq("tenant_id", tenant.id).eq("order_id", id)
    : null;
  if (customer.error || items.error || sizes.error || links?.error) throw new Error("Unable to load packing slip items.");
  const sourceLines = new Map(source?.lines.map((line) => [line.id, line]));
  const sourceIdByItem = new Map(links?.data?.map((link) => [link.order_item_id, link.line_gid]));
  const sizeById = new Map((sizes.data ?? []).map((size) => [size.id, size.size_label]));
  const byDelivery = new Map<DeliveryType | null, PackingGroup>();
  for (const item of items.data ?? []) {
    const method = item.delivery_type_override ?? order.delivery_type;
    const catalog = catalogueSnapshot(item.catalogue_snapshot);
    const matchingSource = sourceLines.get(sourceIdByItem.get(item.id) ?? "");
    const group = byDelivery.get(method) ?? {
      label: method ? deliveryLabels[method] : "Delivery not assigned",
      address: method === "store_pickup" ? {
        label: "Pickup at", lines: [tenant.store_name, tenant.registered_address].filter((line): line is string => Boolean(line)),
      } : (!order.delivery_address ? sourceAddress("Ship to", source?.shippingAddress ?? null) : null) ?? {
        label: "Ship to", lines: [customer.data?.name, order.delivery_address || "Delivery address not recorded", customer.data?.phone]
          .filter((line): line is string => Boolean(line)),
      },
      items: [],
    };
    group.items.push({
      id: item.id, name: item.name, quantity: item.quantity,
      variant: catalog?.variant ?? matchingSource?.variant ?? (item.standard_size_id ? sizeById.get(item.standard_size_id) ?? null : null),
      sku: catalog?.sku ?? matchingSource?.sku ?? null,
      image: catalog?.image ?? null,
    });
    byDelivery.set(method, group);
  }
  const groups = [...byDelivery.values()];
  return {
    ...common, number: order.order_number, reference: order.reference_order_id, date: order.order_date,
    billing: sourceAddress("Bill to", source?.billingAddress ?? null), groups, quantity: totalQuantity(groups),
  };
}
