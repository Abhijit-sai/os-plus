"use client";

import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OrderSource } from "@/types/database";

const sources = [
  { value: "walk_in", label: "Walk-in" },
  { value: "shopify_manual", label: "Shopify manual" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "other", label: "Other" },
];

export function EditOrderSource({ initialSource, description }: { initialSource: OrderSource; description?: string | null }) {
  const [source, setSource] = useState(initialSource);
  const sourceId = useId();
  const descriptionId = useId();
  return <>
    <div className="grid gap-2">
      <Label htmlFor={sourceId}>Source</Label>
      <select id={sourceId} name="source" value={source}
        onChange={(event) => setSource(event.target.value as OrderSource)}
        className="h-10 rounded-md border bg-background px-3 text-sm">
        {sources.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
    <div hidden={source !== "other"} className="space-y-2">
      <Label htmlFor={descriptionId}>Other order source</Label>
      <Input id={descriptionId} name="sourceOther" defaultValue={description ?? ""} maxLength={120} disabled={source !== "other"} />
    </div>
  </>;
}
