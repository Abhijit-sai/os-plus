import type {UnifiedActionState,UnifiedWorkspace} from '../../src/integrations/shopify/unified-contract';
import type {ShopifyDraftActionState} from '../../src/integrations/shopify/draft-setup';
export const fictionalId=(n:number)=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let workspace:UnifiedWorkspace={workerConfigured:false,connection:{id:fictionalId(1),shopGid:'gid://shopify/Shop/1',status:'verified',revision:1,
  ready:true,unified:false,automatic:false,pilotOrderGid:null,pending:0,needsAttention:0}};
let imported=false,version=0,lostImportKey:string|undefined;
let productionReceipt: { key: string; completionKey?: string; orderId: string } | undefined;
export function initialWorkspace(){return structuredClone(workspace);}
export async function shopifyUnifiedAction(_state:UnifiedActionState,form:FormData):Promise<UnifiedActionState>{
  await new Promise(resolve=>setTimeout(resolve,100));
  const c=JSON.parse(String(form.get('command'))),connection=workspace.connection!;
  if(['enable','import','process'].includes(c.action)&&c.manualCleanupAcknowledged!==true)return {status:'error',message:'Manual cleanup acknowledgement missing.'};
  if(c.action==='enable')connection.unified=true;
  if(c.action==='automatic')connection.automatic=c.enabled;
  if(c.action==='preview'&&new URLSearchParams(window.location.search).get('scenario')==='pending-elsewhere'){connection.pending=1;imported=true;}
  if(c.action==='preview')return {status:'success',message:'Fictional preview ready.',view:structuredClone(workspace),preview:{previewId:fictionalId(4),
    expiresAt:new Date(Date.now()+600000).toISOString(),complete:true,from:c.from,through:c.through,rows:[
      {orderGid:'gid://shopify/Order/11',reference:'PT-101',amount:'3902.20',currency:'INR',financialStatus:'PAID',status:imported?'already_imported':'new',orderIds:imported?[fictionalId(11)]:[]},
      {orderGid:'gid://shopify/Order/12',reference:'PT-102',amount:'1500.00',currency:'INR',financialStatus:'PENDING',status:'reference_match',orderIds:[fictionalId(12)]},
      {orderGid:'gid://shopify/Order/13',reference:'PT-103',amount:'2500.00',currency:'INR',financialStatus:'PAID',status:'conflict',orderIds:[]},
    ]}};
  if(c.action==='import'){
    if(new URLSearchParams(window.location.search).get('scenario')==='interrupted-import'){
      if(!lostImportKey){lostImportKey=c.requestKey;connection.pending=1;throw new Error('Fictional response lost after queue commit');}
      if(lostImportKey!==c.requestKey)throw new Error('Retry did not preserve its idempotency key');
    }
    connection.pending=1;return {status:'success',message:'One fictional order queued; existing orders skipped.',view:structuredClone(workspace),
    receipt:{status:'queued',previewId:fictionalId(4),rows:[
      {orderGid:'gid://shopify/Order/11',reference:'PT-101',status:'queued'},
      {orderGid:'gid://shopify/Order/12',reference:'PT-102',status:'reference_match'},
      {orderGid:'gid://shopify/Order/13',reference:'PT-103',status:'conflict'},
    ]},continueProcessing:true};}
  if(c.action==='process'){connection.pending=0;imported=true;}
  if(c.action==='cleanup')return {status:'success',message:'Removed 0 expired raw payloads. Imported orders and customers are unchanged.',view:structuredClone(workspace)};
  workspace={...workspace,connection};
  return {status:'success',message:c.action==='process'?'Import finished. Open Orders to complete the draft.':'Fictional setup saved.',view:structuredClone(workspace)};
}
export async function shopifyDraftSetupAction(_state:ShopifyDraftActionState,form:FormData):Promise<ShopifyDraftActionState>{
  await new Promise(resolve=>setTimeout(resolve,100));
  const c=JSON.parse(String(form.get('command')));
  if(c.choices?.note==='simulate network error')throw new Error('Fictional interrupted connection');
  const operation = form.get('action');
  if (operation === 'start' || operation === 'complete') {
    const scenario = new URLSearchParams(window.location.search).get('scenario');
    if (scenario === 'stale') return {status:'error',message:'Shopify changed since this draft was imported. Sync the latest order before completing setup.'};
    if (scenario === 'lost-start') {
      if (!productionReceipt) {
        productionReceipt = { key: c.requestKey, completionKey: c.completionRequestKey, orderId: c.orderId };
        throw new Error('Fictional response lost after production was started');
      }
      if (productionReceipt.key !== c.requestKey || productionReceipt.completionKey !== c.completionRequestKey) {
        return {status:'error',message:'Retry generated a new request key.'};
      }
      return {status:'complete',message:'Recovered the original fictional production result.',orderId:productionReceipt.orderId};
    }
    const delivery = c.choices?.deliveryType == null ? 'Delivery not assigned.' : 'Delivery assigned.';
    return {status:'complete',message:'Production started. ' + delivery,orderId:c.orderId};
  }
  return {status:'saved',message:'Draft saved. No workflow has started.',version:++version,setupId:fictionalId(9)};
}
export async function searchShopifySetupOptions(input:{kind:string;search:string;offset:number}){
  if(input.search==='fail')return {status:'error' as const,message:'Fictional search unavailable. Retry.'};
  return {status:'success' as const,rows:[{id:fictionalId(20+input.offset),name:`Fictional ${input.search||'additional choice'} ${input.offset}`}],hasMore:input.offset===0};
}
