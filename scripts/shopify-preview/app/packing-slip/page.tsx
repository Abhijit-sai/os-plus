import { PackingSlipView } from "@/components/orders/packing-slip-view";
import { PackingSlipSheet } from "@/components/orders/packing-slip-sheet";
import { packingSlipFixture } from "./fixture";

export default async function PackingSlipPreview({ searchParams }: { searchParams: Promise<{ sheet?: string }> }) {
  if ((await searchParams).sheet) return <>
    <h1>Fictional order details</h1>
    <PackingSlipSheet orderId="fictional-order" dataHref="/packing-slip/data" downloadHref="/packing-slip/download" />
  </>;
  return <PackingSlipView slip={packingSlipFixture()} downloadHref="/packing-slip/download" />;
}
