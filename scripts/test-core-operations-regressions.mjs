import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import ts from 'typescript';
import {z} from 'zod';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
const root=process.cwd();
function load(path,imports){
 const code=ts.transpileModule(readFileSync(root+'/'+path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const m={exports:{}};vm.runInNewContext(code,{module:m,exports:m.exports,URLSearchParams,Date,Map,Set,Error,FormData,Buffer,console,require(name){
  if(name==='react')return React;if(name==='react/jsx-runtime')return jsx;if(Object.hasOwn(imports,name))return imports[name];throw Error('Unexpected import '+name);
 }});return m.exports;
}
const children=({children})=>children;
const ui={
 'next/link':{__esModule:true,default:({children,scroll,...props})=>React.createElement('a',props,children)},
 'lucide-react':new Proxy({},{get:()=>()=>null}),
 '@/components/ui/card':Object.fromEntries(['Card','CardHeader','CardContent','CardTitle','CardDescription'].map(n=>[n,children])),
 '@/components/ui/button':{Button:children},
 '@/components/ui/badge':{Badge:children},
 '@/components/layout/page-header':{PageHeader:({title})=>React.createElement('h1',null,title)},
 '@/components/design-system/status-badge':{StatusBadge:({value})=>React.createElement('span',{'data-status':value},value)},
 '@/components/item-types/item-type-icon':{ItemTypeIcon:()=>null},
 '@/components/production/production-filter-bar':{ProductionFilterBar:()=>null},
 '@/components/production/item-workflow-panel':{ItemWorkflowPanel:()=>null},
 '@/lib/permissions/roles':load('src/lib/permissions/roles.ts',{}),
 '@/features/orders/delivery-date':load('src/features/orders/delivery-date.ts',{}),
};
function productionData({status='completed',lastName='Dispatch',workflowStatus='completed',stageStatus='completed'}={}){
 return {context:{membership:{role:'owner_admin'}},shopifySummaries:[],orders:[{id:'order',order_number:'FIXTURE-ONLY',customer_id:'customer',source:'walk_in'}],
 customers:[{id:'customer',name:'Fixture customer'}],items:[{id:'item',order_id:'order',name:'Finished fixture shirt',color:'White',item_type_id:'type',workflow_id:'workflow',item_status:status,expected_completion_date:'2020-01-01'}],
 itemTypes:[{id:'type',name:'Shirt'}],workflows:[{id:'workflow',name:'Fixture workflow'}],workflowStages:[],
 workflowInstances:[{id:'instance',order_item_id:'item',status:workflowStatus,current_stage_instance_id:workflowStatus==='completed'?null:'last'}],
 stageInstances:[{id:'last',workflow_instance_id:'instance',order_item_id:'item',stage_master_id:'dispatch',sequence_number:1,status:stageStatus}],stages:[{id:'dispatch',name:lastName}],workLogs:[],workers:[]};
}
async function production(params={},fixture={}){
 const {default:Page}=load('src/app/(tenant)/production/page.tsx',{...ui,'@/features/production/queries':{getProductionPageData:async()=>productionData(fixture),getProductionItemPageData:async()=>null}});
 return renderToStaticMarkup(await Page({searchParams:Promise.resolve(params)}));
}
test('finished production is excluded from the active workshop and has a separate completed queue',async()=>{
 assert.ok(!(await production()).includes('Finished fixture shirt'),'Completed workflow is still shown as active work');
 assert.ok((await production({queue:'completed'})).includes('Finished fixture shirt'),'Completed work must remain discoverable');
});
test('stage names cannot manufacture customer delivery; delivered items remain discoverable',async()=>{
 assert.ok(!(await production({queue:'delivered'},{lastName:'Delivery preparation'})).includes('Finished fixture shirt'),'A stage name must not be treated as proof of delivery');
 assert.ok((await production({queue:'delivered'},{status:'delivered',lastName:'Handover check'})).includes('Finished fixture shirt'));
});
test('dashboard and production use the same India business day across UTC midnight',()=>{
 const { indiaBusinessDate, deliveryDayOffset } = ui['@/features/orders/delivery-date'];
 const evening = new Date('2026-12-01T18:31:00Z');
 assert.equal(indiaBusinessDate(evening), '2026-12-02');
 assert.equal(deliveryDayOffset('2026-12-02', evening), 0);
 assert.equal(deliveryDayOffset('2026-12-01', evening), -1);
});
test('main dashboard exposes delivered products and finished production awaiting handoff',async()=>{
 const item=productionData().items[0];
 const data={context:{tenant:{store_name:'Fixture shop'},membership:{role:'owner_admin'}},orders:[],orderPayments:[],items:[item,{...item,id:'delivered',item_status:'delivered'}],workflowInstances:[],stageInstances:[],workflows:[],stages:[],workLogs:[],workers:[],expenses:[],dues:[],attendance:[]};
 const {default:Page}=load('src/app/(tenant)/dashboard/page.tsx',{...ui,
  '@/features/dashboard/queries':{getDashboardPageData:async()=>data,getDashboardAttentionOrderReferences:async()=>[]},
  '@/components/leads/waiting-widget':{ChatWaitingWidget:()=>null},
  '@/components/dashboard/weekly-worker-leaderboard':{WeeklyWorkerLeaderboard:()=>React.createElement('p',null,'Fixture leaderboard')},
  '@/components/layout/command-bar':{CommandBar:children},
  '@/components/ui/dialog':{Dialog:children},
  '@/components/dashboard/analytics-charts':{SalesBarChart:()=>null,AttendanceStackedBarChart:()=>null,WorkerLineChart:()=>null},
  '@/components/dashboard/metric-card':{MetricCard:({label,value})=>React.createElement('div',{'data-metric':label},String(value))},
 });
 const html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({})}));
 assert.match(html,/data-metric="Delivered items">1</,'Delivered products need an explicit dashboard count');
 assert.match(html,/data-metric="Ready handoff">1</,'Finished production must remain visible for handoff');
 assert.match(html,/Fixture leaderboard/);
 const alerts = renderToStaticMarkup(await Page({searchParams:Promise.resolve({tab:'alerts'})}));
 assert.match(alerts,/Attention Queue/);
 assert.doesNotMatch(alerts,/Fixture leaderboard/);
 data.context.membership.role = 'manager';
 assert.doesNotMatch(renderToStaticMarkup(await Page({searchParams:Promise.resolve({})})),/Fixture leaderboard/);
});
const ids={tenant:'10000000-0000-4000-8000-000000000001',customer:'10000000-0000-4000-8000-000000000002',type:'10000000-0000-4000-8000-000000000003',workflow:'10000000-0000-4000-8000-000000000004',order:'10000000-0000-4000-8000-000000000005',upi:'10000000-0000-4000-8000-000000000006',foreignMode:'10000000-0000-4000-8000-000000000007'};
function orderHarness(role='manager',failTable=null,{catalogue, missingColumn=false, failUpload=false, workflowItemType=ids.type, disabledConfig=null}={}){
 const writes=[],reads=[],workflowItems=[],cachePaths=[],uploads=[];
 const totals=load('src/features/orders/totals.ts',{});
 let stored=null;
 class Query{
  constructor(table){this.table=table;}
  select(columns){this.columns=columns;return this;}eq(field,value){if(field==='id')this.id=value;return this;}in(){return this;}is(){return this;}limit(){return this;}
  result(single=false){
   reads.push(this.table);
   if(this.table==='command_idempotency')return {data:stored,error:null};
   if(this.columns==='catalogue_snapshot'&&missingColumn)return {data:null,error:{message:'column unavailable'}};
   if(this.table==='payment_modes')return {data:this.id===ids.upi?{id:ids.upi}:null,error:null};
   if(this.table===disabledConfig)return {data:[],error:null};
   if(this.table==='workflow_stages')return {data:[{workflow_id:ids.workflow}],error:null};
   if(this.table==='workflows')return {data:[{id:ids.workflow,item_type_id:workflowItemType}],error:null};
   const id={customers:ids.customer,item_types:ids.type,workflows:ids.workflow}[this.table];
   return {data:single?{id}:[{id}],error:null};
  }
  maybeSingle(){return Promise.resolve(this.result(true));}single(){return Promise.resolve(this.result(true));}
  then(ok,bad){return Promise.resolve(this.result()).then(ok,bad);}
 }
 const permissions=load('src/lib/permissions/roles.ts',{});
 const actions=load('src/features/orders/actions.ts',{
  crypto:{createHash,randomBytes,randomUUID},'next/cache':{revalidatePath:path=>cachePaths.push(path)},
  'next/navigation':{redirect(path){const e=Error('redirect');e.digest='NEXT_REDIRECT';e.path=path;throw e;},unstable_rethrow(e){if(e?.digest==='NEXT_REDIRECT')throw e;}},
  zod:{z},'@/lib/permissions/roles':permissions,
  '@/lib/supabase/server':{createSupabaseServiceRoleClient:()=>({from:table=>new Query(table),async rpc(name,args){
   assert.equal(name,'create_boutique_order');
   assert.equal(args.p_tenant_id,ids.tenant);
   assert.match(args.p_request_hash,/^[0-9a-f]{64}$/);
   if(failTable==='orders'||failTable==='order_items')return {error:{message:'PRIVATE_DATABASE_DETAIL_FIXTURE'}};
   if(failTable==='order_payments')return {error:{message:'PRIVATE_DATABASE_DETAIL_FIXTURE'}};
   const items=JSON.parse(JSON.stringify(args.p_items)).map((item,index)=>({...item,
    id:`20000000-0000-4000-8000-${String(index+1).padStart(12,'0')}`,
    final_price:Math.round((item.unit_price*item.quantity-item.discount_amount)*100)/100,
   }));
   const sums=totals.calculateOrderTotals({items:items.map(item=>({unitPrice:item.unit_price,quantity:item.quantity,discountAmount:item.discount_amount})),
    gstRate:args.p_order.gst_rate,gstTreatment:args.p_order.gst_treatment,payment:args.p_payment?.amount??0});
   const order={...args.p_order,subtotal:sums.subtotal,discount_amount:sums.discountAmount,gst_amount:sums.gstAmount,total_amount:sums.totalAmount,
    amount_paid:sums.amountPaid,payment_status:!sums.amountPaid?'unpaid':sums.amountPaid===sums.totalAmount?'paid':'partially_paid'};
   writes.push({table:'orders',value:order},{table:'order_items',value:items});
   const itemIds=items.map(item=>item.id);
   workflowItems.push(...itemIds);
   if(args.p_payment)writes.push({table:'order_payments',value:{amount:args.p_payment.amount,order_id:ids.order,tenant_id:ids.tenant,
    payment_mode_id:args.p_payment.mode_id,payment_date:args.p_payment.date,reference_number:args.p_payment.reference,notes:args.p_payment.notes}});
   stored={request_hash:args.p_request_hash,status:'completed',result_json:{order_id:ids.order,item_ids:itemIds}};
   if(failTable==='lost-response')return {error:{message:'PRIVATE_DATABASE_DETAIL_FIXTURE'}};
   return {data:{...stored.result_json,replayed:false},error:null};
  }})},
  '@/lib/tenant/context':{requireTenantContext:async()=>({tenant:{id:ids.tenant},membership:{role,clerk_user_id:'fixture-operator'}})},
  '@/features/production/instances':{createWorkflowInstanceForOrderItem:async(item)=>{workflowItems.push(item.id);return 'fixture-instance';}},
  '@/features/orders/totals':totals,
  '@/features/orders/reference-images':load('src/features/orders/reference-images.ts',{}),
  './garment-sizes':load('src/features/orders/garment-sizes.ts',{}),
  './shopify-catalogue':{verifyOrderCatalogueSelection:async(_context,variantIds)=>new Map(variantIds.filter(id=>id===catalogue?.id).map(id=>[id,catalogue]))},
  '@/features/attachments/actions':{createAttachmentAction:async(data)=>{
   uploads.push([data.get('entityType'),data.get('entityId'),data.get('file').name]);
   if(failUpload)throw Error('Fictional storage failure');
  }},
 });
 return {actions,writes,reads,workflowItems,cachePaths,uploads};
}
function orderForm(){
 const f=new FormData();
 f.set('requestId',randomUUID());
 for(const [key,value] of Object.entries({referenceOrderId:'',source:'walk_in',customerId:ids.customer,orderDate:'2026-11-06',promisedDeliveryDate:'',deliveryType:'store_pickup',deliveryAddress:'',orderGstTreatment:'not_applicable',orderGstRate:'0',notes:'',initialPaymentAmount:'0',initialPaymentModeId:'',initialPaymentDate:'2026-11-06',initialPaymentReference:'',initialPaymentNotes:''}))f.set(key,value);
 for(const [row,name,color] of [['row_1','White shirt','White'],['row_2','Black shirt','Black']]){
  f.append('itemRowId',row);for(const [field,value] of Object.entries({itemName:name,itemTypeId:ids.type,workflowId:ids.workflow,itemColor:color,itemQuantity:'1',itemUnitPrice:'100',itemDiscountAmount:'0'}))f.set(`${field}_${row}`,value);
 }return f;
}
test('owner and manager order submission preserve distinct product names and initialize each item',async()=>{
 for(const role of ['owner_admin','manager']){
  const h=orderHarness(role);
  await assert.rejects(()=>h.actions.createOrderAction(orderForm()),e=>e.digest==='NEXT_REDIRECT'&&e.path===`/orders/${ids.order}`);
  const items=h.writes.find(w=>w.table==='order_items').value;
  assert.deepEqual(items.map(i=>[i.name,i.color]),[['White shirt','White'],['Black shirt','Black']]);
  assert.equal(h.workflowItems.length,2);assert.equal(new Set(h.workflowItems).size,2);
 }
});
test('new-order validation returns actionable inline feedback without database writes',async()=>{
 const h=orderHarness();const form=orderForm();form.set('customerId','');
 assert.equal(typeof h.actions.createOrderFormAction,'function','The new-order form needs a recoverable action result');
 const state=await h.actions.createOrderFormAction({ok:false,message:null},form);
 assert.equal(state.ok,false);assert.match(state.message,/select a customer/i);assert.equal(h.writes.length,0);
});
test('new-order form preserves successful redirects and denies Finance without writes',async()=>{
 const success=orderHarness();await assert.rejects(()=>success.actions.createOrderFormAction({ok:false,message:null,reviewOrders:false},orderForm()),e=>e.digest==='NEXT_REDIRECT');
 const denied=orderHarness('finance');const result=await denied.actions.createOrderFormAction({ok:false,message:null,reviewOrders:false},orderForm());
 assert.equal(result.ok,false);assert.match(result.message,/role cannot create orders/i);assert.equal(denied.writes.length,0);
});
const emptyOrderState = { ok: false, message: null, reviewOrders: false };
const paymentFields = ['initialPaymentAmount', 'initialPaymentModeId', 'initialPaymentDate', 'initialPaymentReference', 'initialPaymentNotes'];

