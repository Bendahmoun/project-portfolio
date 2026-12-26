import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { holdStock, HOLD_HOURS } from './order-holds.js';
import { sendOrderAlert } from './order-alerts.js';

export const storeOrderInput = z.object({
  commandId: z.string().uuid(), customerName: z.string().trim().min(2).max(100),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{8,24}$/), city: z.string().trim().min(2).max(100),
  address: z.string().trim().min(5).max(500), language: z.enum(['ar','en']).default('ar'),
  company: z.literal('').default(''),
  items: z.array(z.object({variantId:z.string().uuid(),quantity:z.number().int().min(1).max(5),unitPrice:z.number().finite().min(0).max(100000)})).min(1).max(10)
}).superRefine((x,ctx)=>{if(new Set(x.items.map(i=>i.variantId)).size!==x.items.length || x.items.reduce((n,i)=>n+i.quantity,0)>20)ctx.addIssue({code:'custom',message:'Invalid basket'});});
const conflict = (message:string) => Object.assign(new Error(message),{status:409});

// Bounded, in-process abuse control. Durable command receipts handle retries across restarts.
export function requestLimiter(max:number,windowMs:number){
 const entries=new Map<string,{n:number;until:number}>();
 return (key:string,now=Date.now())=>{
   for(const [k,v] of entries)if(v.until<=now)entries.delete(k);
   const entry=entries.get(key);if(entry){if(entry.n>=max)return false;entry.n++;return true;}
   if(entries.size>=10000)return false;entries.set(key,{n:1,until:now+windowMs});return true;
 };
}
export function installStorefront(app:express.Express,db:any,url:string){
 const browse=requestLimiter(180,60000),order=requestLimiter(8,15*60000);
 app.use('/store-api',(req,res,next)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
   if(!(req.method==='POST'?order:browse)(req.ip || req.socket.remoteAddress || 'unknown')){res.setHeader('Retry-After','60');return res.status(429).json({error:'Too many requests. Please try again later.'});}next();
 });
 app.get('/store-api/products',async (_req,res)=>{
   try{
     const products=await db`select p.id,p.sku,ar.name as name_ar,en.name as name_en,
       ar.description as description_ar,en.description as description_en,c.code as category,
       ca.name as category_ar,ce.name as category_en,b.name as brand
       from bouzid.products p left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
       left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
       left join bouzid.categories c on c.id=p.category_id
       left join bouzid.category_translations ca on ca.category_id=c.id and ca.locale='ar'
       left join bouzid.category_translations ce on ce.category_id=c.id and ce.locale='en'
       left join bouzid.brands b on b.id=p.brand_id where p.status='active' order by p.created_at desc limit 2000`;
     const variants=await db`select v.id,v.product_id,v.color,v.size_label,v.size_system,v.selling_price,
       greatest(0,coalesce(sum(ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity),0))::int as available
       from bouzid.product_variants v join bouzid.products p on p.id=v.product_id
       left join (bouzid.inventory_balances ib join bouzid.stock_locations sl on sl.id=ib.location_id
         and sl.status='active' and sl.name in ('Main Shop','Online Allocation')) on ib.variant_id=v.id
       where p.status='active' and v.status='active' and v.selling_price>0 group by v.id order by v.color,v.size_label`;
     const media=await db`select m.product_id,m.storage_key from bouzid.product_media m join bouzid.products p on p.id=m.product_id
       where p.status='active' and m.media_type='image' order by m.is_primary desc,m.sort_order,m.created_at`;
     res.json(products.map((p:any)=>({...p,variants:variants.filter((v:any)=>v.product_id===p.id).map((v:any)=>({id:v.id,color:v.color,size:v.size_label,sizeSystem:v.size_system,price:Number(v.selling_price),maxQuantity:Math.min(5,Number(v.available))})),
       photos:media.filter((m:any)=>m.product_id===p.id).map((m:any)=>`${url}/storage/v1/object/public/product-media/${m.storage_key.split('/').map(encodeURIComponent).join('/')}`)})).filter((p:any)=>p.variants.length));
   }catch{res.status(503).json({error:'The collection is temporarily unavailable. Please try again.'});}
 });
 app.post('/store-api/orders',async(req,res)=>{
   try{
     // JSON and same-origin browser requests only; no private database grants are added.
     if(!req.is('application/json'))return res.status(415).json({error:'JSON required'});
     const origin=req.get('origin');if(origin && new URL(origin).host!==req.get('host'))return res.status(403).json({error:'Invalid origin'});
     const x=storeOrderInput.parse(req.body);
     const payloadHash=crypto.createHash('sha256').update(JSON.stringify({...x,items:[...x.items].sort((a,b)=>a.variantId.localeCompare(b.variantId))})).digest('hex');
     let fresh=false;
     const result=await db.begin(async(tx:any)=>{
       const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'store.order.request',${tx.json({hash:payloadHash})}::jsonb,null) as result`;
       if(receipt.result)return receipt.result;
       let cents=0;const items=[];
       for(const i of [...x.items].sort((a,b)=>a.variantId.localeCompare(b.variantId))){
         const [v]=await tx`select v.id,v.selling_price,v.current_cost,v.color,v.size_label,coalesce(ar.name,en.name,p.sku) as name
           from bouzid.product_variants v join bouzid.products p on p.id=v.product_id
           left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
           left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
           where v.id=${i.variantId}::uuid and v.status='active' and p.status='active' and v.selling_price>0 for share of v,p`;
         if(!v)throw conflict('A selected item is no longer available. Please refresh the collection.');
         if(Math.round(Number(v.selling_price)*100)!==Math.round(i.unitPrice*100))throw conflict('A price has changed. Please refresh the collection and review your basket.');
         // Lock the sellable balances now; the pairs are held below in the same transaction.
         const balances=await tx`select ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity as available
           from bouzid.inventory_balances ib join bouzid.stock_locations sl on sl.id=ib.location_id
           where ib.variant_id=${i.variantId}::uuid and sl.status='active' and sl.name in ('Main Shop','Online Allocation') order by ib.id for update of ib`;
         if(balances.reduce((n:number,b:any)=>n+Math.max(0,Number(b.available)),0)<i.quantity)throw conflict('A selected size is no longer available in that quantity. Please refresh the collection.');
         cents+=Math.round(Number(v.selling_price)*100)*i.quantity;items.push({...i,v});
       }
       const [channel]=await tx`select id from bouzid.sales_channels where code='other'`;
       if(!channel)throw new Error('Missing channel');
       const [customer]=await tx`insert into bouzid.customers(name,phone,preferred_language) values(${x.customerName},${x.phone},${x.language}) returning id`;
       await tx`insert into bouzid.customer_addresses(customer_id,city,address_text) values(${customer.id},${x.city},${x.address})`;
       const reference='BW-'+crypto.randomUUID().toUpperCase();
       const [o]=await tx`insert into bouzid.orders(order_number,customer_id,sales_channel_id,order_status,payment_status,subtotal,total)
         values(${reference},${customer.id},${channel.id},'new','cod_pending',${cents/100},${cents/100}) returning id`;
       for(const i of items)await tx`insert into bouzid.order_items(order_id,variant_id,quantity,unit_price,unit_cost_snapshot,product_name_snapshot,variant_snapshot)
         values(${o.id},${i.v.id},${i.quantity},${i.v.selling_price},${i.v.current_cost},${i.v.name},${i.v.color+' / '+i.v.size_label})`;
       // Hold the pairs while the shop contacts the customer; unconfirmed holds are released after HOLD_HOURS.
       await holdStock(tx,o.id,items.map(i=>({variant_id:i.v.id,quantity:i.quantity})),null,new Date(Date.now()+HOLD_HOURS*3600*1000));
       const result={reference,subtotal:cents/100,currency:'MAD',status:'pending_confirmation',holdHours:HOLD_HOURS};
       await tx`select bouzid.finish_command(${x.commandId}::uuid,${tx.json(result)}::jsonb)`;fresh=true;return result;
     });res.status(201).json(result);
     if(fresh)void sendOrderAlert({reference:result.reference,subtotal:result.subtotal,pairs:x.items.reduce((n,i)=>n+i.quantity,0)});
   }catch(e:any){if(e instanceof z.ZodError)return res.status(400).json({error:'Please check your contact details and basket.',fields:[...new Set(e.issues.map(i=>String(i.path[0]??'items')))]});res.status(e.status||503).json({error:e.status?e.message:'We could not record the request. Retry with the same basket, or contact the shop.'});}
 });
 app.use('/store-api',(_req,res)=>{res.status(404).json({error:'Store route not found'});});
}
