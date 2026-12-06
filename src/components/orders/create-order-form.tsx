"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Check, Ellipsis, MessageCircle, Package, ShoppingBag, Store, Truck } from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState, startTransition, type ReactNode } from "react";

import type { CreateOrderFormState } from "@/features/orders/actions";
import { calculateOrderTotals, discountAmount, readDiscount, validDiscount } from "@/features/orders/totals";
import { orderReferenceImages, referenceImagesError } from "@/features/orders/reference-images";
import { ChoiceChips, DiscountFields, OptionalOrderField } from "./order-form-controls";
import { CatalogueThumbnail } from "./garment-catalogue-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useActionFeedback } from "@/components/ui/action-feedback-provider";
import type { GstTreatment } from "@/types/database";

const steps = [
  { name: "Customer", title: "Choose a customer", next: "Continue to items" },
  { name: "Items", title: "Add garments", next: "Continue to delivery" },
  { name: "Delivery", title: "Set delivery", next: "Review order" },
  { name: "Review", title: "Review order", next: "Create order" },
] as const;

const sources = [
  { value: "walk_in", label: "Walk-in", icon: Store },
  { value: "shopify_manual", label: "Shopify manual", icon: ShoppingBag },
  { value: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { value: "other", label: "Other", icon: Ellipsis },
];
const deliveryOptions = [
  { value: "store_pickup", label: "Store pickup", icon: Store },
  { value: "self_delivery", label: "Self delivery", icon: Truck },
  { value: "courier", label: "Courier", icon: Package },
];
const initialState: CreateOrderFormState = { ok: false, message: null, reviewOrders: false };
const money = new Intl.NumberFormat("en-IN", { currency: "INR", style: "currency" });
const date = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function selectedLabel(form: HTMLFormElement, name: string) {
  const select = form.elements.namedItem(name);
  if (select instanceof HTMLSelectElement) return select.value ? select.selectedOptions[0]?.label : undefined;
  const inputs = select instanceof RadioNodeList ? Array.from(select) : [select];
  return inputs.find((entry): entry is HTMLInputElement => entry instanceof HTMLInputElement && entry.checked)?.dataset.choiceLabel;
}

function readSummary(form: HTMLFormElement, data = new FormData(form)) {
  const value = (key: string) => String(data.get(key) ?? "").trim();
  const customer = form.querySelector<HTMLInputElement>("#customerSearch");
  const items = data.getAll("itemRowId").map((entry) => {
    const row = String(entry);
    const quantity = Number(value("itemQuantity_" + row) || 1);
    const unitPrice = Number(value("itemUnitPrice_" + row));
    const discount = readDiscount(data, "itemDiscount", "_" + row);
    const variant = form.elements.namedItem("catalogueVariant_" + row);
    const catalogue = variant instanceof HTMLInputElement && variant.value ? variant.dataset : undefined;
    return {
    name: value("itemName_" + row),
    garmentType: selectedLabel(form, "itemTypeId_" + row),
    workflow: selectedLabel(form, "workflowId_" + row),
    size: value("garmentSize_" + row),
    quantity,
    unitPrice,
    discountAmount: discountAmount(quantity * unitPrice, discount.value, discount.mode),
    catalogue,
    images: orderReferenceImages(data, row).length,
    fit: selectedLabel(form, "fitReference_" + row),
    customization: value("itemDescription_" + row),
    color: value("itemColor_" + row),
    completion: value("expectedCompletionDate_" + row),
    delivery: selectedLabel(form, "deliveryTypeOverride_" + row),
    notes: value("itemNotes_" + row),
    };
  }).filter((item) => item.name || item.garmentType || item.workflow);
  const subtotalAfterItems = items.reduce((total, item) => total + item.quantity * item.unitPrice - item.discountAmount, 0);
  const orderDiscountInput = readDiscount(data, "orderDiscount");
  const orderDiscount = discountAmount(subtotalAfterItems, orderDiscountInput.value, orderDiscountInput.mode);

  const fullPayment = form.querySelector<HTMLInputElement>("#initialPaymentAmount")?.dataset.paymentFull === "true";
  const enteredPayment = Number(value("initialPaymentAmount"));
  const totals = calculateOrderTotals({
    items,
    orderDiscount,
    gstRate: Number(value("orderGstRate")),
    gstTreatment: (value("orderGstTreatment") || "not_applicable") as GstTreatment,
    payment: enteredPayment,
  });
  return {
    items,
    itemDiscount: items.reduce((sum, item) => sum + item.discountAmount, 0),
    orderDiscount,
    itemCount: items.reduce((sum, item) => sum + (Number.isFinite(item.quantity) ? item.quantity : 0), 0),
    payment: fullPayment ? totals.totalAmount : enteredPayment,
    customer: value("customerId") ? customer?.value : undefined,
    reference: value("referenceOrderId"),
    source: value("source") === "other" ? value("sourceOther") || "Other" : selectedLabel(form, "source"),
    orderDate: value("orderDate"),
    delivery: selectedLabel(form, "deliveryType"),
    address: value("deliveryAddress"),
    promisedDate: value("promisedDeliveryDate"),
    notes: value("notes"),
    totals: fullPayment ? { ...totals, amountPaid: totals.totalAmount, balance: 0 } : totals,
  };
}

function revealControl(control: FormControl) {
  let parent = control.parentElement;
  while (parent) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
    if (parent.hasAttribute("data-optional-order-field") && parent.hidden && parent.previousElementSibling instanceof HTMLButtonElement)
      parent.previousElementSibling.click();
    parent = parent.parentElement;
  }
  requestAnimationFrame(() => {
    control.scrollIntoView({ block: "center" });
    control.focus({ preventScroll: true });
  });
}