test('manual creation saves a verified variant, keeps price editable, allocates discounts and attaches only to the intended item',async()=>{
 const variant={id:'gid://shopify/ProductVariant/123',shop:'fixture.myshopify.com',sku:'FIXTURE-XL',name:'Fixture shirt',variant:'XL',image:null,price:500,currency:'INR'};
 const h=orderHarness('manager',null,{catalogue:variant});
 const form=formWithoutPayment();
 form.set('source','other');
 form.set('sourceOther','  Weekend pop-up  ');
 form.set('garmentSize_row_1','2XL');
 form.set('catalogueVariant_row_1',variant.id);
 form.set('itemDiscountMode_row_1','percent');
 form.set('itemDiscountValue_row_1','10');
 form.set('orderDiscountValue','50.01');
 form.set('itemImages_row_1',new Blob(['image bytes'],{type:'image/png'}),'fixture.png');
 const parent=await createFromForm(h,form);
 const [linked,custom]=h.writes.find(w=>w.table==='order_items').value;
 assert.deepEqual(linked.catalogue_snapshot,variant);
 assert.equal(linked.garment_size,'2XL');
 assert.equal(parent.source_other,'Weekend pop-up');
 assert.equal(linked.unit_price,100);
 assert.ok(!custom.catalogue_snapshot);
 assert.equal(parent.discount_amount,60.01);
 assert.equal(parent.total_amount,139.99);
 assert.equal(Math.round((linked.final_price+custom.final_price)*100),13999);
 assert.deepEqual(h.uploads,[['order_item',linked.id,'fixture.png']]);
 assert.ok(h.workflowItems.includes(linked.id));
});

