"use client";

import { useId, useRef, useState, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DiscountMode } from "@/features/orders/totals";
import { cn } from "@/lib/utils";

export function ChoiceChips({ name, label, options, value, defaultValue, onChange }: {
  name: string;
  label: string;
  options: readonly { value: string; label: string; icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="relative max-w-full">
            <input className="peer sr-only" type="radio" name={name} value={option.value}
              data-choice-label={option.label}
              checked={value === undefined ? undefined : value === option.value}
              defaultChecked={value === undefined ? defaultValue === option.value : undefined}
              onChange={() => onChange?.(option.value)} />
            <span className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm [overflow-wrap:anywhere] hover:bg-muted peer-checked:border-teal-700 peer-checked:bg-teal-50 peer-checked:text-teal-900 peer-focus-visible:ring-2 peer-focus-visible:ring-ring dark:peer-checked:border-teal-400 dark:peer-checked:bg-teal-950 dark:peer-checked:text-teal-100">
              {option.icon ? <option.icon aria-hidden className="size-4 shrink-0" /> : null}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OptionalOrderField({ label, activeLabel, children, className }: {
  label: string;
  activeLabel?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={id}
        onClick={() => {
          setOpen(!open);
          if (!open) requestAnimationFrame(() => document.getElementById(id)?.querySelector<HTMLElement>("textarea, input:not([type=hidden])")?.focus());
        }}>{open && activeLabel ? activeLabel : label}</Button>
      <div id={id} hidden={!open} data-optional-order-field className="pt-3">{children}</div>
    </div>
  );
}

export function NumberStepper({ id, name, value, onChange, min, max, step, label, buttonLabel }: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  min: number;
  max?: number;
  step: "any" | "1";
  label: string;
  buttonLabel: string;
}) {
  const number = Number(value || min);
  const update = (delta: number) => onChange(String(Math.min(max ?? Number.MAX_SAFE_INTEGER,
    Math.max(min, Math.round((number + delta) * 100) / 100))));
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="inline-grid w-fit max-w-full grid-cols-[2.75rem_minmax(0,4.25rem)_2.75rem] rounded-md border">
        <Button type="button" variant="ghost" size="icon" aria-label={`Decrease ${buttonLabel}`}
          disabled={number <= min} onClick={() => update(-1)}>−</Button>
        <Input id={id} name={name} type="number" min={min} max={max} step={step} value={value} required
          onChange={(event) => onChange(event.target.value)}
          className="min-h-11 rounded-none border-y-0 px-1 text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
        <Button type="button" variant="ghost" size="icon" aria-label={`Increase ${buttonLabel}`}
          disabled={max !== undefined && number >= max} onClick={() => update(1)}>+</Button>
      </div>
    </div>
  );
}

export function DiscountFields({ name, suffix = "", label, onChange }: {
  name: string;
  suffix?: string;
  label: string;
  onChange?: (value: number, mode: DiscountMode) => void;
}) {
  const [mode, setMode] = useState<DiscountMode>("amount");
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <input type="hidden" name={name + "Mode" + suffix} value={mode} />
      {discountModes.map((option) => (
        <button type="button" key={option.mode} aria-pressed={mode === option.mode}
          aria-label={option.label} onClick={() => { setMode(option.mode); onChange?.(Number(inputRef.current?.value ?? 0), option.mode); }}
          className={cn("min-h-11 min-w-11 rounded-md border px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring",
            mode === option.mode && "border-teal-700 bg-teal-50 text-teal-900 dark:bg-teal-950 dark:text-teal-100")}>{option.symbol}</button>
      ))}
      <label className="sr-only" htmlFor={id}>{label}</label>
      <Input ref={inputRef} id={id} name={name + "Value" + suffix} type="number" min="0" step="0.01"
        max={mode === "percent" ? 100 : undefined} defaultValue="0"
        onChange={(event) => onChange?.(Number(event.target.value), mode)} className="w-28 min-h-11" />
    </div>
  );
}

const discountModes = [
  { mode: "amount", label: "Discount in rupees", symbol: "₹" },
  { mode: "percent", label: "Discount in percent", symbol: "%" },
] as const;
