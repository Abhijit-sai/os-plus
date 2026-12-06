import type { PackingSlip } from "@/features/orders/packing-slip";

export function packingSlipFixture(itemCount = 2): PackingSlip {
  return {
    id: "fictional-order", number: "ORD-TEST-001", reference: "PT-TEST-001", date: "2026-12-06",
    store: "Fictional Tailoring Studio", logo: null, storeAddress: "12 Sample Lane, Hyderabad 500001",
    billing: { label: "Bill to", lines: ["Fictional Billing", "10 Sample Lane, Hyderabad 500001"] },
    groups: [
      { label: "Courier", address: { label: "Ship to", lines: ["Fictional Buyer", "24 Sample Lane, Hyderabad 500001"] },
        items: Array.from({ length: itemCount - 1 }, (_, index) => ({
          id: `catalogue-${index}`, name: "Studio Shirt with fine embroidery and contrast stitching",
          variant: "Ivory / M", sku: "PT-STUDIO-IVORY-M-SAMPLE-000000001", quantity: 2, image: null,
        })) },
      { label: "Store pickup", address: { label: "Pickup at", lines: ["Fictional Tailoring Studio"] },
        items: [{ id: "custom", name: "Made-to-measure trousers", variant: null, sku: null, quantity: 1, image: null }] },
    ],
    quantity: itemCount * 2 - 1,
  };
}