test('Other requires a descriptive source, garment sizes are checked, and a stale source label is discarded',async()=>{
 for(const scenario of ['empty-source','invalid-size']) {
  const h=orderHarness(); const form=formWithoutPayment();
  if(scenario==='empty-source'){form.set('source','other');form.set('sourceOther','  ');}
  else form.set('garmentSize_row_1','4XL');
  const state=await h.actions.createOrderFormAction(emptyOrderState,form);
  assert.equal(state.ok,false); assert.equal(h.writes.length,0);
 }
 const form=formWithoutPayment(); form.set('sourceOther','stale detail');
 assert.equal((await createFromForm(orderHarness(),form)).source_other,null);
});

test('missing catalogue migration, unavailable variants and invalid uploads fail before writes',async()=>{
 for(const scenario of ['missing-column','stale-variant','invalid-file']){
  const h=orderHarness('manager',null,{missingColumn:scenario==='missing-column'});
  const form=formWithoutPayment();
  if(scenario==='invalid-file')form.set('itemImages_row_1',new Blob(['text'],{type:'text/plain'}),'fixture.txt');
  else form.set('catalogueVariant_row_1','gid://shopify/ProductVariant/123');
  const result=await h.actions.createOrderFormAction(emptyOrderState,form);
  assert.equal(result.ok,false);
  assert.equal(result.reviewOrders,false);
  assert.match(result.message,scenario==='invalid-file'?/reference image/:/Shopify/);
  assert.equal(h.writes.length,0);
 }
});

