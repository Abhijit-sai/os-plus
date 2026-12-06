import { getPackingSlip } from "@/features/orders/packing-slip";

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  return Response.json(await getPackingSlip(orderId), { headers: { "Cache-Control": "private, no-store" } });
}
