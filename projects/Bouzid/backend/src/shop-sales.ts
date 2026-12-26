import type express from 'express';
import crypto from 'node:crypto';
import {shopPosition} from './shop-returns.js';
import { z } from 'zod';
const money = z.number().finite().nonnegative().max(9999999999.99).refine(n => Math.abs(n*100-Math.round(n*100))<0.0001,'Use two decimals at most').transform(n=>Math.round(n*100)/100);
export const saleInput = z.object({
 commandId:z.string().uuid(), items:z.array(z.object({inventoryBalanceId:z.string().uuid().transform(s=>s.toLowerCase()),quantity:z.number().int().min(1).max(10000),unitPrice:money.refine(n=>n<=999999.99)})).min(1).max(50),
 discount:money.default(0),paidAmount:money,paymentMethod:z.enum(['cash','card','bank_transfer']),
 customerName:z.string().trim().max(100).default(''),customerPhone:z.string().trim().max(30).default(''),note:z.string().trim().max(500).default('')
}).superRefine((x,ctx)=>{
 const ids=x.items.map(i=>i.inventoryBalanceId);if(new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',message:'Combine repeated stock rows'});
 const subtotal=x.items.reduce((sum,i)=>sum+Math.round(i.unitPrice*100)*i.quantity,0), total=subtotal-Math.round(x.discount*100),paid=Math.round(x.paidAmount*100);
 if(subtotal>999999999999||total<0||paid>total)ctx.addIssue({code:'custom',message:'Discount or payment exceeds sale total'});
 if(paid<total&&(x.customerName.length<2||x.customerPhone.length<4))ctx.addIssue({code:'custom',message:'Customer name and phone required for an unpaid balance'});
});
const paymentInput=z.object({commandId:z.string().uuid(),amount:money.refine(n=>n>0),method:z.enum(['cash','card','bank_transfer'])});
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(s+'T00:00:00Z');return !isNaN(d.valueOf())&&d.toISOString().slice(0,10)===s;},'Invalid date');
function error(res:express.Response,e:any) {const status=e instanceof z.ZodError?400:e.status||(['P0001','23514','23503','22003','22P02'].includes(e.code)?400:503);res.status(status).json({error:e instanceof z.ZodError?e.issues.map((i:any)=>i.message).join('; '):status===503?'Could not confirm the operation. Retry the same request.':e.message||'Shop operation failed'});}
export async function recordShopSale(db:any,actor:string,x:z.infer<typeof saleInput>){
 return db.begin(async(tx:any)=>{
  const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'shop.sale',${JSON.stringify({...x,actor})}::jsonb,${actor}::uuid) as result`;
  if(receipt.result)return receipt.result;
  const balances=new Map<string,any>();
  for(const item of [...x.items].sort((a,b)=>a.inventoryBalanceId.localeCompare(b.inventoryBalanceId))){
   const [b]=await tx`select ib.id,ib.variant_id,ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity as available,
    v.current_cost,v.color,v.size_label,coalesce(ar.name,en.name,p.sku) as product_name
    from bouzid.inventory_balances ib join bouzid.product_variants v on v.id=ib.variant_id join bouzid.products p on p.id=v.product_id
    join bouzid.stock_locations sl on sl.id=ib.location_id
    left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
    left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
    where ib.id=${item.inventoryBalanceId}::uuid and v.status='active' and p.status='active' and sl.status='active'
    and sl.location_type in ('shop','warehouse') for update of ib`;
   if(!b)throw Object.assign(new Error('Saleable shop stock not found'),{status:400});
   if(Number(b.available)<item.quantity)throw Object.assign(new Error('Insufficient available stock'),{status:400});
   balances.set(item.inventoryBalanceId,b);
  }
  const subtotal=x.items.reduce((s,i)=>s+Math.round(i.unitPrice*100)*i.quantity,0)/100,total=(Math.round(subtotal*100)-Math.round(x.discount*100))/100;
  const [channel]=await tx`select id from bouzid.sales_channels where code='shop'`;if(!channel)throw Object.assign(new Error('Shop channel missing'),{status:400});
  const id=crypto.randomUUID(),receiptNumber='SHOP-'+id;
  await tx`insert into bouzid.orders(id,order_number,sales_channel_id,created_by,order_status,fulfillment_status,payment_status,subtotal,discount,total)
   values(${id}::uuid,${receiptNumber},${channel.id}::uuid,${actor}::uuid,'completed','delivered',${x.paidAmount===total?'paid':'unpaid'},${subtotal},${x.discount},${total})`;
  await tx`insert into bouzid.shop_sale_details(order_id,customer_name,customer_phone,note) values(${id}::uuid,${x.customerName},${x.customerPhone},${x.note})`;
  for(const item of [...x.items].sort((a,b)=>a.inventoryBalanceId.localeCompare(b.inventoryBalanceId))){
   const b=balances.get(item.inventoryBalanceId);
   const [line]=await tx`insert into bouzid.order_items(order_id,variant_id,quantity,unit_price,unit_cost_snapshot,product_name_snapshot,variant_snapshot)
    values(${id}::uuid,${b.variant_id}::uuid,${item.quantity},${item.unitPrice},${b.current_cost},${b.product_name},${b.color+' / '+b.size_label}) returning id`;
   await tx`insert into bouzid.shop_sale_stock(order_item_id,inventory_balance_id) values(${line.id}::uuid,${item.inventoryBalanceId}::uuid)`;
   await tx`select bouzid.complete_shop_sale(${crypto.randomUUID()}::uuid,${item.inventoryBalanceId}::uuid,${item.quantity},${actor}::uuid,${'Shop receipt '+receiptNumber})`;
  }
  if(x.paidAmount>0)await tx`insert into bouzid.shop_payments(order_id,amount,method,created_by) values(${id}::uuid,${x.paidAmount},${x.paymentMethod},${actor}::uuid)`;
  const result={orderId:id,receiptNumber,subtotal,discount:x.discount,total,paid:x.paidAmount,owed:(Math.round(total*100)-Math.round(x.paidAmount*100))/100};
  await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,'shop.sale.recorded','order',${id}::uuid,${JSON.stringify(result)}::jsonb)`;
  await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(result)}::jsonb)`;
  return result;
 });
}
export async function recordShopPayment(db:any,actor:string,id:string,x:z.infer<typeof paymentInput>){
 return db.begin(async(tx:any)=>{
  const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'shop.payment',${JSON.stringify({...x,actor,orderId:id})}::jsonb,${actor}::uuid) as result`;
  if(receipt.result)return receipt.result;
  const [sale]=await tx`select o.total from bouzid.orders o join bouzid.shop_sale_details d on d.order_id=o.id join bouzid.sales_channels sc on sc.id=o.sales_channel_id
   where o.id=${id}::uuid and sc.code='shop' and o.order_status='completed' and o.fulfillment_status in ('delivered','partially_returned') for update of o`;
  if(!sale)throw Object.assign(new Error('Shop sale not found'),{status:404});
  const position=await shopPosition(tx,id,Math.round(Number(sale.total)*100)),amount=Math.round(x.amount*100);
  if(amount>position.owed)throw Object.assign(new Error('Payment exceeds remaining balance'),{status:400});
  await tx`insert into bouzid.shop_payments(order_id,amount,method,created_by) values(${id}::uuid,${x.amount},${x.method},${actor}::uuid)`;
  await tx`update bouzid.orders set payment_status=${amount===position.owed?(position.refunded>0?'partially_refunded':'paid'):'unpaid'},updated_at=now() where id=${id}::uuid`;
  const result={orderId:id,paid:(position.paid+amount)/100,owed:(position.owed-amount)/100};
  await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,'shop.payment.recorded','order',${id}::uuid,${JSON.stringify({...result,amount:x.amount,method:x.method})}::jsonb)`;
  await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(result)}::jsonb)`;return result;
 });
}
export function installShopSales(app:express.Express,db:any,permission:(code:string)=>express.RequestHandler){
 const shop:express.RequestHandler=(req,res,next)=>req.actor!.scopes.includes('shop')?next():res.status(403).json({error:'Physical shop access required'});
 app.get('/api/shop/options',permission('catalog.read'),permission('inventory.read'),shop,async(_req,res)=>{
  const rows=await db`select ib.id as inventory_balance_id,v.id as variant_id,p.sku,coalesce(ar.name,en.name,p.sku) as name_ar,coalesce(en.name,ar.name,p.sku) as name_en,v.color,v.size_label,v.selling_price,sl.name as location,
   ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity as available
   from bouzid.inventory_balances ib join bouzid.product_variants v on v.id=ib.variant_id join bouzid.products p on p.id=v.product_id join bouzid.stock_locations sl on sl.id=ib.location_id
   left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar' left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
   where p.status='active' and v.status='active' and sl.status='active' and sl.location_type in ('shop','warehouse') and ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity>0 order by p.sku,v.color,v.size_label,sl.name`;
  res.json(rows);
 });
 app.post('/api/shop/sales',permission('inventory.write'),shop,async(req,res)=>{try{res.status(201).json(await recordShopSale(db,req.actor!.id,saleInput.parse(req.body)));}catch(e){error(res,e);}});
 app.post('/api/shop/sales/:id/payments',permission('inventory.write'),shop,async(req,res)=>{try{res.json(await recordShopPayment(db,req.actor!.id,z.string().uuid().parse(req.params.id),paymentInput.parse(req.body)));}catch(e){error(res,e);}});
 app.get('/api/shop/sales',permission('reports.read'),shop,async(req,res)=>{
  try{
   const requested=req.query.date===undefined?null:day.parse(req.query.date);
   const [dateRow]=await db`select coalesce(${requested}::date,(now() at time zone 'Africa/Casablanca')::date)::text as date`;
   const date=dateRow.date;
   const [summary]=await db`select (select count(*)::int from bouzid.shop_sale_details d join bouzid.orders o on o.id=d.order_id where o.created_at>=(${date}::date::timestamp at time zone 'Africa/Casablanca') and o.created_at<((${date}::date+1)::timestamp at time zone 'Africa/Casablanca')) as sale_count,
    (select coalesce(sum(o.total),0) from bouzid.shop_sale_details d join bouzid.orders o on o.id=d.order_id where o.created_at>=(${date}::date::timestamp at time zone 'Africa/Casablanca') and o.created_at<((${date}::date+1)::timestamp at time zone 'Africa/Casablanca')) as sales_total,
    (select coalesce(sum(amount),0) from bouzid.shop_payments where created_at>=(${date}::date::timestamp at time zone 'Africa/Casablanca') and created_at<((${date}::date+1)::timestamp at time zone 'Africa/Casablanca')) as collected,
    (select coalesce(sum(owed),0) from bouzid.shop_sale_positions) as outstanding,
    (select coalesce(sum(refund_due),0) from bouzid.shop_sale_positions) as refund_due,
    (select coalesce(sum(amount),0) from bouzid.shop_refunds where created_at>=(${date}::date::timestamp at time zone 'Africa/Casablanca') and created_at<((${date}::date+1)::timestamp at time zone 'Africa/Casablanca')) as refunded,
    (select coalesce(sum(s.credit_amount),0) from bouzid.shop_return_records s join bouzid.returns r on r.id=s.return_id where r.created_at>=(${date}::date::timestamp at time zone 'Africa/Casablanca') and r.created_at<((${date}::date+1)::timestamp at time zone 'Africa/Casablanca')) as credited`;
   const sales=await db`select o.id,o.order_number,o.total,o.discount,o.created_at,d.customer_name,d.customer_phone,d.note,p.paid,p.owed,p.net,p.credited,p.refunded,p.refund_due,o.order_status,o.fulfillment_status,
    (select jsonb_agg(jsonb_build_object('name',i.product_name_snapshot,'variant',i.variant_snapshot,'quantity',i.quantity,'unitPrice',i.unit_price)) from bouzid.order_items i where i.order_id=o.id) items
    from bouzid.shop_sale_details d join bouzid.orders o on o.id=d.order_id join bouzid.shop_sale_positions p on p.order_id=o.id
    where o.created_at>=(${date}::date::timestamp at time zone 'Africa/Casablanca') and o.created_at<((${date}::date+1)::timestamp at time zone 'Africa/Casablanca') order by o.created_at desc limit 200`;
   res.json({date,summary,sales});
  }catch(e){error(res,e);}
 });
}
