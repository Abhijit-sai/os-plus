"use client";

import { useActionState, useId } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { assignShopifyOrderDelivery } from "@/features/orders/shopify-setup-actions";

export function ShopifyDeliveryAssignment({orderId}:{orderId:string}) {
  const id=useId();
  const [message,action,pending]=useActionState(assignShopifyOrderDelivery.bind(null,orderId),"");

  return <Dialog title="Assign delivery" description="Choose how this order will reach the customer." preventClose={pending}
    trigger={<Button asChild className="min-h-11"><span>Assign delivery</span></Button>}>
    <form action={action} className="space-y-3">
    <label htmlFor={id} className="block text-sm font-medium">Delivery method</label>
    <select id={id} name="deliveryType" defaultValue="" required disabled={pending}
      className="min-h-11 w-full rounded-md border border-amber-500 bg-background px-3 py-2 text-sm">
      <option value="" disabled>Choose a delivery method</option>
      <option value="store_pickup">Store pickup</option>
      <option value="self_delivery">Self delivery</option>
      <option value="courier">Courier</option>
    </select>
    <Button type="submit" className="min-h-11" disabled={pending}>{pending?"Assigning delivery…":"Assign delivery"}</Button>
    {message&&<p role="status">{message}</p>}
    </form>
  </Dialog>;
}
