import type express from 'express';
import {z} from 'zod';
import crypto from 'node:crypto';
import {productInput} from './catalog-validation.js';
import {saveCatalogProduct} from './catalog-save.js';

const text=z.string().trim().min(1).max(200);
const money=z.number().finite().nonnegative().max(999999.99).refine(n=>Math.abs(n*100-Math.round(n*100))<.0001,'Use two decimal places');
const newProduct=z.strictObject({sku:text,nameAr:text,nameEn:text,categoryCode:text,categoryAr:text,categoryEn:text,brand:text,
 variants:z.array(z.strictObject({color:text,size:text,sizeSystem:z.enum(['EU','UK','US']).default('EU'),price:money,stock:z.number().int().min(0).max(1000000)})).min(1).max(100)
}).superRefine((p,c)=>{const keys=p.variants.map(v=>JSON.stringify([v.color.toLowerCase(),v.sizeSystem,v.size.toLowerCase()]));if(new Set(keys).size!==keys.length)c.addIssue({code:'custom',message:'Combine repeated color and size rows'});});
export const workerRequestInput=z.discriminatedUnion('kind',[
 z.strictObject({commandId:z.string().uuid(),kind:z.literal('product'),product:newProduct}),
 z.strictObject({commandId:z.string().uuid(),kind:z.literal('receipt'),variantId:z.string().uuid(),quantity:z.number().int().positive().max(1000000),reason:z.string().trim().min(1).max(500)})
]);
export const workerSaleInput=z.strictObject({commandId:z.string().uuid(),inventoryBalanceId:z.string().uuid(),quantity:z.number().int().positive().max(10000)});
export const workerReviewInput=z.strictObject({commandId:z.string().uuid(),decision:z.enum(['approve','reject']),costs:z.array(money).max(100).optional(),note:z.string().trim().max(500).default('')});
function fail(res:express.Response,e:any){const status=e instanceof z.ZodError?400:e.status||(['23505','23514','P0001','23503','22P02'].includes(e.code)?400:503);res.status(status).json({error:e instanceof z.ZodError?e.issues.map((i:any)=>i.message).join('; '):status===503?'Could not confirm this change. Retry the same request.':e.code==='23505'?'This SKU already exists. Request stock for the existing product.':e.message});}
async function checkAccess(tx:any,actor:string,permission:string){
 const [r]=await tx`select au.id from bouzid.app_users au join bouzid.user_roles ur on ur.user_id=au.id join bouzid.role_permissions rp on rp.role_id=ur.role_id join bouzid.permissions p on p.id=rp.permission_id
 where au.id=${actor}::uuid and au.status='active' and p.code=${permission} limit 1`;
 if(!r)throw Object.assign(new Error('Your access changed. Sign in again.'),{status:403});
}
export async function submitWorkerRequest(db:any,actor:string,x:z.infer<typeof workerRequestInput>){
 return db.begin(async(tx:any)=>{
  await checkAccess(tx,actor,'worker.submit');
  const [prior]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'worker.request',${JSON.stringify({...x,actor})}::jsonb,${actor}::uuid) as result`;
  if(prior.result)return prior.result;
  if(x.kind==='receipt'){
   const [v]=await tx`select v.id from bouzid.product_variants v join bouzid.products p on p.id=v.product_id where v.id=${x.variantId}::uuid and v.status='active' and p.status='active'`;
   if(!v)throw Object.assign(new Error('Refresh this product before requesting stock.'),{status:409});
  }
  await tx`insert into bouzid.worker_requests(id,kind,payload,created_by) values(${x.commandId}::uuid,${x.kind},${JSON.stringify(x)}::jsonb,${actor}::uuid)`;
  await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,'worker.request.submitted','worker_request',${x.commandId}::uuid,${JSON.stringify({kind:x.kind})}::jsonb)`;
  const result={requestId:x.commandId,status:'pending'};
  await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(result)}::jsonb)`;return result;
 });
}
export async function sellWorkerStock(db:any,actor:string,x:z.infer<typeof workerSaleInput>){
 return db.begin(async(tx:any)=>{
  await checkAccess(tx,actor,'worker.sell');
  const [prior]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'worker.sale',${JSON.stringify({...x,actor})}::jsonb,${actor}::uuid) as result`;
  if(prior.result)return prior.result;
  const [b]=await tx`select ib.id,v.selling_price,ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity as available from bouzid.inventory_balances ib
   join bouzid.product_variants v on v.id=ib.variant_id join bouzid.products p on p.id=v.product_id join bouzid.stock_locations sl on sl.id=ib.location_id
   where ib.id=${x.inventoryBalanceId}::uuid and p.status='active' and v.status='active' and sl.status='active' and sl.location_type in ('shop','warehouse') for update of ib`;
  if(!b||Number(b.available)<x.quantity)throw Object.assign(new Error('Not enough available stock. Refresh and review this sale.'),{status:409});
  const [sold]=await tx`select bouzid.complete_shop_sale(${crypto.randomUUID()}::uuid,${x.inventoryBalanceId}::uuid,${x.quantity},${actor}::uuid,${'Worker stock sale '+x.commandId}) as result`;
  await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(sold.result)}::jsonb)`;return sold.result;
 });
}
export async function reviewWorkerRequest(db:any,actor:string,id:string,x:z.infer<typeof workerReviewInput>){
 return db.begin(async(tx:any)=>{
  await checkAccess(tx,actor,'worker.approve');
  const [prior]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'worker.review',${JSON.stringify({...x,actor,requestId:id})}::jsonb,${actor}::uuid) as result`;
  if(prior.result)return prior.result;
  const [request]=await tx`select * from bouzid.worker_requests where id=${id}::uuid for update`;
  if(!request)throw Object.assign(new Error('Request not found'),{status:404});
  if(request.status!=='pending')throw Object.assign(new Error('This request has already been reviewed. Refresh the approvals.'),{status:409});
  let result:any={requestId:id,status:x.decision==='approve'?'approved':'rejected'};
  if(x.decision==='approve'){
   const submitted=workerRequestInput.parse(request.payload);
   if(submitted.kind==='product'){
    if(x.costs?.length!==submitted.product.variants.length)throw Object.assign(new Error('Enter the cost for each size and color before approving.'),{status:400});
    const product=productInput.parse({...submitted.product,commandId:crypto.randomUUID(),status:'active',variants:submitted.product.variants.map((v,i)=>({...v,cost:x.costs![i],status:'active'}))});
    result={...result,...await saveCatalogProduct(tx,{id:actor},product)};
   }else{
    const [p]=await tx`select p.id,p.status from bouzid.products p join bouzid.product_variants v on v.product_id=p.id where v.id=${submitted.variantId}::uuid for update of p`;
    const [v]=await tx`select id,status from bouzid.product_variants where id=${submitted.variantId}::uuid for update`;
    if(!p||!v||p.status!=='active'||v.status!=='active')throw Object.assign(new Error('This product is no longer active.'),{status:409});
    const [owner]=await tx`select id from bouzid.stock_owners where name='Bouzid Family Shop'`;
    const [location]=await tx`select id from bouzid.stock_locations where name='Main Shop' and status='active'`;
    if(!owner||!location)throw Object.assign(new Error('Main Shop stock configuration is missing'),{status:400});
    await tx`select bouzid.receive_stock(${crypto.randomUUID()}::uuid,${submitted.variantId}::uuid,${owner.id}::uuid,${location.id}::uuid,${submitted.quantity},${null}::numeric,${actor}::uuid,${'Approved worker request '+id+': '+submitted.reason})`;
   }
  }
  await tx`update bouzid.worker_requests set status=${result.status},reviewed_by=${actor}::uuid,reviewed_at=now(),review_note=${x.note},result=${JSON.stringify(result)}::jsonb where id=${id}::uuid`;
  await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,'worker.request.reviewed','worker_request',${id}::uuid,${JSON.stringify(result)}::jsonb)`;
  await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(result)}::jsonb)`;return result;
 });
}
export function workerVisibleProduct(r:any,url:string){
 const fields=['product_id','sku','name_ar','name_en','variant_id','color','size_label','size_system','selling_price','inventory_balance_id','location','available'];
 const row:any={};for(const key of fields)row[key]=r[key];
 row.image_url=r.image_key?url+'/storage/v1/object/public/product-media/'+r.image_key.split('/').map(encodeURIComponent).join('/'):null;
 return row;
}
export function installWorkerWorkspace(app:express.Express,db:any,permission:(p:string)=>express.RequestHandler,url:string){
 const shop:express.RequestHandler=(req,res,next)=>req.actor!.scopes.includes('shop')?next():res.status(403).json({error:'Shop access required'});
 app.get('/api/workers/products',permission('worker.read'),shop,async(_req,res)=>{try{
  // Explicit allow-list: cost fields and supplier references never reach worker clients.
  const rows=await db`select p.id as product_id,p.sku,coalesce(ar.name,en.name,p.sku) as name_ar,coalesce(en.name,ar.name,p.sku) as name_en,
   v.id as variant_id,v.color,v.size_label,v.size_system,v.selling_price,ib.id as inventory_balance_id,sl.name as location,
   coalesce(ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity,0)::int as available,
   (select pm.storage_key from bouzid.product_media pm where pm.product_id=p.id and pm.media_type='image' order by pm.is_primary desc,pm.sort_order,pm.created_at limit 1) as image_key
   from bouzid.products p join bouzid.product_variants v on v.product_id=p.id
   left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar' left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
   left join (bouzid.inventory_balances ib join bouzid.stock_locations sl on sl.id=ib.location_id and sl.status='active' and sl.location_type in ('shop','warehouse')) on ib.variant_id=v.id
   where p.status='active' and v.status='active' order by p.sku,v.color,v.size_label,sl.name`;
  res.json(rows.map((r:any)=>workerVisibleProduct(r,url)));
 }catch(e){fail(res,e);}});
 app.get('/api/workers/options',permission('worker.read'),shop,async(_req,res)=>{try{
  const categories=await db`select c.code,ar.name as name_ar,en.name as name_en from bouzid.categories c left join bouzid.category_translations ar on ar.category_id=c.id and ar.locale='ar' left join bouzid.category_translations en on en.category_id=c.id and en.locale='en' where c.status='active' order by c.code`;res.json({categories});
 }catch(e){fail(res,e);}});
 app.get('/api/workers/requests',permission('worker.read'),shop,async(req,res)=>{try{
  const all=req.actor!.permissions.has('worker.approve');
  const rows=await db`select r.id,r.kind,r.payload,r.status,r.created_at,r.reviewed_at,r.review_note,r.result,u.display_name as submitted_by,
   coalesce(ar.name,en.name,p.sku) as product_name,p.sku,v.color,v.size_label
   from bouzid.worker_requests r join bouzid.app_users u on u.id=r.created_by
   left join bouzid.product_variants v on v.id=case when r.kind='receipt' then (r.payload->>'variantId')::uuid else null end
   left join bouzid.products p on p.id=v.product_id left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar' left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
   where (${all} or r.created_by=${req.actor!.id}::uuid) order by case when r.status='pending' then 0 else 1 end,r.created_at desc limit 200`;
  res.json(rows);
 }catch(e){fail(res,e);}});
 app.post('/api/workers/requests',permission('worker.submit'),shop,async(req,res)=>{try{res.status(201).json(await submitWorkerRequest(db,req.actor!.id,workerRequestInput.parse(req.body)));}catch(e){fail(res,e);}});
 app.post('/api/workers/sales',permission('worker.sell'),shop,async(req,res)=>{try{res.status(201).json(await sellWorkerStock(db,req.actor!.id,workerSaleInput.parse(req.body)));}catch(e){fail(res,e);}});
 app.post('/api/workers/requests/:id/review',permission('worker.approve'),shop,async(req,res)=>{try{res.json(await reviewWorkerRequest(db,req.actor!.id,z.string().uuid().parse(req.params.id),workerReviewInput.parse(req.body)));}catch(e){fail(res,e);}});
}
