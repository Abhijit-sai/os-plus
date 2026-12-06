import { renderPackingSlipPdf } from "@/features/orders/packing-slip-pdf";
import { packingSlipFixture } from "../fixture";

export async function GET(request: Request) {
  const count = new URL(request.url).searchParams.has("long") ? 40 : 2;
  const pdf = await renderPackingSlipPdf(packingSlipFixture(count));
  return new Response(new Uint8Array(pdf), { headers: {
    "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="packing-slip-test.pdf"',
  } });
}
