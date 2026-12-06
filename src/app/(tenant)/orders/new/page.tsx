import { CreateOrderForm } from "@/components/orders/create-order-form";
import { CustomerPicker } from "@/components/orders/customer-picker";
import { OrderGstFields } from "@/components/orders/order-gst-fields";
import { OrderItemBuilder } from "@/components/orders/order-item-builder";
import { createOrderFormAction } from "@/features/orders/actions";
import { getNewOrderPageData } from "@/features/orders/queries";
import { searchOrderCatalogueAction } from "@/features/orders/catalogue-actions";
import { orderCatalogueSearchEnabled } from "@/features/orders/shopify-catalogue";
import { indiaBusinessDate } from "@/features/orders/delivery-date";

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams?: Promise<{ customerId?: string }>;
}) {
  const { customerId } = (await searchParams) ?? {};
  const { context, customers, itemTypes, workflows, paymentModes, customerMeasurements, measurementFields, standardSizes } =
    await getNewOrderPageData(customerId);

  return (
    <CreateOrderForm
      today={indiaBusinessDate()}
      submitAction={createOrderFormAction}
      paymentModes={paymentModes.map(({ id, name }) => ({ id, name }))}
      customerPicker={
        <CustomerPicker
          customers={customers.map(({ id, name, phone }) => ({ id, name, phone }))}
          selectedCustomerId={customerId}
        />
      }
      itemBuilder={
        <OrderItemBuilder
          guided
          catalogueSearch={orderCatalogueSearchEnabled(context.tenant.id) ? searchOrderCatalogueAction : undefined}
          itemTypes={itemTypes.map(({ id, name, default_workflow_id }) => ({ id, name, default_workflow_id }))}
          workflows={workflows.map(({ id, name, description, item_type_id }) => ({ id, name, description, item_type_id }))}
          measurements={customerMeasurements}
          measurementFields={measurementFields}
          standardSizes={standardSizes}
          selectedCustomerId={customerId}
        />
      }
      gstFields={
        <OrderGstFields
          defaultGstRate={Number(context.tenant.default_sales_gst_rate ?? 0)}
          defaultGstTreatment={context.tenant.default_order_gst_treatment ?? "not_applicable"}
          gstRegistered={Boolean(context.tenant.gst_registered)}
        />
      }
    />
  );
}
