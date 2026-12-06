"use client";

import * as React from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChoiceChips, DiscountFields, NumberStepper, OptionalOrderField } from "./order-form-controls";
import { GarmentCataloguePicker } from "./garment-catalogue-picker";
import { GarmentReferenceImages } from "./garment-reference-images";
import type { CatalogueSearch, CatalogueVariant } from "@/features/orders/catalogue-contract";
import { garmentSizes } from "@/features/orders/garment-sizes";
import { discountAmount, type DiscountMode } from "@/features/orders/totals";
import type { CustomerMeasurement, ItemTypeMeasurementField, ItemTypeStandardSize, Json } from "@/types/database";

type Option = {
  id: string;
  name: string;
  icon_emoji?: string | null;
  icon_kind?: "emoji" | "lucide" | null;
  icon_name?: string | null;
  icon_color?: string | null;
  description?: string | null;
  item_type_id?: string | null;
  default_workflow_id?: string | null;
};

type MeasurementOption = Pick<
  CustomerMeasurement,
  "id" | "customer_id" | "item_type_id" | "reference_name" | "measurement_data_json" | "notes" | "is_default" | "updated_at"
>;

type MeasurementFieldStandard = Pick<
  ItemTypeMeasurementField,
  "id" | "item_type_id" | "field_key" | "field_label" | "unit" | "sort_order" | "is_required" | "help_text"
>;

type StandardSizeOption = Pick<
  ItemTypeStandardSize,
  "id" | "item_type_id" | "size_label" | "measurement_data_json" | "sort_order" | "is_active" | "updated_at"
>;

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const sizeChoices = garmentSizes.map((size) => ({ value: size, label: size }));

const deliveryOptions = [
  { value: "store_pickup", label: "Store pickup" },
  { value: "self_delivery", label: "Self delivery" },
  { value: "courier", label: "Courier" }
];

