"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  CreateCustomerDialog,
  type InlineCustomerOption,
} from "@/components/customers/create-customer-dialog";
import { buttonVariants } from "@/components/ui/button-variants";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type CustomerOption = InlineCustomerOption;

function normalize(value: string) {
  return value.trim().toLowerCase();
}

function notifyCustomerSelection(customerId: string | null) {
  window.dispatchEvent(new CustomEvent("osplus:customer-selected", { detail: { customerId } }));
}

export function CustomerPicker({
  customers,
  selectedCustomerId,
  onCustomerChange
}: {
  customers: CustomerOption[];
  selectedCustomerId?: string;
  onCustomerChange?: (customerId: string | null) => void;
}) {
  const initialCustomer = customers.find((customer) => customer.id === selectedCustomerId) ?? null;
  const [customerOptions, setCustomerOptions] = useState(customers);
  const [query, setQuery] = useState(initialCustomer ? `${initialCustomer.name}${initialCustomer.phone ? ` · ${initialCustomer.phone}` : ""}` : "");
  const [isOpen, setIsOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerOption | null>(initialCustomer);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const trimmedQuery = normalize(query);
  const phoneQuery = /^[\d+().\s-]+$/.test(query.trim());
  const filteredCustomers = useMemo(() => {
    if (!trimmedQuery) {
      return customerOptions.slice(0, 8);
    }

    return customerOptions
      .filter((customer) => {
        const haystack = `${customer.name} ${customer.phone ?? ""}`.toLowerCase();
        return haystack.includes(trimmedQuery);
      })
      .slice(0, 8);
  }, [customerOptions, trimmedQuery]);

  function selectCustomer(customer: CustomerOption) {
    setCustomerOptions((current) =>
      current.some((option) => option.id === customer.id)
        ? current
        : [customer, ...current],
    );
    setSelectedCustomer(customer);
    setQuery(`${customer.name}${customer.phone ? ` · ${customer.phone}` : ""}`);
    onCustomerChange?.(customer.id);
    inputRef.current?.setCustomValidity("");
    setIsOpen(false);
  }

  useEffect(() => {
    onCustomerChange?.(selectedCustomer?.id ?? null);
    notifyCustomerSelection(selectedCustomer?.id ?? null);
  }, [onCustomerChange, selectedCustomer]);

  return (
    <div
      className="grid gap-2"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <Label htmlFor="customerSearch">Customer</Label>
      <input type="hidden" name="customerId" value={selectedCustomer?.id ?? ""} />
      <div className="relative">
      <Input
        id="customerSearch"
        ref={inputRef}
        value={query}
        onFocus={() => setIsOpen(!selectedCustomer)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && isOpen) {
            event.preventDefault();
            resultsRef.current?.querySelector("button")?.focus();
          } else if (event.key === "Escape" && isOpen) {
            event.preventDefault();
            setIsOpen(false);
          }
        }}
        onChange={(event) => {
          event.currentTarget.setCustomValidity("");
          setQuery(event.target.value);
          setSelectedCustomer(null);
          onCustomerChange?.(null);
          setIsOpen(true);
        }}
        placeholder="Search by name or phone"
        autoComplete="off"
      />
      {isOpen ? (
        <div ref={resultsRef} role="group" aria-label="Matching customers" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-md border bg-background shadow-md">
          {filteredCustomers.map((customer) => (
            <button
              key={customer.id}
              type="button"
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                inputRef.current?.focus();
                selectCustomer(customer);
              }}
              className="flex min-h-11 w-full flex-col px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent"
            >
              <span className="font-medium">{customer.name}</span>
              <span className="text-xs text-muted-foreground">{customer.phone ?? "No phone"}</span>
            </button>
          ))}
          {!filteredCustomers.length ? (
            <div className="p-3 text-sm">
              <p className="text-muted-foreground">No customer found.</p>
            </div>
          ) : null}
        </div>
      ) : null}
      </div>
      <div className="flex items-center gap-3">
        <CreateCustomerDialog
          customers={customerOptions}
          initialPhone={!selectedCustomer && phoneQuery ? query : ""}
          initialName={!selectedCustomer && !phoneQuery ? query.trim() : ""}
          onCustomerResolved={selectCustomer}
          trigger={
            <span className={buttonVariants({ variant: "outline", size: "sm" })}>
              Add customer
            </span>
          }
        />
      </div>
    </div>
  );
}