test('an attachment storage failure preserves the created order and returns its recovery notice',async()=>{
 const h=orderHarness('manager',null,{failUpload:true});
 const form=formWithoutPayment();
 form.set('itemImages_row_2',new Blob(['image bytes'],{type:'image/png'}),'fixture.png');
 await assert.rejects(()=>h.actions.createOrderFormAction(emptyOrderState,form),error=>
  error.digest==='NEXT_REDIRECT'&&error.path===`/orders/${ids.order}?referenceUpload=partial`);
 assert.equal(h.writes.filter(write=>write.table==='orders').length,1);
 assert.equal(h.workflowItems.length,2);
});
function formWithoutPayment() {
 const form = orderForm();
 for (const key of paymentFields) form.delete(key);
 form.delete('deliveryAddress'); // The pickup form disables this control.
 for (const key of ['referenceOrderId', 'promisedDeliveryDate', 'notes']) form.delete(key);
 return form;
}
async function createFromForm(harness, form) {
 await assert.rejects(
  async () => {
   const result = await harness.actions.createOrderFormAction(emptyOrderState, form);
   assert.fail(result?.message ?? 'Order submission did not navigate to the created order');
  },
  error => error.digest === 'NEXT_REDIRECT' && error.path === `/orders/${ids.order}`,
 );
 return harness.writes.find(write => write.table === 'orders').value;
}
test('orders without an upfront payment save the balance and start their garment workflows', async () => {
 for (const staleFields of [false, true]) {
  const harness = orderHarness();
  const form = formWithoutPayment();
  if (staleFields) {
   form.set('initialPaymentAmount', '0');
   form.set('initialPaymentModeId', ids.foreignMode);
   form.set('initialPaymentDate', 'invalid stale date');
   form.set('initialPaymentReference', 'Removed receipt');
  }
  const order = await createFromForm(harness, form);
  assert.equal(order.total_amount, 200);
  assert.equal(order.amount_paid, 0);
  assert.equal(order.payment_status, 'unpaid');
  assert.equal(order.delivery_type, 'store_pickup');
  assert.equal(order.delivery_address, null);
  assert.equal(order.reference_order_id, null);
  assert.deepEqual(harness.writes.map(write => write.table), ['orders', 'order_items']);
  assert.equal(harness.reads.includes('payment_modes'), false);
  assert.equal(harness.workflowItems.length, 2);
 }
});
test('deposit and exact full payment write one receipt using the selected details or safe defaults', async () => {
 for (const amount of [40.25, 200]) {
  const harness = orderHarness();
  const form = formWithoutPayment();
  form.set('initialPaymentAmount', String(amount));
  if (amount === 40.25) {
   form.set('deliveryType', 'courier');
   form.set('deliveryAddress', 'Fictional studio address');
   form.set('initialPaymentModeId', ids.upi);
   form.set('initialPaymentDate', '2026-11-08');
   form.set('initialPaymentReference', '  Fictional receipt  ');
   form.set('initialPaymentNotes', 'Deposit');
  }
  const order = await createFromForm(harness, form);
  assert.equal(order.amount_paid, amount);
  assert.equal(order.payment_status, amount === 200 ? 'paid' : 'partially_paid');
  assert.equal(order.delivery_address, amount === 200 ? null : 'Fictional studio address');
  const [receipt] = harness.writes.filter(write => write.table === 'order_payments').map(write => write.value);
  assert.equal(harness.writes.filter(write => write.table === 'order_payments').length, 1);
  assert.equal(receipt.amount, amount);
  assert.equal(receipt.order_id, ids.order);
  assert.equal(receipt.tenant_id, ids.tenant);
  assert.equal(receipt.payment_mode_id, amount === 200 ? null : ids.upi);
  assert.equal(receipt.payment_date, amount === 200 ? order.order_date : '2026-11-08');
  assert.equal(receipt.reference_number, amount === 200 ? null : 'Fictional receipt');
  assert.equal(receipt.notes, amount === 200 ? null : 'Deposit');
 }
});
test('invalid initial amounts, payment dates and payment methods return editable errors without writes', async () => {
 const cases = [
  [{ initialPaymentAmount: '-1' }, /initial payment/i],
  [{ initialPaymentAmount: '0.001' }, /initial payment/i],
  [{ initialPaymentAmount: 'Infinity' }, /initial payment/i],
  [{ initialPaymentAmount: 'not a number' }, /initial payment/i],
  [{ initialPaymentAmount: '200.01' }, /cannot exceed/i],
  [{ initialPaymentDate: '2026-02-30' }, /payment date/i],
  [{ initialPaymentModeId: 'broken' }, /payment method/i],
  [{ initialPaymentModeId: ids.foreignMode }, /payment method/i],
 ];
 for (const [inputs, message] of cases) {
  const harness = orderHarness();
  const form = formWithoutPayment();
  form.set('initialPaymentAmount', '20');
  for (const [key, value] of Object.entries(inputs)) form.set(key, value);
  const result = await harness.actions.createOrderFormAction(emptyOrderState, form);
  assert.equal(result.ok, false);
  assert.equal(result.reviewOrders, false);
  assert.match(result.message, message);
  assert.deepEqual(harness.writes, []);
 }
});
test('a fully discounted order can be created without a payment and rejects a positive payment', async () => {
 const form = formWithoutPayment();
 form.set('itemDiscountAmount_row_1', '100');
 form.set('itemDiscountAmount_row_2', '100');
 const harness = orderHarness();
 const order = await createFromForm(harness, form);
 assert.equal(order.total_amount, 0);
 assert.equal(order.amount_paid, 0);
 assert.equal(harness.writes.some(write => write.table === 'order_payments'), false);
 form.set('initialPaymentAmount', '0.01');
 const tooMuch = orderHarness();
 const result = await tooMuch.actions.createOrderFormAction(emptyOrderState, form);
 assert.match(result.message, /cannot exceed/i);
 assert.equal(tooMuch.writes.length, 0);
});
test('the initial payment limit uses the discounted GST total and a corrected submission can be retried', async () => {
 const harness = orderHarness();
 const form = formWithoutPayment();
 form.set('itemDiscountAmount_row_1', '80');
 form.set('orderGstTreatment', 'taxable_exclusive');
 form.set('orderGstRate', '18');
 form.set('initialPaymentAmount', '141.61');
 const result = await harness.actions.createOrderFormAction(emptyOrderState, form);
 assert.match(result.message, /cannot exceed/i);
 assert.equal(result.reviewOrders, false);
 assert.equal(harness.writes.length, 0);
 form.set('initialPaymentAmount', '141.60');
 const order = await createFromForm(harness, form);
 assert.equal(order.total_amount, 141.60);
 assert.equal(order.gst_amount, 21.60);
 assert.equal(order.amount_paid, 141.60);
 assert.equal(order.payment_status, 'paid');
 assert.deepEqual(harness.writes.map(write => write.table), ['orders', 'order_items', 'order_payments']);
});
test('a second item with a missing workflow receives a row-specific recoverable error',async()=>{
 const h=orderHarness();const form=orderForm();form.set('workflowId_row_2','');
 const state=await h.actions.createOrderFormAction({ok:false,message:null,reviewOrders:false},form);
 assert.equal(state.ok,false);assert.match(state.message,/workflow for item 2/i);assert.equal(state.reviewOrders,false);assert.equal(h.writes.length,0);
});
test('new orders invalidate the production and main-dashboard views as well as the order list',async()=>{
 const h=orderHarness();await assert.rejects(()=>h.actions.createOrderAction(orderForm()),e=>e.digest==='NEXT_REDIRECT');
 for(const path of ['/orders','/production','/dashboard'])assert.ok(h.cachePaths.includes(path),`Missing invalidation for ${path}`);
});
test('failed order writes leave no partial records and offer a safe retry without exposing database details',async()=>{
 for(const table of ['orders','order_items']){
  const h=orderHarness('manager',table);
  const state=await h.actions.createOrderFormAction(emptyOrderState,formWithoutPayment());
  assert.equal(state.ok,false);assert.equal(state.retryOrder,true);assert.match(state.message,/retry the same order/i);assert.ok(!state.message.includes('PRIVATE_DATABASE_DETAIL_FIXTURE'));
  assert.equal(h.writes.length,0);
 }
});

