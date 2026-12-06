"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PackingSlipPrintButton() {
  return (
    <Button type="button" className="gap-2" onClick={async () => {
      const pictures = document.querySelectorAll<HTMLImageElement>("[data-packing-paper] img");
      await Promise.race([
        Promise.allSettled(Array.from(pictures, (image) => image.decode())),
        new Promise((resolve) => window.setTimeout(resolve, 1800)),
      ]);
      window.print();
    }}>
      <Printer aria-hidden="true" className="size-4" /> Print
    </Button>
  );
}
