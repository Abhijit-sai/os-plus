"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { PackingSlip } from "@/features/orders/packing-slip";
import { PackingSlipView } from "./packing-slip-view";

function PackingSlipContent({ dataHref, downloadHref }: { dataHref: string; downloadHref?: string }) {
  const [slip, setSlip] = useState<PackingSlip>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(dataHref, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("Unable to load packing slip.");
      const result: PackingSlip = await response.json();
      if (!controller.signal.aborted) setSlip(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [dataHref, attempt]);

  if (error) return <div role="alert" className="space-y-3">
    <p>Could not load the packing slip.</p>
    <Button variant="outline" onClick={() => { setError(false); setAttempt(attempt + 1); }}>Retry</Button>
  </div>;
  if (!slip) return <p role="status" className="text-sm text-muted-foreground">Loading packing slip…</p>;
  return <PackingSlipView slip={slip} sheet downloadHref={downloadHref} />;
}

export function PackingSlipSheet({ orderId, dataHref = `/orders/${orderId}/packing-slip/data`, downloadHref }: {
  orderId: string;
  dataHref?: string;
  downloadHref?: string;
}) {
  return <Dialog title="Packing slip" placement="side" side="left" className="max-w-3xl"
    confirmClose={() => true}
    trigger={<span className="inline-flex min-h-10 items-center rounded-md border bg-background px-3 text-sm font-medium hover:bg-accent">Packing slip</span>}>
    <PackingSlipContent dataHref={dataHref} downloadHref={downloadHref} />
  </Dialog>;
}
