"use client";
import { useActionState, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { shopifyDefaultWorkflow, shopifyDraftSetupMissing, shopifyGarmentType, type ShopifyDraftSetup, type ShopifyDraftSetupView, type ShopifyDraftActionState } from "@/integrations/shopify/draft-setup";
import { ShopifyImagePreview } from "@/components/orders/shopify-image-preview";
import type { ShopifyImageReference } from "@/integrations/shopify/image-reference";
import { CreateCustomerDialog } from "@/components/customers/create-customer-dialog";

type Option={id:string;name:string;itemTypeId?:string|null};
type SearchOptions=(input:{orderId:string;kind:"customers"|"itemTypes"|"workflows"|"sizes";search:string;offset:number})=>Promise<{status:"error";message:string}|{status:"success";rows:Option[];hasMore:boolean}>;
const field="min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
// Search is paged and tenant-scoped on the server; no hidden first-100 ceiling.
function Choice({label,kind,orderId,value,onChange,initial,itemTypeId,disabled,searchOptions,resolvedOption}:{label:string;kind:"customers"|"itemTypes"|"workflows"|"sizes";
  orderId:string;value:string|null;onChange:(id:string|null,name?:string)=>void;initial:Option[];itemTypeId?:string|null;disabled:boolean;searchOptions:SearchOptions;resolvedOption?:Option}){
  const id=useId(),[search,setSearch]=useState(""),[options,setOptions]=useState(initial),[offset,setOffset]=useState(0),
    [hasMore,setHasMore]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(""),[searched,setSearched]=useState(false);
  const [known,setKnown]=useState(()=>new Map(initial.map(option=>[option.id,option])));
  const selected=value?(known.get(value)??(resolvedOption?.id===value?resolvedOption:undefined)):undefined;
  const compatible=(x:Option)=>kind==="workflows"?(!x.itemTypeId||x.itemTypeId===itemTypeId):kind==="sizes"?x.itemTypeId===itemTypeId:true;
  const visible=options.filter(compatible);
  if(selected&&!visible.some(x=>x.id===selected.id))visible.unshift(selected);
  async function find(next=0){setLoading(true);setError("");try{
    const result=await searchOptions({orderId,kind,search,offset:next});
    if(result.status==="error"){setError(result.message);return;}
    setKnown(previous=>new Map([...previous,...result.rows.map(option=>[option.id,option] as const)]));
    setOptions(result.rows);setHasMore(result.hasMore);setOffset(next);setSearched(true);
  }catch{setError("Search could not be completed. Retry shortly.");}finally{setLoading(false);}}
  return <div className="space-y-2"><label htmlFor={id} className="text-sm font-medium">{label}</label>
    <select id={id} value={value??""} disabled={disabled||loading} onChange={e=>onChange(e.target.value||null,(known.get(e.target.value)??(resolvedOption?.id===e.target.value?resolvedOption:undefined))?.name)} className={field}>
      <option value="">Not assigned</option>{value&&!selected&&<option value={value}>Saved selection — search to change</option>}
      {visible.map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select>
    <div className="flex gap-2">
      <label className="min-w-0 flex-1"><span className="sr-only">Search {label.toLowerCase()}</span>
        <input className={field} placeholder={`Search ${label.toLowerCase()}`} value={search} maxLength={100} disabled={disabled||loading}
          onChange={e=>setSearch(e.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();void find();}}}/></label>
      <Button type="button" variant="outline" className="min-h-11" aria-label={`Search ${label.toLowerCase()} choices`} disabled={disabled||loading} onClick={()=>find()}>Search</Button>
    </div>
      {error&&<p role="alert" className="mt-2 text-sm">{error}</p>}
      <div className="mt-2 flex flex-wrap gap-2">{offset>0&&<Button type="button" variant="outline" disabled={disabled||loading} onClick={()=>find(offset-50)}>Previous results</Button>}
        {hasMore&&offset<10000&&<Button type="button" variant="outline" disabled={disabled||loading} onClick={()=>find(offset+50)}>More results</Button>}</div>
      {hasMore&&offset>=10000&&<p>Narrow the search to see remaining matches.</p>}
      {(searched||loading)&&<p role="status" className="text-sm text-muted-foreground">{loading?"Searching…":`${visible.length} matching choices shown.`}</p>}
      {(kind==="workflows"||kind==="sizes")&&!itemTypeId&&<p className="text-sm text-muted-foreground">Choose a garment type first.</p>}
    </div>;
}

export function ShopifyDraftSetupForm({view,lines,sourceCustomerName,productionHoldReason,submitAction,searchOptions}:{view:ShopifyDraftSetupView;sourceCustomerName?:string|null;productionHoldReason?:string;lines:Array<{id:string;title:string;variant:string|null;quantity:number;
  image?:ShopifyImageReference|null;sku?:string|null;unitCurrency?:string;unitPrice?:string;currentLineSubtotal?:string;currentQuantity?:number;properties?:Array<{name:string;value:string}>}>;
  submitAction:(state:ShopifyDraftActionState,form:FormData)=>Promise<ShopifyDraftActionState>;searchOptions:SearchOptions}){
  const router=useRouter();
  const deliveryId=useId(),formId=useId();
  const [choices,setChoices]=useState<ShopifyDraftSetup>(()=>({
    customerId:view.choices?.customerId??view.customerId,
    deliveryType:view.choices?.deliveryType??null,
    promisedDeliveryDate:view.choices?.promisedDeliveryDate??null,
    note:view.choices?.note??"",
    lines:lines.map(line=>{
      const savedLine=view.choices?.lines.find(choice=>choice.lineGid===line.id);
      const itemTypeId=savedLine?.itemTypeId??shopifyGarmentType(line.title,view.itemTypes);
      return {
        ...(savedLine??{lineGid:line.id,standardSizeId:null,expectedCompletionDate:null}),
        itemTypeId,
        workflowId:savedLine?.workflowId??shopifyDefaultWorkflow(itemTypeId,view),
      };
    }),
  }));
  const [version,setVersion]=useState(view.version),[setupId,setSetupId]=useState(view.current?view.setupId:null),
    [saved,setSaved]=useState(view.current&&view.setupId?JSON.stringify(view.choices):"");
  const [customerName,setCustomerName]=useState(()=>view.customers.find(customer=>customer.id===choices.customerId)?.name);
  const [resolvedCustomer,setResolvedCustomer]=useState<Option>();
  const normalizeName=(name:string)=>name.trim().replace(/\s+/g," ").toLowerCase();
  const differentName=sourceCustomerName&&customerName&&normalizeName(sourceCustomerName)!==normalizeName(customerName);
  const intents=useRef<Partial<Record<"save"|"start"|"complete",{intent:string;key:string;completionKey?:string}>>>({});
  const serialized=JSON.stringify(choices);
  const dirty=saved!==serialized,missing=shopifyDraftSetupMissing(choices);
  const [lastReviewed, setLastReviewed] = useState(serialized);
  const hasEdits = lastReviewed !== serialized;
  const [state,action,pending]=useActionState(async(previous:ShopifyDraftActionState,form:FormData)=>{
    const operation=form.get("action")==="save"?"save":dirty||!setupId?"start":"complete";
    const saveBody={orderId:view.orderId,sourceRevisionId:view.sourceRevisionId,expectedVersion:version,choices};
    const completeBody={orderId:view.orderId,connectionId:view.connectionId,setupId};
    const body=operation==="complete"?completeBody:saveBody;
    const intent=JSON.stringify(body);
    const prior=intents.current[operation];
    const request=prior?.intent===intent?prior:{intent,key:crypto.randomUUID(),
      completionKey:operation==="start"?crypto.randomUUID():undefined};
    intents.current[operation]=request;
    const payload=new FormData();
    payload.set("action",operation);
    payload.set("command",JSON.stringify({...body,requestKey:request.key,...(operation==="start"?{
      connectionId:view.connectionId,completionRequestKey:request.completionKey,
    }:{})}));
    try {
      const result=await submitAction(previous,payload);
      if(result.setupId&&result.version){
        setVersion(result.version);
        setSetupId(result.setupId);
        setSaved(serialized);
        setLastReviewed(serialized);
        delete intents.current.save;
        if(request.completionKey)intents.current.complete={
          intent:JSON.stringify({...completeBody,setupId:result.setupId}),key:request.completionKey,
        };
      }
      if(result.status==="complete")router.refresh();
      return result;
    } catch {
      return {status:"error" as const,message:"Could not confirm the result. Retry the same action to recover it."};
    }
  },{status:"idle",message:""});
  const disabled = pending || state.status === "complete";
  const [firstIssue] = useState(() => !choices.customerId ? "customer" : choices.lines.find(line => !line.itemTypeId || !line.workflowId)?.lineGid);
  const [choiceNames, setChoiceNames] = useState<Record<string, string>>({});
  const pendingActions = [
    ...(!choices.customerId ? [{ target: formId + "-customer", label: "Choose a customer" }] : []),
    ...choices.lines.flatMap((line, index) =>
      !line.itemTypeId || !line.workflowId
        ? [{ target: formId + "-line-" + index, label: lines[index].title + ": " + (!line.itemTypeId ? "choose garment type" : "choose workflow") }]
        : []),
  ];

  function rememberName(id: string | null, name?: string) {
    if (id && name) setChoiceNames(previous => ({ ...previous, [id]: name }));
  }

  function lineChange(index: number, patch: Partial<ShopifyDraftSetup["lines"][number]>) {
    setChoices(current => ({ ...current, lines: current.lines.map((line, position) => position === index ? { ...line, ...patch } : line) }));
  }

  function revealIssue(target: string) {
    const details = document.getElementById(target);
    if (details instanceof HTMLDetailsElement) {
      details.open = true;
      details.querySelector("summary")?.focus();
      details.scrollIntoView({ block: "nearest" });
    }
  }

  const deliveryName = { store_pickup: "Store pickup", self_delivery: "Self delivery", courier: "Courier" };

  return (
    <form action={action} onReset={event => event.preventDefault()} className="min-w-0 space-y-4" aria-busy={pending}
      data-unsaved-guard="true" data-unsaved-ignore="true" data-preserve-dirty-on-submit="true"
      data-unsaved-dirty={hasEdits && state.status !== "complete" ? "true" : undefined}>
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight">Review order</h2>
        <p role="status" className="font-medium">
          {state.status === "complete"
            ? "Production started"
            : productionHoldReason
              ? "Production needs review"
              : pendingActions.length > 0
                ? pendingActions.length === 1 ? "1 section needs attention" : pendingActions.length + " sections need attention"
                : "Ready to start production"}
        </p>
        {productionHoldReason && <p className="text-sm text-muted-foreground">{productionHoldReason}</p>}
        {!view.current && <p role="status" className="text-sm text-muted-foreground">Shopify changed after the last saved setup. Review the latest items below before saving again.</p>}
        {pendingActions.length > 0 && (
          <ul className="space-y-1">
            {pendingActions.map(item => (
              <li key={item.target}>
                <Button type="button" variant="link" className="h-auto min-h-11 max-w-full justify-start whitespace-normal px-0 text-left" onClick={() => revealIssue(item.target)}>
                  {item.label}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="divide-y border-y">
        <details id={formId + "-customer"} open={firstIssue === "customer"} className="group scroll-mt-24">
          <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <span className="w-24 font-medium">Customer</span>
            <span className="min-w-0 flex-1 break-words">{choices.customerId ? customerName ?? "Linked customer" : "Choose a customer"}</span>
            <span aria-hidden="true" className="ml-auto font-medium underline underline-offset-4 group-open:hidden">Change</span>
            <span aria-hidden="true" className="ml-auto hidden font-medium group-open:inline">Done</span>
          </summary>
          <fieldset disabled={disabled} className="max-w-xl min-w-0 space-y-3 pb-4">
            {sourceCustomerName && <p className="text-sm">Shopify buyer: <span className="font-medium">{sourceCustomerName}</span></p>}
            <Choice searchOptions={searchOptions} label="Customer" kind="customers" orderId={view.orderId} value={choices.customerId}
              onChange={(customerId, name) => { setChoices(current => ({ ...current, customerId })); setCustomerName(name); }}
              initial={view.customers} disabled={disabled} resolvedOption={resolvedCustomer} />
            {!choices.customerId && <p className="text-sm text-muted-foreground">Search for the buyer or add their profile. You can still save this draft.</p>}
            {disabled ? <Button type="button" variant="outline" disabled>Add customer</Button> :
              <CreateCustomerDialog customers={[]} initialName={sourceCustomerName ?? ""} trigger={<Button asChild variant="outline"><span>Add customer</span></Button>}
                onCustomerResolved={customer => { setResolvedCustomer(customer); setCustomerName(customer.name); setChoices(current => ({ ...current, customerId: customer.id })); }} />}
          </fieldset>
        </details>
        {differentName && <p className="py-3 text-sm" role="status">The selected OS PLUS customer has a different name from the Shopify buyer ({sourceCustomerName}). Confirm the match before starting production.</p>}

        <div className="space-y-2 py-4">
          <h3 className="font-medium">Garments</h3>
          {choices.lines.map((line, index) => {
            const source = lines[index];
            const typeName = line.itemTypeId && (choiceNames[line.itemTypeId] ?? view.itemTypes.find(option => option.id === line.itemTypeId)?.name);
            const workflowName = line.workflowId && (choiceNames[line.workflowId] ?? view.workflows.find(option => option.id === line.workflowId)?.name);
            const ready = Boolean(line.itemTypeId && line.workflowId);
            return <div key={line.lineGid} className="border-b last:border-b-0">
              <details id={formId + "-line-" + index} open={firstIssue === line.lineGid} className="group scroll-mt-24">
                <summary className="flex min-h-12 cursor-pointer list-none items-start gap-3 py-3 text-sm [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block font-medium">{line.productionName?.trim() || source.title} × {source.quantity}</span>
                    {line.productionName?.trim() && line.productionName.trim() !== source.title && <span className="block text-muted-foreground">Shopify title: {source.title}</span>}
                    {source.variant && <span className="block text-muted-foreground">{source.variant}</span>}
                    <span className="block text-muted-foreground">{ready ? [typeName, workflowName].filter(Boolean).join(" · ") || "Ready" : !line.itemTypeId ? "Choose garment type" : "Choose workflow"}</span>
                  </span>
                  <span aria-hidden="true" className="shrink-0 font-medium underline underline-offset-4 group-open:hidden">Edit</span>
                  <span aria-hidden="true" className="hidden shrink-0 font-medium group-open:inline">Done</span>
                </summary>
                <fieldset aria-label={source.title + " × " + source.quantity} disabled={disabled} className="grid min-w-0 gap-4 pb-4 sm:grid-cols-2">
                  <div className="flex min-w-0 gap-4 sm:col-span-2">
                    <ShopifyImagePreview image={source.image} title={source.title} />
                    <div className="min-w-0 space-y-1 break-words text-sm">
                      <p className="font-medium">Shopify title: {source.title}</p>
                      {source.sku && <p className="text-muted-foreground">SKU: {source.sku}</p>}
                      {source.unitPrice !== undefined && <p>Unit price · {source.unitCurrency} {source.unitPrice}</p>}
                      {source.currentLineSubtotal !== undefined && <p>Line subtotal · {source.unitCurrency} {source.currentLineSubtotal} <span className="text-muted-foreground">(after discounts, before tax)</span></p>}
                      {source.currentQuantity !== undefined && source.currentQuantity !== source.quantity && <p>Current Shopify quantity · {source.currentQuantity}</p>}
                    </div>
                  </div>
                  <Choice searchOptions={searchOptions} label="Garment type" kind="itemTypes" orderId={view.orderId} value={line.itemTypeId}
                    onChange={(itemTypeId, name) => { rememberName(itemTypeId, name); lineChange(index, { itemTypeId, workflowId: shopifyDefaultWorkflow(itemTypeId, view), standardSizeId: null }); }}
                    initial={view.itemTypes} disabled={disabled} />
                  <Choice searchOptions={searchOptions} label="Workflow" kind="workflows" orderId={view.orderId} value={line.workflowId}
                    onChange={(workflowId, name) => { rememberName(workflowId, name); lineChange(index, { workflowId }); }}
                    initial={view.workflows} itemTypeId={line.itemTypeId} disabled={disabled || !line.itemTypeId} />
                  <label className="space-y-2 text-sm font-medium sm:col-span-2">Production name (optional)
                    <input className={field} maxLength={2000} value={line.productionName ?? ""} placeholder={source.title} onChange={event => lineChange(index, { productionName: event.target.value || null })} />
                  </label>
                  <Choice searchOptions={searchOptions} label="Standard size (optional)" kind="sizes" orderId={view.orderId} value={line.standardSizeId}
                    onChange={standardSizeId => lineChange(index, { standardSizeId })} initial={view.sizes} itemTypeId={line.itemTypeId} disabled={disabled || !line.itemTypeId} />
                  <label className="space-y-2 text-sm font-medium">Expected completion date (optional)
                    <input type="date" className={field} value={line.expectedCompletionDate ?? ""} onChange={event => lineChange(index, { expectedCompletionDate: event.target.value || null })} />
                  </label>
                </fieldset>
              </details>
              {!!source.properties?.length && <dl className="space-y-1 pb-3 text-sm">
                {source.properties.map((property, position) => (
                  <div key={position} className="break-words"><dt className="inline font-medium">{property.name}: </dt><dd className="inline">{property.value}</dd></div>
                ))}
              </dl>}
            </div>;
          })}
        </div>

        <details className="group">
          <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <span className="w-24 font-medium">Delivery</span>
            <span className={choices.deliveryType ? "" : "rounded-md bg-amber-100 px-2 py-1 font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-200"}>{choices.deliveryType ? deliveryName[choices.deliveryType] : "Not assigned"}</span>
            {choices.promisedDeliveryDate && <span className="text-muted-foreground">{choices.promisedDeliveryDate}</span>}
            <span aria-hidden="true" className="ml-auto font-medium underline underline-offset-4 group-open:hidden">Edit</span>
            <span aria-hidden="true" className="ml-auto hidden font-medium group-open:inline">Done</span>
            {!choices.deliveryType && <span className="basis-full text-muted-foreground">Delivery can be assigned after production starts.</span>}
          </summary>
          <fieldset disabled={disabled} className="grid max-w-2xl min-w-0 gap-4 pb-4 sm:grid-cols-2">
            <div className="space-y-2 text-sm font-medium">
              <label htmlFor={deliveryId}>Delivery method</label>
              <select id={deliveryId} className={field + (!choices.deliveryType ? " border-amber-500" : "")}
                value={choices.deliveryType ?? ""} onChange={event => setChoices(current => ({ ...current, deliveryType: event.target.value as ShopifyDraftSetup["deliveryType"] || null }))}>
                <option value="">Not assigned</option>
                {Object.entries(deliveryName).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <label className="space-y-2 text-sm font-medium">Promised delivery date (optional)
              <input className={field} type="date" value={choices.promisedDeliveryDate ?? ""} onChange={event => setChoices(current => ({ ...current, promisedDeliveryDate: event.target.value || null }))} />
            </label>
          </fieldset>
        </details>

        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">{choices.note.trim() ? "Team setup note" : "Add team setup note"}</summary>
          <label className="block space-y-2 pb-4 text-sm font-medium">Team setup note (optional)
            <textarea className={field} maxLength={1000} disabled={disabled} value={choices.note} onChange={event => setChoices(current => ({ ...current, note: event.target.value }))} />
          </label>
        </details>
      </div>

      <div className="sticky bottom-0 z-10 space-y-3 border-t bg-background py-3">
        {state.message && <p role={state.status === "error" ? "alert" : "status"} className="break-words rounded-md border p-3 text-sm">{state.message}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {hasEdits && !disabled && <span className="mr-auto text-sm text-muted-foreground">Unsaved changes</span>}
          <Button type="submit" name="action" value="save" variant="outline" className="min-h-11" disabled={disabled}>Save draft</Button>
          <Button type="submit" name="action" value="complete" className="min-h-11" disabled={disabled || missing.length > 0 || Boolean(productionHoldReason)}>
            {pending ? "Working…" : "Start production"}
          </Button>
        </div>
      </div>
    </form>
  );
}