test('a failed initial payment leaves no order, workflows or receipt',async()=>{
 const h=orderHarness('manager','order_payments');
 const form=formWithoutPayment(); form.set('initialPaymentAmount','25');
 const state=await h.actions.createOrderFormAction(emptyOrderState,form);
 assert.equal(state.retryOrder,true);
 assert.deepEqual(h.writes,[]);
 assert.deepEqual(h.workflowItems,[]);
});

test('retry after a lost response recovers the same order, never repeats its receipt, and detects changed input',async()=>{
 const h=orderHarness('manager','lost-response');const form=formWithoutPayment();
 form.set('initialPaymentAmount','25');
 form.set('itemImages_row_2',new Blob(['image bytes'],{type:'image/png'}),'fixture.png');
 const first=await h.actions.createOrderFormAction(emptyOrderState,form);
 assert.equal(first.retryOrder,true);
 await assert.rejects(()=>h.actions.createOrderFormAction(first,form),error=>
  error.digest==='NEXT_REDIRECT'&&error.path===`/orders/${ids.order}?referenceUpload=review`);
 assert.deepEqual(h.writes.map(write=>write.table),['orders','order_items','order_payments']);
 assert.equal(h.workflowItems.length,2);
 assert.equal(h.uploads.length,0);
 form.set('initialPaymentAmount','26');
 const changed=await h.actions.createOrderFormAction(first,form);
 assert.equal(changed.retryOrder,undefined);assert.equal(changed.reviewOrders,true);
 assert.equal(h.writes.length,3);
});

test('order creation rejects invalid dates, oversized quantities and unavailable or mismatched workflow configuration before writing',async()=>{
 for(const [field,value] of [['orderDate','2026-02-30'],['promisedDeliveryDate','2026-02-30'],['expectedCompletionDate_row_1','2026-02-30'],['itemQuantity_row_1','2147483648'],['itemUnitPrice_row_1','0.001']]){
  const h=orderHarness(); const form=formWithoutPayment(); form.set(field,value);
  const state=await h.actions.createOrderFormAction(emptyOrderState,form);
  assert.equal(state.reviewOrders,false); assert.equal(state.ok,false); assert.equal(h.writes.length,0);
 }
 for(const setup of [{workflowItemType:ids.foreignMode},{disabledConfig:'item_types'},{disabledConfig:'workflows'},{disabledConfig:'workflow_stages'}]){
  const h=orderHarness('manager',null,setup);
  const state=await h.actions.createOrderFormAction(emptyOrderState,formWithoutPayment());
  assert.equal(state.reviewOrders,false); assert.match(state.message,/garment type|workflow/); assert.equal(h.writes.length,0);
 }
});

test('packing slip uses the corrected linked standard size and falls back to a standalone garment size',async()=>{
 const queried=[];
 const dbRows={
  operational_orders:{id:ids.order,customer_id:ids.customer,source:'walk_in',delivery_type:'store_pickup'},
  customers:{name:'Fixture buyer'},
  order_items:[{id:'a',name:'Corrected',quantity:1,standard_size_id:'size',garment_size:'S'},
   {id:'b',name:'Unlinked',quantity:1,standard_size_id:null,garment_size:'2XL'}],
  item_type_standard_sizes:[{id:'size',size_label:'XL'}],
 };
 const {getPackingSlip}=load('src/features/orders/packing-slip.ts',{
  'server-only':{},zod:{z},'next/navigation':{notFound(){throw Error('Not found');}},
  '@/lib/tenant/context':{requireTenantContext:async()=>({tenant:{id:ids.tenant,store_name:'Fixture boutique'},membership:{role:'manager'}})},
  '@/lib/permissions/roles':{hasPermission:role=>role==='manager'},
  '@/lib/supabase/server':{createSupabaseServiceRoleClient:()=>({from(table){
   return {select(){return this;},eq(field,value){queried.push([table,field,value]);return this;},is(){return this;},
    in(field,value){queried.push([table,field,Array.from(value)]);return this;},neq(){return this;},order(){return this;},
    maybeSingle(){return Promise.resolve({data:dbRows[table]});},then(resolve){return Promise.resolve({data:dbRows[table]}).then(resolve);}};
  }})},
  '@/integrations/shopify/image-reference':{safeShopifyImageUrl:()=>null},'./catalogue-contract':{catalogueSnapshot:()=>null},
  './delivery-date':{},'./shopify-imported':{getImportedShopifyOrders:async()=>[]},
 });
 const slip=await getPackingSlip(ids.order);
 assert.deepEqual(Array.from(slip.groups[0].items,item=>item.variant),['XL','2XL']);
 assert.ok(queried.some(([table,field,value])=>table==='item_type_standard_sizes'&&field==='id'&&value.includes('size')));
});