function createRowId() {
  return `row_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getMeasurementEntries(measurementData: Json) {
  if (!measurementData || Array.isArray(measurementData) || typeof measurementData !== "object") {
    return [];
  }

  return Object.entries(measurementData).filter((entry): entry is [string, string] => typeof entry[1] === "string");
}

function buildMeasurementLabel({
  itemTypeName,
  measurement,
  updatedAt
}: {
  itemTypeName?: string | null;
  measurement: Pick<MeasurementOption, "reference_name" | "is_default">;
  updatedAt?: string | null;
}) {
  const baseLabel = measurement.reference_name?.trim() || itemTypeName || "Measurement";
  const parts = [baseLabel];

  if (measurement.is_default) {
    parts.push("default");
  }

  if (itemTypeName && baseLabel !== itemTypeName) {
    parts.push(itemTypeName);
  }

  if (updatedAt) {
    parts.push(`updated ${formatDateTime(updatedAt)}`);
  }

  return parts.join(" · ");
}

function buildStandardSizeLabel(size: Pick<StandardSizeOption, "size_label" | "updated_at">) {
  return `${size.size_label} · standard size · updated ${formatDateTime(size.updated_at)}`;
}

function formatMeasurementEntries({
  entries,
  standards
}: {
  entries: [string, string][];
  standards: MeasurementFieldStandard[];
}) {
  const standardByKey = new Map(standards.map((field) => [field.field_key, field]));
  const standardKeyOrder = new Map(standards.map((field, index) => [field.field_key, index]));

  return [...entries]
    .sort(([firstKey], [secondKey]) => {
      const firstIndex = standardKeyOrder.get(firstKey) ?? Number.MAX_SAFE_INTEGER;
      const secondIndex = standardKeyOrder.get(secondKey) ?? Number.MAX_SAFE_INTEGER;

      if (firstIndex !== secondIndex) {
        return firstIndex - secondIndex;
      }

      return firstKey.localeCompare(secondKey);
    })
    .map(([key, value]) => {
      const standard = standardByKey.get(key);

      return {
        key,
        label: standard?.field_label ?? key,
        unit: standard?.unit ?? null,
        value
      };
    });
}

function formatDateTime(date: string | null) {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(date));
}

function QuickAddMeasurementDialog({
  customerId,
  itemTypeId,
  itemTypeName,
  standards,
  onCreated
}: {
  customerId: string;
  itemTypeId: string;
  itemTypeName: string;
  standards: MeasurementFieldStandard[];
  onCreated: (measurement: MeasurementOption) => void;
}) {
  const [referenceName, setReferenceName] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [isDefault, setIsDefault] = React.useState(false);
  const [rows, setRows] = React.useState(() => {
    const standardRows = standards.map((field) => ({ key: field.field_key, value: "", standard: field }));
    const extraRows = Array.from({ length: Math.max(3, 6 - standardRows.length) }).map(() => ({ key: "", value: "", standard: null }));
    return [...standardRows, ...extraRows];
  });
  const [error, setError] = React.useState<string | null>(null);
  const [isSaving, setIsSaving] = React.useState(false);

  async function save(close: () => void) {
    setError(null);
    const measurementData = rows.reduce<Record<string, string>>((accumulator, row) => {
      const key = row.key.trim();
      const value = row.value.trim();

      if (key && value) {
        accumulator[key] = value;
      }

      return accumulator;
    }, {});

    if (!Object.keys(measurementData).length) {
      setError("Add at least one measurement field.");
      return;
    }

    const missingRequiredField = rows.find((row) => row.standard?.is_required && !row.value.trim());

    if (missingRequiredField?.standard) {
      setError(`Add ${missingRequiredField.standard.field_label} before saving this ${itemTypeName} measurement.`);
      return;
    }

    setIsSaving(true);

    try {
      const response = await fetch("/api/customer-measurements", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          customerId,
          itemTypeId,
          referenceName: referenceName.trim() || null,
          notes: notes.trim() || null,
          isDefault,
          measurementData
        })
      });
      const payload = (await response.json()) as { measurement?: MeasurementOption; error?: string };

      if (!response.ok || !payload.measurement) {
        throw new Error(payload.error ?? "Unable to add measurement.");
      }

      onCreated(payload.measurement);
      setReferenceName("");
      setNotes("");
      setIsDefault(false);
      setRows([
        ...standards.map((field) => ({ key: field.field_key, value: "", standard: field })),
        ...Array.from({ length: Math.max(3, 6 - standards.length) }).map(() => ({ key: "", value: "", standard: null }))
      ]);
      close();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Unable to add measurement.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      title="Add measurements"
      description={`Save a ${itemTypeName} measurement and link it to this item.`}
      confirmClose={() => true}
      trigger={
        <span className="inline-flex h-9 items-center justify-center rounded-md border bg-background px-3 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground">
          Add measurements
        </span>
      }
      className="max-w-2xl"
    >
      {({ close }) => (
        <div className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor={`quick-reference-${itemTypeId}`}>Reference name</Label>
            <Input
              id={`quick-reference-${itemTypeId}`}
              value={referenceName}
              onChange={(event) => setReferenceName(event.target.value)}
              placeholder="Wedding blouse, May trial, latest"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`quick-notes-${itemTypeId}`}>Notes</Label>
            <Input
              id={`quick-notes-${itemTypeId}`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Fit notes or alteration context"
            />
          </div>
          <div className="space-y-2">
            <div>
              <p className="text-sm font-medium">Fields</p>
              <p className="text-xs text-muted-foreground">
                {standards.length
                  ? `${standards.length} tenant standard fields${standards.some((field) => field.is_required) ? ", required fields marked" : ""}.`
                  : `No ${itemTypeName} standards yet. Add the fields needed for this measurement.`}
              </p>
            </div>
            <div className="space-y-2 rounded-md border p-3">
              {rows.map((row, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-2">
                  {row.standard ? (
                    <div className="flex min-h-10 items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 text-sm">
                      <span className="min-w-0 truncate font-medium">{row.standard.field_label}</span>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        {row.standard.unit ? row.standard.unit : null}
                        {row.standard.is_required ? (
                          <span className="rounded-full bg-neutral-950 px-2 py-0.5 text-[11px] font-medium text-white">
                            required
                          </span>
                        ) : null}
                      </span>
                    </div>
                  ) : (
                    <Input
                      value={row.key}
                      onChange={(event) =>
                        setRows((current) =>
                          current.map((currentRow, rowIndex) =>
                            rowIndex === index ? { ...currentRow, key: event.target.value } : currentRow
                          )
                        )
                      }
                      placeholder={index === 0 ? "Chest" : "Extra field"}
                    />
                  )}
                  <Input
                    value={row.value}
                    required={row.standard?.is_required ?? false}
                    onChange={(event) =>
                      setRows((current) =>
                        current.map((currentRow, rowIndex) =>
                          rowIndex === index ? { ...currentRow, value: event.target.value } : currentRow
                        )
                      )
                    }
                    placeholder={row.standard?.unit ? `Value in ${row.standard.unit}` : index === 0 ? "40" : "Value"}
                  />
                  {row.standard?.help_text ? (
                    <p className="text-xs text-muted-foreground sm:col-span-2">{row.standard.help_text}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isDefault} onChange={(event) => setIsDefault(event.target.checked)} className="h-4 w-4" />
            Mark as default for {itemTypeName}
          </label>
          {error ? <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => save(close)} disabled={isSaving}>
              {isSaving ? "Saving..." : "Save and select"}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function OrderItemBuilder({
  itemTypes,
  workflows,
  measurements,
  measurementFields,
  standardSizes,
  selectedCustomerId,
  guided = false,
  catalogueSearch,
}: {
  itemTypes: Option[];
  workflows: Option[];
  measurements: MeasurementOption[];
  measurementFields: MeasurementFieldStandard[];
  standardSizes: StandardSizeOption[];
  selectedCustomerId?: string;
  guided?: boolean;
  catalogueSearch?: CatalogueSearch;
}) {
  const [rowIds, setRowIds] = React.useState(["row_1"]);
  const [availableMeasurementRecords, setAvailableMeasurementRecords] = React.useState(measurements);
  const [activeCustomerId, setActiveCustomerId] = React.useState(selectedCustomerId ?? "");
  const [itemTypeByRowId, setItemTypeByRowId] = React.useState<Record<string, string>>({});
  const [workflowByRowId, setWorkflowByRowId] = React.useState<Record<string, string>>({});
  const [fitReferenceByRowId, setFitReferenceByRowId] = React.useState<Record<string, string>>({});
  const itemTypeById = React.useMemo(() => new Map(itemTypes.map((itemType) => [itemType.id, itemType])), [itemTypes]);
  const customerIdRef = React.useRef(selectedCustomerId ?? "");
  type Commerce = { name: string; size: string; quantity: string; price: string; discount: number; mode: DiscountMode; variant?: CatalogueVariant };
  const emptyCommerce: Commerce = { name: "", size: "", quantity: "1", price: "0", discount: 0, mode: "amount" };
  const [commerceByRowId, setCommerceByRowId] = React.useState<Record<string, Commerce>>({});
  const [openRows, setOpenRows] = React.useState<string[]>(["row_1"]);

  function updateCommerce(rowId: string, changes: Partial<Commerce>) {
    setCommerceByRowId((current) => ({ ...current, [rowId]: { ...(current[rowId] ?? emptyCommerce), ...changes } }));
  }

  function chooseItemType(rowId: string, typeId: string) {
    const defaultWorkflowId = guided ? itemTypeById.get(typeId)?.default_workflow_id : undefined;
    const compatible = (option: Option) => !option.item_type_id || !typeId || option.item_type_id === typeId;
    setItemTypeByRowId((current) => ({ ...current, [rowId]: typeId }));
    if (guided) updateCommerce(rowId, { size: "" });
    setWorkflowByRowId((current) => ({
      ...current,
      [rowId]: workflows.find((workflow) => workflow.id === defaultWorkflowId && compatible(workflow))?.id
        ?? workflows.find((workflow) => workflow.id === current[rowId] && compatible(workflow))?.id
        ?? "",
    }));
    setFitReferenceByRowId((current) => ({ ...current, [rowId]: "" }));
  }

  React.useEffect(() => {
    function handleCustomerSelection(event: Event) {
      const customerId = (event as CustomEvent<{ customerId: string | null }>).detail?.customerId ?? "";
      if (customerIdRef.current === customerId) return;
      customerIdRef.current = customerId;
      setActiveCustomerId(customerId);
      setFitReferenceByRowId((current) =>
        Object.fromEntries(Object.entries(current).filter(([, value]) => !value.startsWith("customer:")))
      );
    }

    window.addEventListener("osplus:customer-selected", handleCustomerSelection);
    return () => window.removeEventListener("osplus:customer-selected", handleCustomerSelection);
  }, []);

  function addRow() {
    const rowId = createRowId();
    setRowIds((current) => [...current, rowId]);
    if (guided) {
      setOpenRows((current) => [...current.filter((id) => {
        const item = commerceByRowId[id];
        return !item?.name.trim() || !itemTypeByRowId[id] || !workflowByRowId[id] || !item.price ||
          !Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 1;
      }), rowId]);
      requestAnimationFrame(() => document.getElementById(`itemName_${rowId}`)?.focus());
    }
  }

  function removeRow(rowId: string) {
    setRowIds((current) => (current.length === 1 ? current : current.filter((id) => id !== rowId)));
    setOpenRows((current) => current.filter((id) => id !== rowId));
    setCommerceByRowId((current) => {
      const next = { ...current };
      delete next[rowId];
      return next;
    });
    setItemTypeByRowId((current) => {
      const next = { ...current };
      delete next[rowId];
      return next;
    });
    setFitReferenceByRowId((current) => {
      const next = { ...current };
      delete next[rowId];
      return next;
    });
    setWorkflowByRowId((current) => {
      const next = { ...current };
      delete next[rowId];
      return next;
    });
  }

  return (
    <div className="space-y-4">
        <div className="divide-y border-y">
          {rowIds.map((rowId, index) => {
            const selectedItemTypeId = itemTypeByRowId[rowId] ?? "";
            const commerce = commerceByRowId[rowId] ?? emptyCommerce;
            const lineSubtotal = Number(commerce.price) * Number(commerce.quantity);
            const lineTotal = Math.max(0, lineSubtotal - discountAmount(lineSubtotal, commerce.discount, commerce.mode));
            const itemNameId = `itemName_${rowId}`;
            const numberedLabel = rowIds.length > 1 ? ` ${index + 1}` : "";
            const availableWorkflows = workflows.filter(
              (workflow) =>
                !workflow.item_type_id ||
                !selectedItemTypeId ||
                workflow.item_type_id === selectedItemTypeId,
            );
            const workflowDescription = availableWorkflows.find((workflow) => workflow.id === workflowByRowId[rowId])?.description;
            const availableStandardSizes = selectedItemTypeId
              ? standardSizes.filter((size) => size.item_type_id === selectedItemTypeId)
              : [];
            const availableMeasurements = availableMeasurementRecords.filter(
              (measurement) =>
                measurement.customer_id === activeCustomerId &&
                (!selectedItemTypeId || !measurement.item_type_id || measurement.item_type_id === selectedItemTypeId)
            );
            const selectedFitReference = fitReferenceByRowId[rowId] ?? "";
            const selectedMeasurementId = selectedFitReference.startsWith("customer:") ? selectedFitReference.replace("customer:", "") : "";
            const selectedStandardSizeId = selectedFitReference.startsWith("standard:") ? selectedFitReference.replace("standard:", "") : "";
            const selectedMeasurement = availableMeasurements.find((measurement) => measurement.id === selectedMeasurementId) ?? null;
            const selectedStandardSize = availableStandardSizes.find((size) => size.id === selectedStandardSizeId) ?? null;
            const selectedMeasurementEntries = selectedMeasurement ? getMeasurementEntries(selectedMeasurement.measurement_data_json) : [];
            const selectedStandardSizeEntries = selectedStandardSize ? getMeasurementEntries(selectedStandardSize.measurement_data_json) : [];
            const standardsForItemType = selectedItemTypeId
              ? measurementFields.filter((field) => field.item_type_id === selectedItemTypeId).sort((a, b) => a.sort_order - b.sort_order)
              : [];
            const selectedMeasurementStandards = selectedMeasurement?.item_type_id
              ? measurementFields
                  .filter((field) => field.item_type_id === selectedMeasurement.item_type_id)
                  .sort((a, b) => a.sort_order - b.sort_order)
              : [];
            const selectedMeasurementDisplayEntries = formatMeasurementEntries({
              entries: selectedMeasurementEntries,
              standards: selectedMeasurementStandards
            });
            const selectedStandardSizeDisplayEntries = formatMeasurementEntries({
              entries: selectedStandardSizeEntries,
              standards: standardsForItemType
            });
            const measurementButton = activeCustomerId && selectedItemTypeId ? <QuickAddMeasurementDialog
              key={`${rowId}-${activeCustomerId}-${selectedItemTypeId}`} customerId={activeCustomerId} itemTypeId={selectedItemTypeId}
              itemTypeName={itemTypeById.get(selectedItemTypeId)?.name ?? "item"} standards={standardsForItemType}
              onCreated={(measurement) => {
                setAvailableMeasurementRecords((current) => [measurement, ...current]);
                setFitReferenceByRowId((current) => ({ ...current, [rowId]: `customer:${measurement.id}` }));
              }} /> : null;
            const Row = guided ? "details" : "div";

            return (
              <Row key={rowId} className="group/garment min-w-0 space-y-4 py-4" open={guided ? openRows.includes(rowId) : undefined}
                onToggle={guided ? (event) => {
                  if (event.target !== event.currentTarget || !(event.currentTarget instanceof HTMLDetailsElement)) return;
                  const isOpen = event.currentTarget.open;
                  setOpenRows((current) => isOpen === current.includes(rowId) ? current : isOpen ? [...current, rowId] : current.filter((id) => id !== rowId));
                } : undefined}>
                {guided && <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-md px-2 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0 -rotate-90 transition-transform group-open/garment:rotate-0" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block font-medium">{commerce.name || `Garment ${index + 1}`}</span>
                    {commerce.name && <span className="block text-xs text-muted-foreground">
                      {[itemTypeById.get(selectedItemTypeId)?.name, commerce.size && `Size ${commerce.size}`, `Qty ${commerce.quantity || "1"}`].filter(Boolean).join(" · ")}
                    </span>}
                  </span>
                  {commerce.name && <span className="shrink-0 text-sm tabular-nums">{currency.format(lineTotal)}</span>}
                </summary>}
                <input type="hidden" name="itemRowId" value={rowId} />
                <div className="flex items-end gap-3">
                  {guided ? (
                    <div data-garment-picker className="min-w-0 flex-1">
                      <GarmentCataloguePicker id={itemNameId} label={"Garment name" + numberedLabel} required={index === 0}
                        variant={commerce.variant} search={catalogueSearch}
                        onNameChange={(name) => updateCommerce(rowId, { name })}
                        onSelect={(variant) => {
                          updateCommerce(rowId, { variant, ...(variant ? { price: variant.currency === "INR" ? variant.price.toFixed(2) : "" } : {}) });
                          if (variant) requestAnimationFrame(() => document.getElementById(itemNameId)?.dispatchEvent(new Event("input", { bubbles: true })));
                        }} />
                    </div>
                  ) : (
                    <div className="grid min-w-0 flex-1 gap-2">
                      <Label htmlFor={itemNameId}>{"Item name" + numberedLabel}</Label>
                      <Input id={itemNameId} name={itemNameId} className="min-h-11" required={index === 0} />
                    </div>
                  )}
                  {rowIds.length > 1 && <Button type="button" variant="ghost" size="icon" className="size-11" onClick={() => removeRow(rowId)} aria-label={`Remove item ${index + 1}`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>}
                </div>
                {guided ? (
                  <div className="space-y-4">
                    <ChoiceChips name={`itemTypeId_${rowId}`} label="Garment type" value={selectedItemTypeId}
                      options={itemTypes.map(({ id, name }) => ({ value: id, label: name }))}
                      onChange={(id) => chooseItemType(rowId, id)} />
                    {selectedItemTypeId && (availableWorkflows.length > 0 ? <ChoiceChips name={`workflowId_${rowId}`} label="Workflow" value={workflowByRowId[rowId] ?? ""}
                      options={availableWorkflows.map(({ id, name }) => ({ value: id, label: name }))}
                      onChange={(id) => setWorkflowByRowId((current) => ({ ...current, [rowId]: id }))} />
                      : <p className="text-sm text-muted-foreground">No workflow is configured for this garment type.</p>)}
                    {workflowDescription && <p className="text-sm text-muted-foreground">{workflowDescription}</p>}
                    {selectedItemTypeId && <div className="flex flex-wrap items-end gap-3">
                      <ChoiceChips name={`garmentSize_${rowId}`} label="Size (optional)" value={commerce.size} options={sizeChoices}
                        onChange={(size) => {
                          updateCommerce(rowId, { size });
                          const standard = availableStandardSizes.find((entry) => entry.size_label.trim().toUpperCase() === size);
                          setFitReferenceByRowId((current) => current[rowId]?.startsWith("customer:") ? current : { ...current, [rowId]: standard ? `standard:${standard.id}` : "" });
                        }} />
                      {measurementButton}
                      {commerce.size && <Button type="button" variant="ghost" className="min-h-11" onClick={() => {
                        updateCommerce(rowId, { size: "" });
                        setFitReferenceByRowId((current) => current[rowId]?.startsWith("standard:") ? { ...current, [rowId]: "" } : current);
                      }}>Clear size</Button>}
                      {selectedFitReference.startsWith("customer:") && <p className="basis-full text-xs text-muted-foreground">Measurements linked · {selectedMeasurement?.reference_name}</p>}
                    </div>}
                    <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
                      <div className="grid min-w-0 flex-1 basis-40 gap-2">
                        <Label htmlFor={`itemUnitPrice_${rowId}`}>Unit price</Label>
                        <Input id={`itemUnitPrice_${rowId}`} name={`itemUnitPrice_${rowId}`} type="number" min="0" step="0.01" required
                          value={commerce.price} onChange={(event) => updateCommerce(rowId, { price: event.target.value })}
                          className="min-h-11" />
                        <OptionalOrderField label="Add item discount" activeLabel="Hide item discount">
                          <DiscountFields name="itemDiscount" suffix={"_" + rowId} label="Item discount"
                            onChange={(discount, mode) => updateCommerce(rowId, { discount, mode })} />
                        </OptionalOrderField>
                      </div>
                      <NumberStepper id={`itemQuantity_${rowId}`} name={`itemQuantity_${rowId}`} min={1} step="1"
                        value={commerce.quantity} label="Quantity" buttonLabel="quantity"
                        onChange={(quantity) => updateCommerce(rowId, { quantity })} />
                      <div className="grid gap-2 text-sm">
                        <p className="font-medium">Line total</p>
                        <p className="py-2 font-semibold tabular-nums">{currency.format(lineTotal)}</p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)]">
                <div className="col-span-2 grid min-w-0 gap-2 sm:col-span-1">
                  <Label htmlFor={`itemTypeId_${rowId}`}>
                    {guided ? "Garment type" : "Item type"}
                  </Label>
                  <select
                    id={`itemTypeId_${rowId}`}
                    name={`itemTypeId_${rowId}`}
                    className="min-h-11 w-full min-w-0 rounded-md border bg-background px-3 text-sm"
                    required={index === 0}
                    onChange={(event) => chooseItemType(rowId, event.target.value)}
                  >
                    <option value="">Select type</option>
                    {itemTypes.map((itemType) => (
                      <option key={itemType.id} value={itemType.id}>
                        {itemType.name}
                      </option>
                    ))}
                  </select>
                </div>
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor={`itemQuantity_${rowId}`}>Quantity</Label>
                    <Input id={`itemQuantity_${rowId}`} name={`itemQuantity_${rowId}`} className="min-h-11" type="number" min="1" defaultValue="1" />
                  </div>
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor={`itemUnitPrice_${rowId}`}>Unit price</Label>
                    <Input id={`itemUnitPrice_${rowId}`} name={`itemUnitPrice_${rowId}`} className="min-h-11" type="number" min="0" step="0.01" defaultValue="0" />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`workflowId_${rowId}`}>Workflow</Label>
                  <select
                    id={`workflowId_${rowId}`}
                    name={`workflowId_${rowId}`}
                    className="min-h-11 w-full min-w-0 rounded-md border bg-background px-3 text-sm"
                    value={workflowByRowId[rowId] ?? ""}
                    onChange={(event) => setWorkflowByRowId((current) => ({ ...current, [rowId]: event.target.value }))}
                    required={index === 0}
                  >
                    <option value="">Select workflow</option>
                    {availableWorkflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}
                  </select>
                  {workflowDescription && <p className="text-sm text-muted-foreground">{workflowDescription}</p>}
                </div>
                  </>
                )}
                <details className={guided ? "group/custom border-t" : undefined} open={guided ? undefined : true}>
                  {guided && <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 py-2 text-sm font-medium hover:underline focus-visible:ring-2 focus-visible:ring-ring">Add customizations <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open/custom:rotate-180" /></summary>}
                  <div className="space-y-4 py-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-2">
                        <Label htmlFor={`itemDescription_${rowId}`}>Customization</Label>
                        <Input id={`itemDescription_${rowId}`} name={`itemDescription_${rowId}`} />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor={`itemNotes_${rowId}`}>Internal item notes</Label>
                        <Input id={`itemNotes_${rowId}`} name={`itemNotes_${rowId}`} />
                      </div>
                      {!guided && (
                        <div className="grid gap-2">
                          <Label htmlFor={`itemDiscountAmount_${rowId}`}>Discount</Label>
                          <Input id={`itemDiscountAmount_${rowId}`} name={`itemDiscountAmount_${rowId}`} type="number" min="0" step="0.01" defaultValue="0" />
                        </div>
                      )}
                      <div className="grid gap-2">
                        <Label htmlFor={`itemColor_${rowId}`}>Color</Label>
                        <Input id={`itemColor_${rowId}`} name={`itemColor_${rowId}`} />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor={`expectedCompletionDate_${rowId}`}>Expected completion <span className="text-muted-foreground">(optional)</span></Label>
                        <Input id={`expectedCompletionDate_${rowId}`} name={`expectedCompletionDate_${rowId}`} type="date" />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor={`deliveryTypeOverride_${rowId}`}>Delivery override</Label>
                        <select id={`deliveryTypeOverride_${rowId}`} name={`deliveryTypeOverride_${rowId}`} className="min-h-10 rounded-md border bg-background px-3 text-sm">
                          <option value="">Use order delivery</option>
                          {deliveryOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                      </div>
                    </div>
                    {guided && <GarmentReferenceImages rowId={rowId} />}
              <div className="rounded-md border bg-muted/20 p-3">
                <div className="grid gap-3 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:items-start">
                  <div>
                    <Label htmlFor={`fitReference_${rowId}`}>Fit reference</Label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Standard sizes come from the item type. Customer measurements appear after customer selection.
                    </p>
                  </div>
                  <div className="grid min-w-0 gap-2">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <select
                        id={`fitReference_${rowId}`}
                        name={`fitReference_${rowId}`}
                        className="h-10 min-w-0 w-full flex-1 rounded-md border bg-background px-3 text-sm"
                        disabled={!selectedItemTypeId || (!availableStandardSizes.length && !availableMeasurements.length)}
                        value={selectedFitReference}
                        onChange={(event) => setFitReferenceByRowId((current) => ({ ...current, [rowId]: event.target.value }))}
                      >
                        <option value="">
                          {!selectedItemTypeId
                            ? "Select item type first"
                            : availableStandardSizes.length || availableMeasurements.length
                              ? "No fit reference linked"
                              : "No standard size or customer measurement"}
                        </option>
                        {availableStandardSizes.length ? (
                          <optgroup label="Standard sizes">
                            {availableStandardSizes.map((size) => (
                              <option key={size.id} value={`standard:${size.id}`}>
                                {buildStandardSizeLabel(size)}
                              </option>
                            ))}
                          </optgroup>
                        ) : null}
                        {availableMeasurements.length ? (
                          <optgroup label="Customer measurements">
                            {availableMeasurements.map((measurement) => {
                              const itemType = measurement.item_type_id ? itemTypeById.get(measurement.item_type_id)?.name : "General";

                              return (
                                <option key={measurement.id} value={`customer:${measurement.id}`}>
                                  {buildMeasurementLabel({
                                    itemTypeName: itemType,
                                    measurement,
                                    updatedAt: measurement.updated_at
                                  })}
                                </option>
                              );
                            })}
                          </optgroup>
                        ) : null}
                      </select>
                      {!guided && measurementButton}
                    </div>
                    {selectedStandardSize ? (
                      <div className="rounded-md border bg-background p-3 text-sm">
                        <div>
                          <p className="font-medium">{selectedStandardSize.size_label}</p>
                          <p className="text-xs text-muted-foreground">
                            Standard {itemTypeById.get(selectedStandardSize.item_type_id)?.name ?? "item"} size · Updated{" "}
                            {formatDateTime(selectedStandardSize.updated_at)}
                          </p>
                        </div>
                        {selectedStandardSizeDisplayEntries.length ? (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {selectedStandardSizeDisplayEntries.slice(0, 6).map(({ key, label, unit, value }) => (
                              <div key={key} className="rounded-md bg-muted px-2 py-1 text-xs">
                                <span className="font-medium">{label}</span>
                                <span className="text-muted-foreground">
                                  : {value}
                                  {unit ? ` ${unit}` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {selectedMeasurement ? (
                      <div className="rounded-md border bg-background p-3 text-sm">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">
                              {buildMeasurementLabel({
                                itemTypeName: selectedMeasurement.item_type_id
                                  ? itemTypeById.get(selectedMeasurement.item_type_id)?.name
                                  : "General measurement",
                                measurement: selectedMeasurement
                              })}
                            </p>
                            <p className="text-xs text-muted-foreground">Updated {formatDateTime(selectedMeasurement.updated_at)}</p>
                          </div>
                          {selectedMeasurement.is_default ? <span className="rounded-full bg-neutral-950 px-2 py-1 text-xs text-white">default</span> : null}
                        </div>
                        {selectedMeasurementEntries.length ? (
                          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {selectedMeasurementDisplayEntries.slice(0, 6).map(({ key, label, unit, value }) => (
                              <div key={key} className="rounded-md bg-muted px-2 py-1 text-xs">
                                <span className="font-medium">{label}</span>
                                <span className="text-muted-foreground">
                                  : {value}
                                  {unit ? ` ${unit}` : ""}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : null}
                        {selectedMeasurement.notes ? <p className="mt-2 text-xs text-muted-foreground">{selectedMeasurement.notes}</p> : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
                  </div>
                </details>
            </Row>
            );
          })}
        </div>

      <Button type="button" variant="outline" onClick={addRow} className={guided ? "w-full min-h-12 gap-2 border-dashed bg-muted/20 text-muted-foreground" : "gap-2"}>
        <Plus className="h-4 w-4" />
        {guided ? "Add another garment" : "Add item"}
      </Button>
    </div>
  );
}
