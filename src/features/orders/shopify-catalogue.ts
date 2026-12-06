import "server-only";

import { z } from "zod";
import { readShopifyCatalogueGraphQL } from "@/integrations/shopify/client";
import { safeShopifyImageUrl } from "@/integrations/shopify/image-reference";
import { readShopifyTenantToken, resolveShopifyTenantEnvironment } from "@/integrations/shopify/tenant-credentials";
import { isShopifyApplicationVisible } from "@/integrations/shopify/application-config";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import type { TenantContext } from "@/lib/tenant/context";
import { catalogueVariantId, orderCatalogueSnapshot, type CatalogueVariant } from "./catalogue-contract";

const variantFields = `id title sku price image { url }
  product { title status featuredImage { url } }`;
const searchQuery = `query OSPlusCatalogueSearch($title: String!, $sku: String!) {
  shop { currencyCode }
  products(first: 6, query: $title) { nodes { variants(first: 8) { nodes { ${variantFields} } } } }
  productVariants(first: 12, query: $sku) { nodes { ${variantFields} } }
}`;
const lookupQuery = `query OSPlusCatalogueSelection($ids: [ID!]!) {
  shop { currencyCode }
  nodes(ids: $ids) { ... on ProductVariant { ${variantFields} } }
}`;
const imageSchema = z.object({ url: z.string() }).nullable();
const variantSchema = z.object({
  id: catalogueVariantId,
  title: z.string().max(512),
  sku: z.string().max(512).nullable(),
  price: z.string().regex(/^\d{1,12}(\.\d{1,6})?$/),
  image: imageSchema,
  product: z.object({ title: z.string().min(1).max(512), status: z.string(), featuredImage: imageSchema }),
});
const shopSchema = z.object({ currencyCode: z.string().regex(/^[A-Z]{3}$/) });
const searchSchema = z.object({
  shop: shopSchema,
  products: z.object({ nodes: z.array(z.object({ variants: z.object({ nodes: z.array(variantSchema).max(8) }) })).max(6) }),
  productVariants: z.object({ nodes: z.array(variantSchema).max(12) }),
});
const lookupSchema = z.object({ shop: shopSchema, nodes: z.array(variantSchema.nullable()).max(50) });

export function orderCatalogueSearchEnabled(tenantId: string, env = process.env) {
  return env.VERCEL_ENV === "production" && env.SHOPIFY_DEPLOYMENT_ENV === "production" &&
    env.SHOPIFY_AUTOMATIC_ORDER_CREATION_ENABLED === "true" && isShopifyApplicationVisible(tenantId, env);
}

async function catalogueReader(context: TenantContext) {
  const db = createSupabaseServiceRoleClient();
  const actor = {
    userId: context.user.userId, tenantId: context.tenant.id, role: context.membership.role,
    membershipUserId: context.membership.clerk_user_id, membershipTenantId: context.membership.tenant_id,
    membershipStatus: context.membership.status, tenantStatus: context.tenant.status,
  };
  const signal = AbortSignal.timeout(6500);
  const env = await resolveShopifyTenantEnvironment(db, actor.tenantId, actor.userId, signal);
  const token = await readShopifyTenantToken(db, actor, signal, env);
  return {
    shop: token.shopDomain,
    read: async <T>(query: string, variables: Record<string, unknown>, schema: z.ZodType<T>) => (
      await readShopifyCatalogueGraphQL({ query, variables, schema, signal,
        shopDomain: token.shopDomain, accessToken: token.accessToken, connectionEnvironment: "production",
      }, actor, env)
    ).data,
  };
}

function project(variant: z.infer<typeof variantSchema>, shop: string, currency: string): CatalogueVariant {
  return orderCatalogueSnapshot.parse({
    id: variant.id, shop, currency, name: variant.product.title,
    variant: variant.title === "Default Title" ? null : variant.title,
    sku: variant.sku?.trim() || null, price: Number(variant.price),
    image: safeShopifyImageUrl(variant.image?.url) ?? safeShopifyImageUrl(variant.product.featuredImage?.url),
  });
}

export async function searchOrderCatalogue(context: TenantContext, value: string) {
  const words = value.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
  if (!words.length) return [];
  const reader = await catalogueReader(context);
  const title = "status:active AND " + words.map((word) => `title:${word}*`).join(" AND ");
  const sku = /^[a-z0-9_./-]+$/i.test(value) ? `sku:${value}*` : `sku:"${value.replace(/[\\"]/g, "\\$&")}"`;
  const data = await reader.read(searchQuery, { title, sku }, searchSchema);
  const variants = new Map<string, CatalogueVariant>();
  for (const row of [...data.productVariants.nodes, ...data.products.nodes.flatMap((product) => product.variants.nodes)]) {
    if (row.product.status === "ACTIVE") variants.set(row.id, project(row, reader.shop, data.shop.currencyCode));
  }
  return [...variants.values()].slice(0, 20);
}

export async function verifyOrderCatalogueSelection(context: TenantContext, ids: string[]) {
  const reader = await catalogueReader(context);
  const data = await reader.read(lookupQuery, { ids }, lookupSchema);
  return new Map(data.nodes.filter((row): row is z.infer<typeof variantSchema> => row?.product.status === "ACTIVE")
    .map((row) => [row.id, project(row, reader.shop, data.shop.currencyCode)]));
}
