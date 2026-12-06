"use client";

import { useRef, useState } from "react";
import { CreateOrderForm } from "@/components/orders/create-order-form";
import { CustomerPicker } from "@/components/orders/customer-picker";
import { OrderGstFields } from "@/components/orders/order-gst-fields";
import { OrderItemBuilder } from "@/components/orders/order-item-builder";
import type { CatalogueSearch } from "@/features/orders/catalogue-contract";
import { fictionalId as id } from "../../mock-actions";

const searchCatalogue: CatalogueSearch = async (query) => {
  if (query === "offline") return { status: "unavailable" };
  return { status: "ok", variants: /^pt-shirt|^studio/i.test(query) ? [{
    id: "gid://shopify/ProductVariant/1212", shop: "fictional.myshopify.com", name: "Studio Shirt",
    variant: "Ivory / M", sku: "PT-SHIRT-M", price: 750, currency: "INR", image: "https://cdn.shopify.com/s/files/1/fictional.png",
  }] : [] };
};

export default function ManualPreview() {
  const [receipt, setReceipt] = useState("");
  const recoveredRequest = useRef<FormData | null>(null);
  const date = "2026-12-01";
  const customers = [{ id: id(5), name: "Fictional buyer", phone: "+919876543210" }];
  const itemTypes = [
    { id: id(6), name: "Pants", default_workflow_id: id(7) },
    { id: id(16), name: "Shirt", default_workflow_id: id(17) },
  ];
  const workflows = [
    { id: id(7), name: "Trouser production", item_type_id: id(6) },
    { id: id(17), name: "Shirt production", item_type_id: id(16) },
    { id: id(21), name: "Express shirt", item_type_id: id(16) },
  ];

  return <>
    <CreateOrderForm today={date}
      customerPicker={<CustomerPicker customers={customers} />}
      itemBuilder={<OrderItemBuilder guided catalogueSearch={searchCatalogue} itemTypes={itemTypes} workflows={workflows}
        measurements={[{ id: id(40), customer_id: id(5), item_type_id: id(6), reference_name: "Trouser fit", is_default: true,
          updated_at: date, measurement_data_json: { inseam: "38" }, notes: null }]}
        standardSizes={[]} measurementFields={[]} />}
      paymentModes={[{ id: id(31), name: "UPI" }]}
      gstFields={<OrderGstFields defaultGstRate={18} defaultGstTreatment="taxable_exclusive" gstRegistered />}
      submitAction={async (_previous, data) => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        if (data.get("referenceOrderId") === "RETRY") return { ok: false, message: "Fictional server validation error", reviewOrders: false };
        if (data.get("referenceOrderId") === "UNCERTAIN") return { ok: false, message: "Could not confirm the fictional order", reviewOrders: true };
        if (data.get("referenceOrderId") === "LOST-SAVE") {
          if (!recoveredRequest.current) {
            recoveredRequest.current = data;
            throw new Error("Fictional response lost after save");
          }
          if (recoveredRequest.current !== data || !data.get("requestId")) throw new Error("A retry must preserve the original order submission");
        }
        setReceipt(JSON.stringify([...data.entries()].map(([key, value]) =>
          [key, typeof value === "string" ? value : `${value.name}:${value.type}:${value.size}`])));
        return { ok: true, message: null, reviewOrders: false };
      }} />
    {receipt && <output data-testid="manual-receipt" className="sr-only">{receipt}</output>}
  </>;
}