function ReviewSection({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="grid gap-2 border-b py-4 sm:grid-cols-[7rem_minmax(0,1fr)_auto] sm:items-start">
      <h3 className="font-medium">{title}</h3>
      <div className="min-w-0 space-y-2 break-words text-sm">{children}</div>
      <Button type="button" variant="ghost" size="sm" className="min-h-11 justify-self-start sm:-mt-2" onClick={onEdit} aria-label={"Change " + title.toLowerCase()}>
        Change
      </Button>
    </div>
  );
}

export function CreateOrderForm({
  today,
  customerPicker,
  itemBuilder,
  gstFields,
  paymentModes,
  submitAction,
}: {
  today: string;
  customerPicker: ReactNode;
  itemBuilder: ReactNode;
  gstFields: ReactNode;
  paymentModes: { id: string; name: string }[];
  submitAction: (previous: CreateOrderFormState, data: FormData) => Promise<CreateOrderFormState>;
}) {
  const [state, formAction, pending] = useActionState(async (previous: CreateOrderFormState, data: FormData) => {
    try {
      return await submitAction(previous, data);
    } catch (error) {
      unstable_rethrow(error);
      return { ok: false, message: "The save could not be confirmed. Retry the same order to recover it safely.", reviewOrders: true, retryOrder: true };
    }
  }, initialState);
  const [step, setStep] = useState(0);
  const [furthestStep, setFurthestStep] = useState(0);
  const [returnToReview, setReturnToReview] = useState(false);
  const [recordPayment, setRecordPayment] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState<string | null>(null);
  const [source, setSource] = useState("walk_in");
  const [deliveryType, setDeliveryType] = useState("store_pickup");
  const [summary, setSummary] = useState<ReturnType<typeof readSummary>>();
  const [validationError, setValidationError] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const paymentAmountRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusTarget = useRef<FormControl | null>(null);
  const submitting = useRef(false);
  const submittedOrder = useRef<FormData | null>(null);
  const actionId = useId();
  const paymentPanelId = useId();
  const actionFeedback = useActionFeedback();
  const startAction = actionFeedback?.startAction;
  const finishAction = actionFeedback?.finishAction;

  useEffect(() => {
    if (!pending) submitting.current = false;
    if (!pending || !startAction || !finishAction) return;
    startAction(actionId, "Creating order…");
    return () => finishAction(actionId);
  }, [actionId, pending, startAction, finishAction]);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Disabled fields are omitted from FormData while the order is saving.
        if (!submitting.current && form.dataset.orderLocked !== "true") setSummary(readSummary(form));
      });
    };
    update();
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("click", update);
    window.addEventListener("osplus:customer-selected", update);
    return () => {
      cancelAnimationFrame(frame);
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
      form.removeEventListener("click", update);
      window.removeEventListener("osplus:customer-selected", update);
    };
  }, []);

  useEffect(() => {
    if (focusTarget.current) {
      revealControl(focusTarget.current);
      focusTarget.current = null;
    }
  }, [step]);

  function goTo(target: number, edit = false) {
    setValidationError("");
    setReturnToReview(edit);
    setStep(target);
    setFurthestStep((current) => Math.max(current, target));
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function validate(form: HTMLFormElement, through: number) {
    const data = new FormData(form);
    const control = (name: string) => {
      const field = form.elements.namedItem(name);
      return (field instanceof RadioNodeList ? field[0] : field) as FormControl | null;
    };
    function fail(section: number, field: FormControl | null, message: string) {
      setValidationError(message);
      if (section === step && field) revealControl(field);
      else {
        focusTarget.current = field;
        setStep(section);
      }
      return false;
    }
    if (!data.get("customerId")) {
      return fail(0, form.querySelector("#customerSearch"), "Choose a customer from the search results or add a new one.");
    }
    if (data.get("source") === "other" && !String(data.get("sourceOther") ?? "").trim()) {
      return fail(0, control("sourceOther"), "Enter the order source for Other.");
    }
    for (let section = 0; section <= through; section++) {
      const fields = form.querySelectorAll<FormControl>('[data-order-step="' + section + '"] input, [data-order-step="' + section + '"] select, [data-order-step="' + section + '"] textarea');
      const invalid = Array.from(fields).find((field) => field.willValidate && !field.validity.valid);
      if (invalid) {
        const label = invalid.labels?.[0]?.textContent?.trim();
        return fail(section, invalid, label ? label + ": " + invalid.validationMessage : invalid.validationMessage);
      }
      if (section !== 1) continue;
      const rows = data.getAll("itemRowId").map(String);
      const imagesError = referenceImagesError(rows.flatMap((row) => orderReferenceImages(data, row)));
      if (imagesError) return fail(1, null, imagesError);
      for (const row of rows) {
        const name = control("itemName_" + row);
        const type = control("itemTypeId_" + row);
        const workflow = control("workflowId_" + row);
        const discount = readDiscount(data, "itemDiscount", "_" + row);
        const hasDetails = orderReferenceImages(data, row).length > 0 || ["itemDescription", "itemNotes", "itemColor", "expectedCompletionDate", "deliveryTypeOverride"]
          .some((field) => control(field + "_" + row)?.value.trim())
          || Number(control("itemQuantity_" + row)?.value || 1) !== 1
          || Number(control("itemUnitPrice_" + row)?.value || 0) !== 0
          || discount.value !== 0;
        if (!name?.value.trim() && !data.get("itemTypeId_" + row) && !data.get("workflowId_" + row) && !hasDetails && row !== data.get("itemRowId")) continue;
        if (!name?.value.trim()) return fail(1, name, "Enter a garment name.");
        if (!data.get("itemTypeId_" + row)) return fail(1, type, "Choose a garment type.");
        if (!data.get("workflowId_" + row)) return fail(1, workflow, "Choose a workflow for " + name.value + ".");
        if (!validDiscount(Number(data.get("itemQuantity_" + row) || 1) * Number(data.get("itemUnitPrice_" + row)), discount.value, discount.mode))
          return fail(1, control("itemDiscountValue_" + row), "Item discount cannot exceed the line subtotal.");
      }
    }
    if (through === 3) {
      const current = readSummary(form, data);
      const discount = readDiscount(data, "orderDiscount");
      if (!validDiscount(current.totals.subtotal - current.itemDiscount, discount.value, discount.mode))
        return fail(3, control("orderDiscountValue"), "Order discount cannot exceed the subtotal after item discounts.");
      if (current.payment > current.totals.totalAmount) {
        return fail(3, control("initialPaymentAmount"), "The payment cannot exceed the order total.");
      }
    }
    return true;
  }

  return (
    <form
      ref={formRef}
      noValidate
      className="mx-auto max-w-6xl space-y-6"
      data-unsaved-guard="true"
      data-preserve-dirty-on-submit="true"
      data-order-locked={state.reviewOrders}
      aria-busy={pending}
      onSubmit={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (pending || submitting.current || state.reviewOrders) return;
        const form = event.currentTarget;
        if (!validate(form, step)) return;
        if (step < 3) {
          setSummary(readSummary(form));
          goTo(returnToReview ? 3 : step + 1);
          return;
        }
        const data = new FormData(form);
        const reviewed = readSummary(form, data);
        if (recordPayment && paymentAmount === null) data.set("initialPaymentAmount", reviewed.payment.toFixed(2));
        data.set("requestId", crypto.randomUUID());
        submittedOrder.current = data;
        setValidationError("");
        setSummary(reviewed);
        submitting.current = true;
        startTransition(() => formAction(data));
      }}
    >
      <header>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Link href="/orders" className="underline-offset-4 hover:underline">Orders</Link>
          <span aria-hidden="true">/</span>
          <span>New order</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Create order</h1>
      </header>
      <fieldset disabled={pending || state.reviewOrders} className="min-w-0 space-y-6">
        <nav aria-label="Order creation steps" className="border-b">
          <ol className="flex flex-wrap gap-x-4 gap-y-1 sm:gap-x-8">
            {steps.map((entry, index) => (
              <li key={entry.name}>
                <button
                  type="button"
                  aria-current={step === index ? "step" : undefined}
                  disabled={index > furthestStep}
                  className={"flex min-h-11 items-center gap-1.5 border-b-2 px-1 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring " + (index === step ? "border-foreground font-semibold" : "border-transparent text-muted-foreground enabled:hover:text-foreground")}
                  onClick={() => {
                    const form = formRef.current;
                    if (index <= step || (form && validate(form, index - 1))) goTo(index);
                  }}
                >
                  {index < furthestStep && index !== step ? <Check className="size-4" aria-hidden="true" /> : <span className="sr-only">Step {index + 1} </span>}
                  {entry.name}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0 space-y-5">
            <h2 ref={headingRef} tabIndex={-1} className="scroll-m-20 text-xl font-semibold focus:outline-none">{steps[step].title}</h2>
            {validationError && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{validationError}</p>}
            <section hidden={step !== 0} data-order-step="0" className="space-y-5">
              {customerPicker}
              <ChoiceChips name="source" label="Order source" options={sources} value={source} onChange={(value) => {
                setSource(value);
                if (value === "other") requestAnimationFrame(() => document.getElementById("sourceOther")?.focus());
              }} />
              <div hidden={source !== "other"} className="space-y-2">
                <Label htmlFor="sourceOther">Other order source</Label>
                <Input id="sourceOther" name="sourceOther" placeholder="For example, referral or pop-up" maxLength={120}
                  disabled={source !== "other"} required={source === "other"} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="referenceOrderId">Reference ID <span className="text-muted-foreground">(optional)</span></Label>
                  <Input id="referenceOrderId" name="referenceOrderId" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="orderDate">Order date</Label>
                  <Input id="orderDate" name="orderDate" type="date" defaultValue={today} required
                    onClick={(event) => { event.currentTarget.showPicker?.(); }} />
                </div>
              </div>
              <OptionalOrderField label={summary?.notes ? "Edit note" : "Add note"} activeLabel="Hide note">
                <Label htmlFor="notes">Internal order notes</Label>
                <textarea id="notes" name="notes" rows={3} className="mt-2 block min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm" />
              </OptionalOrderField>
            </section>

            <section hidden={step !== 1} data-order-step="1">{itemBuilder}</section>

            <section hidden={step !== 2} data-order-step="2" className="space-y-4">
              <ChoiceChips name="deliveryType" label="Delivery method" options={deliveryOptions} value={deliveryType} onChange={setDeliveryType} />
              <p className="text-xs text-muted-foreground">Applies to every garment with no delivery override.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="promisedDeliveryDate">Promised date <span className="text-muted-foreground">(optional)</span></Label>
                  <Input id="promisedDeliveryDate" name="promisedDeliveryDate" type="date" />
                </div>
              </div>
              <div hidden={deliveryType === "store_pickup" && !summary?.items.some((item) => item.delivery && item.delivery !== "Store pickup")} className="space-y-2">
                <Label htmlFor="deliveryAddress">Delivery address <span className="text-muted-foreground">(optional)</span></Label>
                <Input id="deliveryAddress" name="deliveryAddress" disabled={deliveryType === "store_pickup" && !summary?.items.some((item) => item.delivery && item.delivery !== "Store pickup")} />
              </div>
            </section>

            <section hidden={step !== 3} data-order-step="3" className="space-y-5">
              <div className="border-t">
                <ReviewSection title="Customer" onEdit={() => goTo(0, true)}>
                  <p className="font-medium">{summary?.customer}</p>
                  <p className="text-muted-foreground">{summary?.source}{summary?.reference && " · Ref " + summary.reference}{summary?.orderDate && " · " + date.format(new Date(summary.orderDate))}</p>
                  {summary?.notes && <p>{summary.notes}</p>}
                </ReviewSection>
                <ReviewSection title="Garments" onEdit={() => goTo(1, true)}>
                  {summary?.items.map((item, index) => (
                    <div key={index} className="flex gap-3">
                      {item.catalogue?.image && <CatalogueThumbnail image={item.catalogue.image} name="" />}
                      <div className="min-w-0">
                      <p className="font-medium">{item.name} × {item.quantity} <span className="text-muted-foreground">· {money.format(item.unitPrice)} each</span></p>
                      <p className="text-muted-foreground">{[item.garmentType, item.size && `Size ${item.size}`, item.workflow, item.fit, item.color].filter(Boolean).join(" · ")}</p>
                      {item.catalogue && <p className="text-xs text-muted-foreground">{[item.catalogue.variant, item.catalogue.sku && "SKU " + item.catalogue.sku].filter(Boolean).join(" · ")}</p>}
                      {item.customization && <p>{item.customization}</p>}
                      {item.images > 0 && <p className="text-xs text-muted-foreground">{item.images} reference {item.images === 1 ? "image" : "images"}</p>}
                      {item.notes && <p className="text-muted-foreground">{item.notes}</p>}
                      {(item.completion || item.delivery || item.discountAmount > 0) && <p className="text-muted-foreground">{[
                        item.completion && "Expected " + date.format(new Date(item.completion)),
                        item.delivery && "Delivery override: " + item.delivery,
                        item.discountAmount > 0 && money.format(item.discountAmount) + " discount",
                      ].filter(Boolean).join(" · ")}</p>}
                      </div>
                    </div>
                  ))}
                </ReviewSection>
                <ReviewSection title="Delivery" onEdit={() => goTo(2, true)}>
                  <p>{summary?.delivery}{summary?.promisedDate && " · " + date.format(new Date(summary.promisedDate))}</p>
                  {summary?.address && <p>{summary.address}</p>}
                </ReviewSection>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-medium">Payment</h3>
                  <Button
                    type="button"
                    variant={recordPayment ? "ghost" : "outline"}
                    className="min-h-11"
                    aria-expanded={recordPayment}
                    aria-controls={paymentPanelId}
                    onClick={() => {
                      setRecordPayment(!recordPayment);
                      if (recordPayment) {
                        setPaymentAmount(null);
                        setValidationError("");
                      } else {
                        if (formRef.current) setSummary(readSummary(formRef.current));
                        requestAnimationFrame(() => paymentAmountRef.current?.focus());
                      }
                    }}
                  >
                    {recordPayment ? "Remove payment" : "Record payment"}
                  </Button>
                </div>
                <fieldset id={paymentPanelId} hidden={!recordPayment} className="space-y-3">
                  {recordPayment && <>
                    <p className="text-sm text-muted-foreground">The payment will be recorded when you create the order.</p>
                    <div className="grid items-start gap-4 sm:grid-cols-[1fr_1fr]">
                      <div className="grid min-w-0 gap-2">
                        <Label htmlFor="initialPaymentAmount">Amount received</Label>
                        <div className="flex flex-wrap items-center gap-2">
                          <Input ref={paymentAmountRef} id="initialPaymentAmount" name="initialPaymentAmount" className="min-h-11 w-28" type="number" min="0.01" step="0.01"
                            data-payment-full={paymentAmount === null}
                            value={paymentAmount ?? (summary?.totals.totalAmount ? summary.totals.totalAmount.toFixed(2) : "")}
                            onChange={(event) => setPaymentAmount(event.target.value)} required />
                          {Boolean(summary?.totals.totalAmount) && <Button type="button" variant="link" className="min-h-11 px-0" onClick={() => {
                            setPaymentAmount(null);
                          }}>Use full amount</Button>}
                        </div>
                      </div>
                      <div className="grid min-w-0 gap-2">
                        <Label htmlFor="initialPaymentDate">Payment date</Label>
                        <Input id="initialPaymentDate" name="initialPaymentDate" type="date" defaultValue={today} required />
                      </div>
                      <div className="sm:col-span-2"><ChoiceChips name="initialPaymentModeId" label="Payment method (optional)"
                        options={[...paymentModes.map((mode) => ({ value: mode.id, label: mode.name })), { value: "", label: "Unspecified" }]}
                        defaultValue="" /></div>
                    </div>
                    <details className="border-t">
                      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">Payment reference and notes</summary>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="grid gap-2">
                          <Label htmlFor="initialPaymentReference">Payment reference</Label>
                          <Input id="initialPaymentReference" name="initialPaymentReference" />
                        </div>
                        <div className="grid gap-2 sm:col-span-2">
                          <Label htmlFor="initialPaymentNotes">Payment notes</Label>
                          <Input id="initialPaymentNotes" name="initialPaymentNotes" />
                        </div>
                      </div>
                    </details>
                  </>}
                </fieldset>
              </div>
            </section>

            {state.message && (
              <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                <p>{state.message}</p>
                <p className="mt-1">Your entered details are still here.</p>
                {state.reviewOrders && !state.retryOrder && <Link className="mt-2 inline-block underline" href="/orders" target="_blank" rel="noopener noreferrer">Open the order list before trying again</Link>}
              </div>
            )}
          </div>

          <aside aria-label="Order summary" className="min-w-0 space-y-3 rounded-md bg-muted/50 p-4 lg:sticky lg:top-24">
            <h2 className="font-semibold">Order summary</h2>
            <div className="space-y-1">
              <p className="break-words text-sm">{summary?.customer ?? "Customer not selected"}</p>
              {!!summary?.items.length && <p className="text-sm text-muted-foreground">
                {summary.itemCount} {summary.itemCount === 1 ? "item" : "items"}
              </p>}
            </div>
            {summary?.reference && <p className="break-words text-sm text-muted-foreground">Ref {summary.reference}</p>}
            {summary && (step === 3 || summary.items.length > 0) && (
              <dl className="space-y-2 text-sm tabular-nums">
                <div className="flex justify-between gap-2"><dt>Subtotal</dt><dd>{money.format(summary.totals.subtotal)}</dd></div>
                {summary.itemDiscount > 0 && <div className="flex justify-between gap-2"><dt>Item discounts</dt><dd>−{money.format(summary.itemDiscount)}</dd></div>}
                {step === 3 && <>
                  {summary.orderDiscount > 0 && <div className="flex justify-between gap-2"><dt>Order discount</dt><dd>−{money.format(summary.orderDiscount)}</dd></div>}
                  <div className="flex justify-between gap-2"><dt>GST</dt><dd>{money.format(summary.totals.gstAmount)}</dd></div>
                  <div className="flex justify-between gap-2 border-t pt-2 font-semibold"><dt>Total</dt><dd>{money.format(summary.totals.totalAmount)}</dd></div>
                  <div className="flex justify-between gap-2"><dt>{summary.payment > 0 ? "Payment to record" : "Paid"}</dt><dd className="shrink-0">{money.format(summary.totals.amountPaid)}</dd></div>
                  <div className="flex justify-between gap-2 font-medium"><dt>Balance</dt><dd>{money.format(summary.totals.balance)}</dd></div>
                </>}
              </dl>
            )}
            <div hidden={step !== 3} data-order-step="3" className="space-y-3">
              <OptionalOrderField label="Add order discount" activeLabel="Hide order discount">
                <DiscountFields name="orderDiscount" label="Order discount" />
              </OptionalOrderField>
              {gstFields}
            </div>
          </aside>
        </div>

        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t bg-background py-3">
          {step > 0 && <Button type="button" variant="outline" className="min-h-11" onClick={() => goTo(returnToReview ? 3 : step - 1)}>Back</Button>}
          {step === 3 && <p className="order-first basis-full text-sm text-muted-foreground sm:order-none sm:basis-auto">Creating this order adds its garments to production.</p>}
          <Button type="submit" className="ml-auto min-h-11" disabled={pending || state.reviewOrders}>
            {pending ? "Creating order…" : returnToReview ? "Return to review" : steps[step].next}
          </Button>
        </div>
      </fieldset>
      {state.retryOrder && <div className="flex flex-wrap items-center justify-end gap-3">
        <Link className="text-sm underline underline-offset-4" href="/orders" target="_blank" rel="noopener noreferrer">Open orders</Link>
        <Button type="button" disabled={pending} onClick={() => {
          if (!submittedOrder.current || submitting.current) return;
          const previous = submittedOrder.current;
          submitting.current = true;
          startTransition(() => formAction(previous));
        }}>{pending ? "Checking order…" : "Retry save"}</Button>
      </div>}
    </form>
  );
}