function pageQueryHarness(fixtures = {}) {
 const tenant='fixture-tenant';
 const items=Array.from({length:1205},(_,i)=>({id:`item-${String(i).padStart(4,'0')}`,tenant_id:tenant,order_id:'order',item_status:i===1204?'delivered':'in_production'}));
 const stages=items.flatMap(item=>Array.from({length:2},(_,n)=>({id:`${item.id}-stage-${n}`,tenant_id:tenant,order_item_id:item.id})));
 const calls=[];
 class Query {
  constructor(table){this.table=table;this.filters=[];this.start=0;this.end=999;}
  select(){return this;}eq(field,value){this.filters.push([field,value]);return this;}is(field,value){this.filters.push([field,value]);return this;}order(){return this;}
  in(field,values){this.filters.push([field,values]);return this;}
  gt(field,value){this.filters.push([field,value,'gt']);return this;}
  gte(field,value){this.filters.push([field,value,'gte']);return this;}
  lte(field,value){this.filters.push([field,value,'lte']);return this;}
  neq(field,value){this.filters.push([field,value,'neq']);return this;}
  limit(n){this.end=n-1;return this;}range(from,to){this.start=from;this.end=to;return this;}
  then(ok,bad){
   calls.push({table:this.table,filters:this.filters});
   assert.ok(this.filters.some(([field,value])=>field==='tenant_id'&&value===tenant),'Every page must be tenant-scoped');
   let rows=fixtures[this.table] ?? (['operational_order_items','order_items'].includes(this.table)?items:this.table==='item_stage_instances'?stages:this.table==='operational_orders'?[{id:'order',tenant_id:tenant,customer_id:'customer',source:'walk_in'}]:this.table==='customers'?[{id:'customer',tenant_id:tenant,name:'Fictional buyer'}]:[]);
   for(const [field,value,op] of this.filters)rows=rows.filter(row=>{
    if(op==='gt')return row[field]>value;
    if(op==='gte')return row[field]>=value;
    if(op==='lte')return row[field]<=value;
    if(op==='neq')return row[field]!==value;
    return Array.isArray(value)?value.includes(row[field]):(row[field]??null)===value;
   });
   return Promise.resolve({data:rows.slice(this.start,Math.min(this.end+1,this.start+1000)),error:null}).then(ok,bad);
  }
 }
 const imports={'server-only':{},zod:{z},'next/navigation':{notFound(){throw Error('not found');}},
 '@/lib/supabase/server':{createSupabaseServiceRoleClient:()=>({from:table=>new Query(table)})},
 '@/lib/tenant/context':{requireTenantContext:async()=>({tenant:{id:tenant},membership:{role:'owner_admin'}})},
 '@/features/orders/shopify-operational':{getShopifyOperationalSummaries:async()=>[]},
 '@/lib/permissions/roles':{assertPermission(){},hasPermission(){return true;}}};
 return {imports,calls};
}
test('production retains older delivered products and every related stage beyond response caps',async()=>{
 const h=pageQueryHarness();const queries=load('src/features/production/queries.ts',h.imports);
 const data=await queries.getProductionPageData({itemTypeIds:[],workflowIds:[]});
 assert.equal(data.items.length,1205,'Latest-100 truncation hides older products before the delivered filter');
 assert.equal(data.items.at(-1).item_status,'delivered');
 assert.equal(data.stageInstances.length,2410,'PostgREST default cap must not truncate workflow stages');
 assert.equal(new Set(data.stageInstances.map(row=>row.id)).size,2410);
 for(const call of h.calls.filter(c=>['item_stage_instances','item_stage_work_logs','item_workflow_instances'].includes(c.table)))assert.ok(call.filters.some(([field,ids])=>field==='order_item_id'&&Array.isArray(ids)&&ids.length<=100),'Related pages must be scoped to bounded displayed-item IDs');
});
test('dashboard product metrics read beyond the newest 200 items',async()=>{
 const h=pageQueryHarness();const queries=load('src/features/dashboard/queries.ts',h.imports);
 const data=await queries.getDashboardPageData();assert.equal(data.items.length,1205);assert.equal(data.items.at(-1).item_status,'delivered');
});
test('receivables search finds older positive balances by customer, reference or ID within the local tenant ledger', async () => {
 const tenant = 'fixture-tenant';
 const order = { id: 'older', tenant_id: tenant, customer_id: 'shopper', order_number: 'ORD-321',
  reference_order_id: 'PT-7890', total_amount: 500.75, amount_paid: 200, payment_status: 'partially_paid' };
 const fixtures = {
  local_operational_orders: [
   ...Array.from({ length: 205 }, (_, i) => ({ ...order, id: `recent-${i}`,
    amount_paid: order.total_amount, order_number: `RECENT-${i}`, reference_order_id: null })),
   order,
   { ...order, id: 'other-tenant', tenant_id: 'unrelated' },
   { ...order, id: 'deleted', deleted_at: '2026-12-01' },
   { ...order, id: 'missing-customer', customer_id: 'deleted-customer', order_number: 'ORD-456', reference_order_id: null },
  ],
  customers: [
   { id: 'shopper', name: "Nia D'Souza", tenant_id: tenant },
   { id: 'deleted-customer', name: 'Private fixture', tenant_id: tenant, deleted_at: '2026-12-01' },
  ],
 };
 const h = pageQueryHarness(fixtures);
 const queries = load('src/features/finance/queries.ts', h.imports);
 const withoutSearch = await queries.getFinancePageData();
 assert.equal(withoutSearch.orderReceivables, null);
 assert.ok(h.calls.every(({ table }) => table !== 'customers'));
 const recentOnly = await queries.getFinancePageData({ orderReceivablesSearch: '' });
 assert.equal(recentOnly.orderReceivables.rows.length, 0);
 for (const search of ["  nIA   d'souza  ", '#pt 7890', 'ord-321']) {
  const data = await queries.getFinancePageData({ orderReceivablesSearch: search });
  assert.equal(data.orders.length, 100, 'Search must not change the existing Finance totals dataset');
  const { rows, hasMore } = data.orderReceivables;
  assert.equal(hasMore, false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].order.id, 'older');
  assert.equal(rows[0].customerName, "Nia D'Souza");
  assert.equal(rows[0].outstanding, 300.75);
 }
 const missingCustomer = await queries.getFinancePageData({ orderReceivablesSearch: 'ord-456' });
 assert.equal(missingCustomer.orderReceivables.rows[0].customerName, null);
 const literal = await queries.getFinancePageData({ orderReceivablesSearch: '%' });
 assert.equal(literal.orderReceivables.rows.length, 0);
});
test('finance insights use inclusive calendar ranges and validate custom dates', () => {
 const { financeInsightPeriod } = load('src/features/finance/insights.ts', {});
 assert.equal(financeInsightPeriod('week', '2026-12-06').start, '2026-11-30');
 assert.equal(financeInsightPeriod('week', '2026-12-07').start, '2026-12-07');
 assert.equal(financeInsightPeriod('mtd', '2026-12-02').start, '2026-12-01');
 assert.equal(financeInsightPeriod('ytd', '2026-12-02').start, '2026-01-01');
 assert.equal(financeInsightPeriod('custom', '2026-12-02', '2026-02-30', '2026-03-01'), null);
 assert.equal(financeInsightPeriod('custom', '2026-12-02', '2026-12-02', '2026-12-01'), null);
 assert.equal(financeInsightPeriod('custom', '2026-12-02', '2026-12-01', '2026-12-01').end, '2026-12-01');
});
test('finance insights reconcile the full period and keep external money and each currency separate', async () => {
 const tenant = 'fixture-tenant';
 const order = { tenant_id: tenant, order_date: '2026-12-01', order_status: 'confirmed',
  source: 'walk_in', total_amount: 100.25, amount_paid: 40.25 };
 const payment = { tenant_id: tenant, payment_date: '2026-12-02', payment_mode_id: 'upi', amount: 40.25 };
 const fixtures = {
  local_operational_orders: [
   ...Array.from({ length: 505 }, (_, index) => ({ ...order, id: `local-${index}` })),
   { ...order, id: 'older', order_date: '2026-10-01' },
   { ...order, id: 'cancelled', order_status: 'cancelled' },
   { ...order, id: 'deleted', deleted_at: '2026-12-01' },
   { ...order, id: 'foreign', tenant_id: 'other' },
  ],
  order_payments: [
   ...Array.from({ length: 505 }, (_, index) => ({ ...payment, order_id: `local-${index}` })),
   { ...payment, order_id: 'older', payment_mode_id: 'cash', amount: 25 },
   { ...payment, order_id: 'cancelled', payment_mode_id: null, amount: 12.5 },
   { ...payment, order_id: 'external', amount: 999 },
   { ...payment, order_id: 'foreign', tenant_id: 'other', amount: 999 },
   { ...payment, order_id: 'older', payment_date: '2026-11-30', amount: 999 },
   { ...payment, order_id: 'older', deleted_at: '2026-12-02', amount: 999 },
  ],
  payment_modes: [
   { id: 'upi', tenant_id: tenant, name: 'UPI' },
   { id: 'cash', tenant_id: tenant, name: 'Cash', is_active: false },
  ],
 };
 const h = pageQueryHarness(fixtures);
 const makeDb = h.imports['@/lib/supabase/server'].createSupabaseServiceRoleClient;
 const importOrders = [
  { id: 'external', order_date: '2026-12-01', order_status: 'draft' },
  { id: 'external-inr', order_date: '2026-12-02', order_status: 'confirmed' },
  { id: 'source-cancelled', order_date: '2026-12-02', order_status: 'confirmed' },
  { id: 'unverified', order_date: '2026-12-02', order_status: 'draft' },
  { id: 'old-import', order_date: '2026-11-30', order_status: 'draft' },
 ];
 const imports = {
  ...h.imports,
  './insights': load('src/features/finance/insights.ts', {}),
  '@/features/orders/shopify-commercial': {
   shopifyCommercialReadScope: async () => ({ p_tenant_id: tenant }),
   shopifyCommercialSummarySchema: { parse: value => value },
  },
  '@/features/orders/shopify-operational': {
   getShopifyOperationalSummaries: async () => [{ orderId: 'source-cancelled', reasons: ['SOURCE_CANCELLED'] }],
  },
  '@/lib/supabase/server': {
   createSupabaseServiceRoleClient: () => ({ ...makeDb(), rpc(name, args) {
    assert.equal(args.p_tenant_id, tenant);
    if (name === 'list_shopify_commercial_orders') {
     assert.equal(args.p_source, 'shopify');
     return { select: async () => ({ data: importOrders, error: null }) };
    }
    assert.equal(name, 'read_shopify_commercial_summaries');
    assert.equal(args.p_order_ids.includes('old-import'), false);
    return Promise.resolve({ data: [
     { orderId: 'external', currency: 'USD', total: '70.25' },
     { orderId: 'external-inr', currency: 'INR', total: '200.00' },
     { orderId: 'source-cancelled', currency: 'INR', total: '8000.00' },
    ], error: null });
   } }),
  },
 };
 const { getFinanceInsights } = load('src/features/finance/insights-queries.ts', imports);
 const result = await getFinanceInsights({ start: '2026-12-01', end: '2026-12-02' });
 assert.equal(result.bookedOrders.count, 505);
 assert.equal(result.bookedOrders.collected, 20326.25);
 assert.equal(result.bookedOrders.balance, 30300);
 assert.equal(result.paymentsReceived, 20363.75);
 assert.equal(result.paymentCount, 507);
 assert.equal(result.paymentMethods.find(({ label }) => label === 'Cash').amount, 25);
 assert.equal(result.paymentMethods.find(({ label }) => label === 'Unspecified').count, 1);
 assert.equal(result.averageOrderValues.find(({ source }) => source === 'walk_in').average, 100.25);
 assert.equal(result.averageOrderValues.find(({ currency }) => currency === 'USD').average, 70.25);
 assert.equal(result.averageOrderValues.find(({ source, currency }) => source === 'shopify' && currency === 'INR').average, 200);
 assert.equal(result.missingShopifyTotals, 1);
});
test('legacy completion uses explicit final status for both completion and correction callers',async()=>{
 const path='src/features/production/actions.ts';
 const source=readFileSync(root+'/'+path,'utf8');
 const code=ts.transpileModule(source+'\n;module.exports.resolveCompletionForFixture = getCompletedWorkflowItemStatus;', {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const [label,final,expected] of [['Receipt confirmed',true,'delivered'],['Delivery preparation',false,'completed']]){
  const m={exports:{}};const predicates=[];
  const query={select(){return this;},eq(field,value){predicates.push([field,value]);return this;},is(){return this;},maybeSingle:async()=>({data:{name:label,is_final_status:final},error:null})};
  vm.runInNewContext(code,{module:m,exports:m.exports,require(name){
   if(name==='zod')return {z};if(name==='next/cache')return {revalidatePath(){}};
   if(name==='@/lib/supabase/server')return {createSupabaseServiceRoleClient:()=>({from:()=>query})};
   if(['@/features/production/instances','@/lib/permissions/roles','@/lib/tenant/context'].includes(name))return {};
   throw Error('Unexpected import '+name);
  }});
  assert.equal(await m.exports.resolveCompletionForFixture('fixture-tenant',{customer_status_id:'fixture-status',stage_master_id:'fixture-stage'}),expected);
  assert.ok(predicates.some(([field,value])=>field==='tenant_id'&&value==='fixture-tenant'));
 }
});

test('completed products still warn when another product in the order is unfinished',async()=>{
 const data=productionData();data.items.push({...data.items[0],id:'unfinished',name:'Unfinished sibling',item_status:'in_production',expected_completion_date:null});
 data.workflowInstances.push({...data.workflowInstances[0],id:'sibling-instance',order_item_id:'unfinished',status:'in_progress',current_stage_instance_id:'sibling-stage'});
 data.stageInstances.push({...data.stageInstances[0],id:'sibling-stage',order_item_id:'unfinished',workflow_instance_id:'sibling-instance',status:'in_progress'});
 const {default:Page}=load('src/app/(tenant)/production/page.tsx',{...ui,'@/features/production/queries':{getProductionPageData:async()=>data,getProductionItemPageData:async()=>null}});
 const html=renderToStaticMarkup(await Page({searchParams:Promise.resolve({queue:'completed'})}));
 assert.match(html,/Another item in this order is not ready yet/,'Completed products need the existing sibling dependency alert');
});
test('cancelled products cannot reappear in manufacturing subqueues',async()=>{
 for(const [queue,stageStatus] of [['ready','ready_to_start'],['in_progress','in_progress'],['blocked','blocked']]){
  assert.ok(!(await production({queue},{status:'cancelled',workflowStatus:'in_progress',stageStatus})).includes('Finished fixture shirt'),`Cancelled product appeared in ${queue}`);
 }
});

async function correctionFixture(skipTerminal){
 const terminalId='30000000-0000-4000-8000-000000000001',priorId='30000000-0000-4000-8000-000000000002';
 const finalStatus='final-status',priorStatus='prior-status';
 const stages=[{id:priorId,tenant_id:ids.tenant,order_item_id:ids.type,workflow_instance_id:ids.workflow,stage_master_id:'prior-master',sequence_number:1,status:'completed',customer_status_id:priorStatus},{id:terminalId,tenant_id:ids.tenant,order_item_id:ids.type,workflow_instance_id:ids.workflow,stage_master_id:'dispatch-master',sequence_number:2,status:'completed',customer_status_id:finalStatus}];
 const item={id:ids.type,tenant_id:ids.tenant,order_id:ids.order,item_status:'delivered',customer_status_id:finalStatus};
 const tables={item_stage_instances:stages,order_items:[item],local_operational_orders:[{id:ids.order,tenant_id:ids.tenant}],orders:[{id:ids.order,tenant_id:ids.tenant,order_status:'delivered'}],customer_statuses:[{id:finalStatus,tenant_id:ids.tenant,is_final_status:true},{id:priorStatus,tenant_id:ids.tenant,is_final_status:false}],item_stage_work_logs:[],item_workflow_instances:[{id:ids.workflow,tenant_id:ids.tenant}],item_history:[]};
 class Query{
  constructor(table){this.table=table;this.filters=[];this.values=null;}
  select(){return this;}eq(field,value){this.filters.push(row=>row[field]===value);return this;}neq(field,value){this.filters.push(row=>row[field]!==value);return this;}is(){return this;}order(){return this;}
  update(value){this.values=value;return this;}insert(){return this;}
  result(single=false){let rows=tables[this.table]??[];rows=rows.filter(row=>this.filters.every(predicate=>predicate(row)));if(this.values)rows.forEach(row=>Object.assign(row,this.values));return {data:single?rows[0]??null:rows,error:null};}
  maybeSingle(){return Promise.resolve(this.result(true));}then(ok,bad){return Promise.resolve(this.result()).then(ok,bad);}
 }
 const actions=load('src/features/production/actions.ts',{'next/cache':{revalidatePath(){}},zod:{z},'@/features/production/instances':{},'@/lib/permissions/roles':{assertPermission(){}},'@/lib/supabase/server':{createSupabaseServiceRoleClient:()=>({from:table=>new Query(table)})},'@/lib/tenant/context':{requireTenantContext:async()=>({tenant:{id:ids.tenant},membership:{role:'owner_admin',clerk_user_id:'fictional-owner'}})}});
 const form=new FormData();for(const [key,value] of Object.entries({stageInstanceId:skipTerminal?terminalId:priorId,status:skipTerminal?'skipped':'completed',workerId:'',startedAt:skipTerminal?'':'2026-11-06T10:00',completedAt:skipTerminal?'':'2026-11-06T11:00',stageNotes:'',correctionReason:'Fictional correction'}))form.set(key,value);
 await actions.correctStageAction(form);return {item,finalStatus};
}
test('skipping terminal Dispatch in an owner correction does not prove delivery',async()=>{
 const {item}=await correctionFixture(true);assert.equal(item.item_status,'completed');
});
test('correcting earlier work after completed Dispatch retains the terminal public status',async()=>{
 const {item,finalStatus}=await correctionFixture(false);assert.equal(item.item_status,'delivered');assert.equal(item.customer_status_id,finalStatus);
});
