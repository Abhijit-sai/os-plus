"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CatalogueSearch, CatalogueVariant } from "@/features/orders/catalogue-contract";

export function CatalogueThumbnail({ image, name }: { image: string; name: string }) {
  return image ? <Image unoptimized src={image} alt={name} width={48} height={48} referrerPolicy="no-referrer"
    className="size-12 shrink-0 rounded-md border bg-muted object-cover" /> : null;
}

export function GarmentCataloguePicker({ id, label, required, search, variant, onSelect, onNameChange }: {
  id: string;
  label: string;
  required: boolean;
  search?: CatalogueSearch;
  variant?: CatalogueVariant;
  onSelect: (variant?: CatalogueVariant) => void;
  onNameChange: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState<Awaited<ReturnType<CatalogueSearch>>>();
  const term = name.trim();
  const searching = Boolean(search && open && !variant && term.length >= 2 && term.length <= 80);
  useEffect(() => {
    if (!searching || !search) return;
    let current = true;
    const timer = setTimeout(() => {
      void search(term).then(
        (result) => { if (current) setResult(result); },
        () => { if (current) setResult({ status: "unavailable" }); },
      );
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [search, searching, term]);

  const variants = result?.status === "ok" ? result.variants : [];
  const listId = id + "-suggestions";
  const showChoices = Boolean(search && open && term && !variant);

  function choose(choice?: CatalogueVariant) {
    onSelect(choice);
    if (choice) {
      setName(choice.name);
      onNameChange(choice.name);
    }
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="relative grid min-w-0 flex-1 gap-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="flex items-center gap-3">
        {variant?.image ? <CatalogueThumbnail image={variant.image} name={variant.name} /> : null}
        <div className="relative min-w-0 flex-1">
          {search && <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 size-4 text-muted-foreground" />}
          <Input id={id} name={id} value={name} required={required} maxLength={512} autoComplete="off"
            placeholder={search ? "Search Shopify or enter a custom name" : "Enter garment name"}
            className={search ? "min-h-11 pl-9" : "min-h-11"} role={search ? "combobox" : undefined}
            aria-expanded={search ? showChoices : undefined} aria-controls={showChoices ? listId : undefined} aria-autocomplete={search ? "list" : undefined}
            aria-activedescendant={showChoices && active >= 0 ? listId + "-" + active : undefined}
            onFocus={() => { if (!variant && !term) setOpen(true); }}
            onBlur={(event) => {
              if (!event.relatedTarget || !event.currentTarget.closest("[data-garment-picker]")?.contains(event.relatedTarget))
                setOpen(false);
            }}
            onChange={(event) => {
              setName(event.target.value);
              onNameChange(event.target.value);
              onSelect(undefined);
              setActive(-1);
              setResult(undefined);
              setOpen(true);
            }}
            onKeyDown={(event) => {
              if (!search) return;
              if (event.key === "Escape") { setOpen(false); return; }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                if (!term || variant) return;
                event.preventDefault();
                setOpen(true);
                setActive((current) => event.key === "ArrowDown" ? Math.min(variants.length, current + 1)
                  : Math.max(0, current - 1));
              } else if (event.key === "Enter" && showChoices) {
                event.preventDefault();
                choose(variants[active]);
              }
            }} />
        </div>
      </div>
      <input type="hidden" name={id.replace("itemName_", "catalogueVariant_")} value={variant?.id ?? ""}
        data-sku={variant?.sku ?? ""} data-variant={variant?.variant ?? ""} data-image={variant?.image ?? ""} />
      {variant ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 [overflow-wrap:anywhere]">Shopify · {[variant.variant, variant.sku && `SKU ${variant.sku}`].filter(Boolean).join(" · ") || "No SKU"}</span>
          {variant.currency !== "INR" && <span>Listed in {variant.currency}. Enter the INR price.</span>}
          <Button type="button" variant="ghost" size="sm" onClick={() => {
            choose();
            setOpen(true);
            requestAnimationFrame(() => document.getElementById(id)?.focus());
          }}>Change garment</Button>
        </div>
      ) : search && term && !open ? <p className="text-xs text-muted-foreground">Custom garment</p> : null}
      {showChoices && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 rounded-md border bg-background shadow-sm" onMouseDown={(event) => event.preventDefault()}>
          {searching && !result && <p role="status" className="p-3 text-sm text-muted-foreground">Searching Shopify…</p>}
          {result?.status === "unavailable" && <p role="status" className="p-3 text-sm text-muted-foreground">Shopify catalogue is unavailable. You can enter a custom garment.</p>}
          {result?.status === "ok" && !variants.length && <p role="status" className="p-3 text-sm text-muted-foreground">No matching Shopify garments.</p>}
          <ul role="listbox" id={listId} aria-label="Garment suggestions" className="max-h-64 overflow-y-auto divide-y">
            {variants.map((entry, index) => (
              <li key={entry.id} role="option" id={listId + "-" + index} aria-selected={active === index}
                className={active === index ? "bg-teal-50 dark:bg-teal-950" : undefined}>
                <button type="button" tabIndex={-1} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
                  onClick={() => choose(entry)}>
                  {entry.image ? <CatalogueThumbnail image={entry.image} name="" /> : null}
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block font-medium">{entry.name}</span>
                    <span className="block text-xs text-muted-foreground">{[entry.variant, entry.sku && `SKU ${entry.sku}`].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="shrink-0 text-sm tabular-nums">{new Intl.NumberFormat("en-IN", { style: "currency", currency: entry.currency }).format(entry.price)}</span>
                </button>
              </li>
            ))}
            <li role="option" id={listId + "-" + variants.length} aria-selected={active === variants.length}>
              <button type="button" tabIndex={-1} onClick={() => choose()}
                className="min-h-11 w-full px-3 py-2 text-left text-sm font-medium [overflow-wrap:anywhere] hover:bg-muted aria-selected:bg-muted">
                Use “{term}” as a custom garment
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
