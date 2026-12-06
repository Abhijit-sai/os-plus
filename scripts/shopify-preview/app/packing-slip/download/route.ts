import { renderPackingSlipPdf } from "@/features/orders/packing-slip-pdf";
import { packingSlipFixture } from "../fixture";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const slip = packingSlipFixture(params.has("long") ? 40 : 2);
  if (params.has("scripts")) {
    slip.groups[0].address!.lines = [
      "12, హైదరాబాద్ · హైదరాబాద్ 500001", "नई दिल्ली · சென்னை · ಬೆಂಗಳೂರು",
      "തിരുവനന്തപുരം · কলকাতা · અમદાવાદ", "ਅੰਮ੍ਰਿਤਸਰ · ଭୁବନେଶ୍ବର",
    ];
    slip.groups[0].items[0].name = "తెలుగు — Cotton shirt";
  }
  const pdf = await renderPackingSlipPdf(slip);
  return new Response(new Uint8Array(pdf), { headers: {
    "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="packing-slip-test.pdf"',
  } });
}
