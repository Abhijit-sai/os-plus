"use server";

import { hasPermission } from "@/lib/permissions/roles";
import { requireTenantContext } from "@/lib/tenant/context";
import type { CatalogueSearch } from "./catalogue-contract";
import { orderCatalogueSearchEnabled, searchOrderCatalogue } from "./shopify-catalogue";

export const searchOrderCatalogueAction: CatalogueSearch = async (query) => {
  const context = await requireTenantContext();
  if (!hasPermission(context.membership.role, "orders:manage") || !orderCatalogueSearchEnabled(context.tenant.id) || typeof query !== "string" ||
    query.trim().length < 2 || query.length > 80) return { status: "unavailable" };
  try {
    return { status: "ok", variants: await searchOrderCatalogue(context, query.trim()) };
  } catch {
    return { status: "unavailable" };
  }
};
