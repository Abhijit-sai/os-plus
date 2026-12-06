import Image from "next/image";
import Link from "next/link";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PackingSlip } from "@/features/orders/packing-slip";
import { PackingSlipPrintButton } from "./packing-slip-print-button";

const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });
const printCss = `
  @page { size: A4; margin: 12mm; }
  @media print {
    body:has([data-packing-paper]) { margin: 0; background: white; }
    body:has([data-packing-paper]) *:not(:has([data-packing-paper])):not([data-packing-paper]):not([data-packing-paper] *) { display: none !important; }
    body :has([data-packing-paper]) { display: block !important; width: auto !important; max-width: none !important; height: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; overflow: visible !important; }
    [data-packing-paper] { display: flex !important; max-width: none !important; min-height: 271mm; margin: 0 !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; font-size: 10pt; }
    [data-packing-paper] tr { break-inside: avoid; }
    [data-packing-paper] thead { display: table-header-group; }
    [data-packing-paper] footer { break-inside: avoid; }
  }
`;

export function PackingSlipView({ slip, downloadHref = `/orders/${slip.id}/packing-slip/download` }: { slip: PackingSlip; downloadHref?: string }) {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={`/orders/${slip.id}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">Back to order</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Packing slip</h1>
        </div>
        {!slip.unavailable && (
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="gap-2">
              <a href={downloadHref}><Download aria-hidden="true" className="size-4" /> Download PDF</a>
            </Button>
            <PackingSlipPrintButton />
          </div>
        )}
      </header>
      {slip.unavailable ? (
        <p role="status" className="rounded-md border p-4 text-sm text-muted-foreground">This order’s packing details are currently unavailable from Shopify.</p>
      ) : (
        <article data-packing-paper className="mx-auto flex min-h-[70vh] max-w-[210mm] flex-col border border-[#d7dbdc] bg-white p-4 text-[#172026] sm:p-8">
          <style>{printCss}</style>
          <div className="flex flex-wrap justify-between gap-5">
            <div className="space-y-2">
              {slip.logo && <Image src={slip.logo} unoptimized loading="eager" alt="" width={112} height={48} className="h-12 w-auto max-w-28 object-contain" />}
              <p className="font-semibold">{slip.store}</p>
            </div>
            <div className="max-w-full text-sm tabular-nums sm:text-right">
              <p className="text-xl font-semibold [overflow-wrap:anywhere]">{slip.reference || slip.number}</p>
              {slip.reference && <p>{slip.number}</p>}
              {slip.date && <time dateTime={slip.date}>{date.format(new Date(slip.date))}</time>}
            </div>
          </div>
          <h2 className="mb-3 mt-6 text-2xl font-semibold tracking-tight">Packing slip</h2>
          {!slip.groups.length && <p className="border-t py-4 text-sm">No items to pack.</p>}
          {slip.groups.map((group) => (
            <section key={group.label} className="space-y-3 border-t border-[#cbd1d3] py-4">
              <h3 className="text-sm font-semibold">{group.label}</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {[group.address, slip.billing].map((address) => address && (
                  <div key={address.label} className="text-sm [overflow-wrap:anywhere]">
                    <p className="font-semibold">{address.label}</p>
                    {address.lines.map((line, index) => <p key={index} className="whitespace-pre-line">{line}</p>)}
                  </div>
                ))}
              </div>
              <table className="w-full table-fixed border-collapse text-sm">
                <thead className="border-y border-[#cbd1d3] text-left">
                  <tr><th scope="col" className="w-[45%] py-2 pr-2">Item</th><th scope="col" className="w-[23%] pr-2">Variant / Size</th><th scope="col" className="w-[22%] pr-2">SKU</th><th scope="col" className="w-[10%] text-right">Qty</th></tr>
                </thead>
                <tbody className="divide-y divide-[#cbd1d3]">
                  {group.items.map((item) => (
                    <tr key={item.id} className="align-top">
                      <td className="py-2 pr-2 [overflow-wrap:anywhere]"><div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                        {item.image && <Image src={item.image} unoptimized loading="eager" alt="" width={42} height={42} className="size-10 shrink-0 rounded object-cover" />}
                        <span className="min-w-0 font-medium">{item.name}</span>
                      </div></td>
                      <td className="py-2 pr-2 [overflow-wrap:anywhere]">{item.variant || "—"}</td>
                      <td className="py-2 pr-2 [overflow-wrap:anywhere]">{item.sku || "—"}</td>
                      <td className="py-2 text-right font-medium tabular-nums">{item.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
          <p className="border-t border-[#cbd1d3] py-3 text-sm font-semibold">{slip.quantity} {slip.quantity === 1 ? "item" : "items"}</p>
          <footer className="mt-auto border-t border-[#cbd1d3] pt-2 text-[11px] leading-snug">
            <p className="font-medium">{slip.store}</p>
            {slip.storeAddress && <p>{slip.storeAddress.replace(/\s+/g, " ")}</p>}
          </footer>
        </article>
      )}
    </div>
  );
}
