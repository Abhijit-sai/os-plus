"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { GstTreatment } from "@/types/database";

const taxableTreatments: GstTreatment[] = ["taxable_exclusive", "taxable_inclusive"];

export function OrderGstFields({
  defaultGstRate,
  defaultGstTreatment,
  gstRegistered,
}: {
  defaultGstRate: number;
  defaultGstTreatment: GstTreatment;
  gstRegistered: boolean;
}) {
  const [enabled, setEnabled] = useState(gstRegistered && taxableTreatments.includes(defaultGstTreatment));
  const [treatment, setTreatment] = useState(taxableTreatments.includes(defaultGstTreatment) ? defaultGstTreatment : "taxable_exclusive");
  const [rate, setRate] = useState(String(defaultGstRate));

  if (!gstRegistered) return null;

  return (
    <details className="border-b">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
        GST settings <span className="ml-2 font-normal text-muted-foreground">{enabled ? rate + "%" : "Not applied"}</span>
      </summary>
      <div className="space-y-3 pb-4">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="size-4" />
          Apply GST
        </label>
        {enabled && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="orderGstTreatment">GST treatment</Label>
              <select
                id="orderGstTreatment"
                name="orderGstTreatment"
                value={treatment}
                onChange={(event) => setTreatment(event.target.value as GstTreatment)}
                className="min-h-11 w-full rounded-md border bg-background px-3 text-sm"
              >
                <option value="taxable_exclusive">GST added on top</option>
                <option value="taxable_inclusive">GST included in amount</option>
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="orderGstRate">GST rate %</Label>
              <Input id="orderGstRate" name="orderGstRate" type="number" min="0" max="100" step="0.01" required value={rate} onChange={(event) => setRate(event.target.value)} />
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
