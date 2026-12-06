import { getPackingSlip } from "@/features/orders/packing-slip";
import { PackingSlipView } from "@/components/orders/packing-slip-view";

export default async function PackingSlipPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return <PackingSlipView slip={await getPackingSlip(orderId)} />;
}
