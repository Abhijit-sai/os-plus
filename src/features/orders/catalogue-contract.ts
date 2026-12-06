import { z } from "zod";
import { safeShopifyImageUrl } from "@/integrations/shopify/image-reference";

export const catalogueVariantId = z.string().regex(/^gid:\/\/shopify\/ProductVariant\/[1-9][0-9]{0,31}$/);

export const orderCatalogueSnapshot = z.object({
  id: catalogueVariantId,
  shop: z.string().max(128),
  name: z.string().min(1).max(512),
  variant: z.string().max(512).nullable(),
  sku: z.string().max(512).nullable(),
  image: z.string().max(4096).nullable(),
  price: z.number().finite().min(0),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

export type CatalogueVariant = z.infer<typeof orderCatalogueSnapshot>;
export type CatalogueSearch = (query: string) => Promise<
  { status: "ok"; variants: CatalogueVariant[] } | { status: "unavailable" }
>;

export function catalogueSnapshot(input: unknown) {
  const result = orderCatalogueSnapshot.safeParse(input);
  return result.success ? { ...result.data, image: safeShopifyImageUrl(result.data.image) } : null;
}
