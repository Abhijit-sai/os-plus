import { getPackingSlip } from "@/features/orders/packing-slip";
import { renderPackingSlipPdf } from "@/features/orders/packing-slip-pdf";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const slip = await getPackingSlip(orderId);
  if (slip.unavailable) return new Response("Packing details are unavailable.", { status: 404 });
  const pdf = await renderPackingSlipPdf(slip);
  const reference = (slip.reference || slip.number).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="packing-slip-${reference}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
