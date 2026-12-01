import { notFound } from "next/navigation";
import Customer from "@/app/(tenant)/customers/[customerId]/page";
import Order from "@/app/(tenant)/orders/[orderId]/page";
import Production from "@/app/(tenant)/production/page";
import Workflow from "@/app/(tenant)/production/items/[itemId]/workflow/page";

export default async function OperationsPreview({ params, searchParams }: {
  params: Promise<{ surface: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { surface } = await params;
  if (surface === "production") return <Production searchParams={searchParams} />;
  if (["ready", "running", "blocked", "held", "readonly"].includes(surface)) {
    return <Workflow params={Promise.resolve({ itemId: surface })} />;
  }
  if (["local-order", "paid-order", "unpaid-order", "shopify-order", "held-order"].includes(surface)) {
    return <Order params={Promise.resolve({ orderId: surface })} />;
  }
  if (surface === "returning" || surface === "new") {
    return <Customer params={Promise.resolve({ customerId: surface })} />;
  }
  notFound();
}
