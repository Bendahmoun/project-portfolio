import express from 'express';
import crypto from 'node:crypto';
import {z} from 'zod';
import {canAccessChannel} from './access.js';
import {holdStock,uncoveredItems} from './order-holds.js';
const failure=(res:express.Response,e:any)=>res.status(e.status||400).json({error:e instanceof z.ZodError?'Invalid order details':e.code?'Order operation failed. Check availability and retry.':e.message});
export function installOnlineOrders(app:express.Express,db:any,permission:any){
 async function accessible(tx:any,req:express.Request,lock=false){
   const id=z.string().uuid().parse(req.params.id);
   const rows=lock?await tx`select o.*,sc.code as channel from bouzid.orders o join bouzid.sales_channels sc on sc.id=o.sales_channel_id where o.id=${id}::uuid for update of o`:
     await tx`select o.*,sc.code as channel from bouzid.orders o join bouzid.sales_channels sc on sc.id=o.sales_channel_id where o.id=${id}::uuid`;
   const o=rows[0];if(!o||o.channel==='shop'||!canAccessChannel(req.actor!.scopes,o.channel))throw Object.assign(new Error('Order not found'),{status:404});return o;
 }
 app.get('/api/orders/:id',permission('orders.read'),async(req,res)=>{try{
   const o=await accessible(db,req);const [customer]=await db`select c.name,c.phone,a.city,a.address_text from bouzid.customers c
     left join lateral(select city,address_text from bouzid.customer_addresses where customer_id=c.id order by created_at desc limit 1)a on true where c.id=${o.customer_id}::uuid`;
   const [hold]=await db`select min(expires_at) as until,coalesce(sum(quantity),0)::int as pairs from bouzid.stock_reservations where order_id=${o.id}::uuid and status='active'`;
   const items=await db`select product_name_snapshot as name,variant_snapshot as variant,quantity,unit_price from bouzid.order_items where order_id=${o.id}::uuid order by created_at,id`;
   res.json({id:o.id,reference:o.order_number,status:o.order_status,heldPairs:Number(hold?.pairs||0),holdUntil:hold?.until||null,subtotal:Number(o.subtotal),deliveryCharge:Number(o.delivery_charge),total:Number(o.total),customer,items});
 }catch(e:any){failure(res,e);}});
 app.post('/api/orders/:id/confirm',permission('orders.write'),async(req,res)=>{try{
   const x=z.object({deliveryCharge:z.number().finite().min(0).max(10000).refine(n=>Math.abs(n*100-Math.round(n*100))<0.000001,'Use two decimal places')}).parse(req.body);
   const result=await db.begin(async(tx:any)=>{
     const o=await accessible(tx,req,true);
     if(o.order_status==='confirmed'&&Number(o.delivery_charge)===x.deliveryCharge)return {status:'confirmed'};
     if(o.order_status!=='new')throw new Error('Only new orders can be confirmed');
     const items=await tx`select variant_id,sum(quantity)::int as quantity from bouzid.order_items where order_id=${o.id}::uuid group by variant_id order by variant_id`;
     if(!items.length)throw new Error('Order has no items');
     for(const i of items){
       const [active]=await tx`select v.id from bouzid.product_variants v join bouzid.products p on p.id=v.product_id where v.id=${i.variant_id}::uuid and v.status='active' and p.status='active' for share of v,p`;
       if(!active)throw new Error('An ordered product is no longer active');
     }
     // Website orders already hold their pairs; only reserve what is missing (older orders, or a hold that expired).
     try{await holdStock(tx,o.id,await uncoveredItems(tx,o.id),req.actor!.id,null);}
     catch(e:any){if(e.status===409)throw new Error('Insufficient stock. No part of this order was reserved.');throw e;}
     // Once confirmed, the hold no longer expires.
     await tx`update bouzid.stock_reservations set expires_at=null where order_id=${o.id}::uuid and status='active' and expires_at is not null`;
     await tx`update bouzid.orders set order_status='confirmed',delivery_charge=${x.deliveryCharge},total=subtotal+${x.deliveryCharge}-discount where id=${o.id}::uuid`;
     return {status:'confirmed'};
   });res.json(result);
 }catch(e:any){failure(res,e);}});
 app.post('/api/orders/:id/cancel',permission('orders.write'),async(req,res)=>{try{
   const result=await db.begin(async(tx:any)=>{const o=await accessible(tx,req,true);
     if(o.order_status==='cancelled')return {status:'cancelled'};
     if(!['new','confirmed'].includes(o.order_status))throw new Error('This order cannot be cancelled');
     const reservations=await tx`select id from bouzid.stock_reservations where order_id=${o.id}::uuid and status='active' order by inventory_balance_id,id for update`;
     for(const r of reservations)await tx`select bouzid.release_reservation(${crypto.randomUUID()}::uuid,${r.id}::uuid,${req.actor!.id}::uuid,'Order cancelled')`;
     await tx`update bouzid.orders set order_status='cancelled' where id=${o.id}::uuid`;return {status:'cancelled'};});res.json(result);
 }catch(e:any){failure(res,e);}});
}
