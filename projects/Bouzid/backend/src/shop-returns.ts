import type express from 'express';import crypto from 'node:crypto';import {z} from 'zod';
const uuid=z.string().uuid().transform(s=>s.toLowerCase());
const method=z.enum(['cash','card','bank_transfer']);
const disposition=z.enum(['restock','damaged','quarantine']);
export const returnInput=z.object({commandId:uuid,kind:z.enum(['return','void']),reason:z.string().trim().min(3).max(500),refundNow:z.boolean(),method,
 items:z.array(z.object({orderItemId:uuid,quantity:z.number().int().min(1).max(10000),disposition})).min(1).max(50)
}).refine(x=>new Set(x.items.map(i=>i.orderItemId)).size===x.items.length,'Combine repeated return lines');
const refundInput=z.object({commandId:uuid,amount:z.number().finite().positive().max(9999999999.99).refine(n=>Math.abs(n*100-Math.round(n*100))<0.0001).transform(n=>Math.round(n*100)/100),method});
const inspectInput=z.object({commandId:uuid,disposition:z.enum(['restock','damaged'])});
const cents=(n:any)=>Math.round(Number(n)*100);
const bad=(message:string,status=400)=>Object.assign(new Error(message),{status});
function fail(res:express.Response,e:any){const status=e instanceof z.ZodError?400:e.status||(['P0001','23514','23503','22003','22P02'].includes(e.code)?400:503);res.status(status).json({error:e instanceof z.ZodError?e.issues.map(i=>i.message).join('; '):status===503?'Could not confirm the operation. Retry the same request.':e.message});}
// Largest-remainder allocation makes every cent of a receipt discount deterministic.
export function allocateNet(items:any[],subtotal:number,total:number){
 const gross=items.map(i=>BigInt(cents(i.unit_price))*BigInt(i.quantity));const sum=gross.reduce((s,n)=>s+n,0n);
 if(sum!==BigInt(subtotal)||total<0||total>subtotal)throw bad('Receipt totals are inconsistent');
 const result=new Map<string,number>();if(sum===0n){items.forEach(i=>result.set(i.id,0));return result;}
 const rows=items.map((i,n)=>({id:i.id,cents:Number(BigInt(total)*gross[n]/sum),remainder:BigInt(total)*gross[n]%sum}));
 let remaining=total-rows.reduce((s,r)=>s+r.cents,0);rows.sort((a,b)=>a.remainder===b.remainder?a.id.localeCompare(b.id):a.remainder>b.remainder?-1:1);
 for(const r of rows){if(remaining>0){r.cents++;remaining--;}result.set(r.id,r.cents);}return result;
}
export function creditFor(lineCents:number,sold:number,already:number,quantity:number){if(quantity<=0||already+quantity>sold)throw bad('Return quantity exceeds remaining sold quantity');return Number(BigInt(lineCents)*BigInt(already+quantity)/BigInt(sold)-BigInt(lineCents)*BigInt(already)/BigInt(sold));}
export async function shopPosition(tx:any,id:string,total:number){
 const [p]=await tx`select coalesce((select sum(amount) from bouzid.shop_payments where order_id=${id}::uuid),0) paid,
 coalesce((select sum(amount) from bouzid.shop_refunds where order_id=${id}::uuid),0) refunded,
 coalesce((select sum(s.credit_amount) from bouzid.shop_return_records s join bouzid.returns r on r.id=s.return_id where r.order_id=${id}::uuid),0) credited`;
 const net=total-cents(p.credited),cash=cents(p.paid)-cents(p.refunded);return {paid:cents(p.paid),refunded:cents(p.refunded),credited:cents(p.credited),net,cash,owed:Math.max(0,net-cash),refundDue:Math.max(0,cash-net)};
}
async function stockReturn(tx:any,balanceId:string,qty:number,condition:string,actor:string,returnId:string,orderId:string){
 if(condition==='quarantine')return;
 const [b]=await tx`select id,variant_id,owner_id,location_id from bouzid.inventory_balances where id=${balanceId}::uuid for update`;
 if(!b)throw bad('Original stock balance missing');
 if(condition==='restock')await tx`update bouzid.inventory_balances set saleable_on_hand=saleable_on_hand+${qty},updated_at=now() where id=${balanceId}::uuid`;
 else await tx`update bouzid.inventory_balances set damaged_quantity=damaged_quantity+${qty},updated_at=now() where id=${balanceId}::uuid`;
 await tx`insert into bouzid.stock_movements(variant_id,owner_id,location_id,movement_type,quantity_change,related_order_id,related_return_id,reason,created_by)
 values(${b.variant_id}::uuid,${b.owner_id}::uuid,${b.location_id}::uuid,${condition==='restock'?'return':'damage'},${qty},${orderId}::uuid,${returnId}::uuid,${'Shop return: '+condition},${actor}::uuid)`;
}
async function paymentStatus(tx:any,id:string,position:any){const status=position.owed>0?'unpaid':position.refunded>0?(position.net===0?'refunded':'partially_refunded'):'paid';await tx`update bouzid.orders set payment_status=${status},updated_at=now() where id=${id}::uuid`;}
export async function recordReturn(db:any,actor:string,id:string,x:z.infer<typeof returnInput>){return db.begin(async(tx:any)=>{
 const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'shop.return',${JSON.stringify({...x,actor,orderId:id})}::jsonb,${actor}::uuid) result`;if(receipt.result)return receipt.result;
 const [sale]=await tx`select o.id,o.total,o.subtotal,o.order_status from bouzid.orders o join bouzid.shop_sale_details d on d.order_id=o.id join bouzid.sales_channels sc on sc.id=o.sales_channel_id where o.id=${id}::uuid and sc.code='shop' for update of o`;
 if(!sale)throw bad('Shop sale not found',404);if(sale.order_status!=='completed')throw bad('This sale has already been cancelled');
 const rows=await tx`select i.*,s.inventory_balance_id,coalesce((select sum(ri.quantity) from bouzid.return_items ri join bouzid.shop_return_lines l on l.return_item_id=ri.id where ri.order_item_id=i.id),0)::int returned from bouzid.order_items i left join bouzid.shop_sale_stock s on s.order_item_id=i.id where i.order_id=${id}::uuid order by i.id`;
 const allocation=allocateNet(rows,cents(sale.subtotal),cents(sale.total));let credit=0;
 if(x.kind==='void'&&(rows.some((i:any)=>i.returned>0)||x.items.length!==rows.length||x.items.some(i=>i.disposition!=='restock'||i.quantity!==rows.find((r:any)=>r.id===i.orderItemId)?.quantity)))throw bad('To reverse a mistaken sale, select every sold pair as saleable; prior returns must be handled separately');
 const selected=x.items.map(i=>{const r=rows.find((r:any)=>r.id===i.orderItemId);if(!r||!r.inventory_balance_id)throw bad('Original sale stock could not be identified');const amount=creditFor(allocation.get(r.id)!,r.quantity,r.returned,i.quantity);credit+=amount;return {...i,balance:r.inventory_balance_id,credit:amount};});
 const position=await shopPosition(tx,id,cents(sale.total));if(credit>position.net)throw bad('Return credit exceeds remaining sale value');
 const refundDue=Math.max(0,position.cash-(position.net-credit)),refund=x.refundNow||x.kind==='void'?refundDue:0;
 const returnId=crypto.randomUUID();await tx`insert into bouzid.returns(id,order_id,status,reason,received_at) values(${returnId}::uuid,${id}::uuid,${selected.some(i=>i.disposition==='quarantine')?'inspecting':'completed'},${x.reason},now())`;
 await tx`insert into bouzid.shop_return_records(return_id,credit_amount,kind,created_by) values(${returnId}::uuid,${credit/100},${x.kind},${actor}::uuid)`;
 for(const i of selected.sort((a,b)=>a.balance.localeCompare(b.balance)||a.orderItemId.localeCompare(b.orderItemId))){
 const [ri]=await tx`insert into bouzid.return_items(return_id,order_item_id,quantity,inspection_status,disposition,inspected_by,inspected_at) values(${returnId}::uuid,${i.orderItemId}::uuid,${i.quantity},${i.disposition==='quarantine'?'pending':'accepted'},${i.disposition},${i.disposition==='quarantine'?null:actor}::uuid,${i.disposition==='quarantine'?null:new Date().toISOString()}::timestamptz) returning id`;
 await tx`insert into bouzid.shop_return_lines(return_item_id,inventory_balance_id,credit_amount) values(${ri.id}::uuid,${i.balance}::uuid,${i.credit/100})`;
 await stockReturn(tx,i.balance,i.quantity,i.disposition,actor,returnId,id);
 }
 if(refund>0)await tx`insert into bouzid.shop_refunds(order_id,amount,method,created_by) values(${id}::uuid,${refund/100},${x.method},${actor}::uuid)`;
 const remaining=rows.reduce((s:number,r:any)=>s+r.quantity-r.returned-(selected.find(i=>i.orderItemId===r.id)?.quantity||0),0);
 await tx`update bouzid.orders set order_status=${x.kind==='void'?'cancelled':'completed'},fulfillment_status=${x.kind==='void'?'unfulfilled':remaining===0?'returned':'partially_returned'},updated_at=now() where id=${id}::uuid`;
 const next={...position,net:position.net-credit,cash:position.cash-refund,refunded:position.refunded+refund,owed:Math.max(0,position.net-credit-position.cash+refund)};await paymentStatus(tx,id,next);
 const result={returnId,orderId:id,credit:credit/100,refunded:refund/100,owed:next.owed/100,refundDue:Math.max(0,next.cash-next.net)/100};
 await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,${x.kind==='void'?'shop.sale.reversed':'shop.return.recorded'},'order',${id}::uuid,${JSON.stringify({...result,reason:x.reason})}::jsonb)`;
 await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(result)}::jsonb)`;return result;
});}
export function installShopReturns(app:express.Express,db:any,permission:any){
 const shop:express.RequestHandler=(req,res,next)=>req.actor!.scopes.includes('shop')?next():res.status(403).json({error:'Physical shop access required'});
 app.get('/api/shop/sales/:id/returns',permission('returns.read'),shop,async(req,res)=>{try{
 const id=uuid.parse(req.params.id);const [sale]=await db`select o.* from bouzid.orders o join bouzid.shop_sale_details d on d.order_id=o.id join bouzid.sales_channels sc on sc.id=o.sales_channel_id where o.id=${id}::uuid and sc.code='shop'`;if(!sale)throw bad('Shop sale not found',404);
 const items=await db`select i.*,s.inventory_balance_id,coalesce((select sum(ri.quantity) from bouzid.return_items ri join bouzid.shop_return_lines l on l.return_item_id=ri.id where ri.order_item_id=i.id),0)::int returned from bouzid.order_items i left join bouzid.shop_sale_stock s on s.order_item_id=i.id where i.order_id=${id}::uuid order by i.id`;
 const allocated=allocateNet(items,cents(sale.subtotal),cents(sale.total));const position=await shopPosition(db,id,cents(sale.total));
 const history=await db`select r.id,r.reason,r.status,r.created_at,s.kind,s.credit_amount,(select jsonb_agg(jsonb_build_object('id',ri.id,'name',i.product_name_snapshot,'variant',i.variant_snapshot,'quantity',ri.quantity,'disposition',ri.disposition,'inspection',ri.inspection_status)) from bouzid.return_items ri join bouzid.order_items i on i.id=ri.order_item_id where ri.return_id=r.id) items from bouzid.returns r join bouzid.shop_return_records s on s.return_id=r.id where r.order_id=${id}::uuid order by r.created_at desc`;
 res.json({sale,position:Object.fromEntries(Object.entries(position).map(([k,v])=>[k,Number(v)/100])),items:items.map((i:any)=>({...i,net_line_cents:allocated.get(i.id)})),history});
 }catch(e){fail(res,e);}});
 app.post('/api/shop/sales/:id/returns',permission('returns.write'),permission('inventory.write'),shop,async(req,res)=>{try{res.json(await recordReturn(db,req.actor!.id,uuid.parse(req.params.id),returnInput.parse(req.body)));}catch(e){fail(res,e);}});
 app.post('/api/shop/sales/:id/refunds',permission('returns.write'),shop,async(req,res)=>{try{
 const id=uuid.parse(req.params.id),x=refundInput.parse(req.body),actor=req.actor!.id;
 const result=await db.begin(async(tx:any)=>{const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'shop.refund',${JSON.stringify({...x,actor,orderId:id})}::jsonb,${actor}::uuid) result`;if(receipt.result)return receipt.result;
 const [sale]=await tx`select o.total from bouzid.orders o join bouzid.shop_sale_details d on d.order_id=o.id join bouzid.sales_channels sc on sc.id=o.sales_channel_id where o.id=${id}::uuid and sc.code='shop' for update of o`;if(!sale)throw bad('Shop sale not found',404);
 const p=await shopPosition(tx,id,cents(sale.total));if(cents(x.amount)>p.refundDue)throw bad('Refund exceeds money owed to customer');
 await tx`insert into bouzid.shop_refunds(order_id,amount,method,created_by) values(${id}::uuid,${x.amount},${x.method},${actor}::uuid)`;await paymentStatus(tx,id,{...p,refunded:p.refunded+cents(x.amount)});
 const r={orderId:id,refundDue:(p.refundDue-cents(x.amount))/100};await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,'shop.refund.recorded','order',${id}::uuid,${JSON.stringify(x)}::jsonb)`;await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(r)}::jsonb)`;return r;});res.json(result);
 }catch(e){fail(res,e);}});
 app.post('/api/shop/return-items/:id/inspect',permission('returns.write'),permission('inventory.write'),shop,async(req,res)=>{try{
 const id=uuid.parse(req.params.id),x=inspectInput.parse(req.body),actor=req.actor!.id;
 const result=await db.begin(async(tx:any)=>{const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'shop.return.inspect',${JSON.stringify({...x,actor,returnItemId:id})}::jsonb,${actor}::uuid) result`;if(receipt.result)return receipt.result;
 const locked=await tx`select o.id from bouzid.orders o join bouzid.returns r on r.order_id=o.id join bouzid.return_items ri on ri.return_id=r.id join bouzid.shop_sale_details d on d.order_id=o.id where ri.id=${id}::uuid for update of o`;if(!locked.length)throw bad('Shop return item not found',404);
 const [ri]=await tx`select ri.id,ri.return_id,ri.quantity,ri.inspection_status,l.inventory_balance_id,r.order_id from bouzid.return_items ri join bouzid.shop_return_lines l on l.return_item_id=ri.id join bouzid.returns r on r.id=ri.return_id join bouzid.orders o on o.id=r.order_id join bouzid.sales_channels sc on sc.id=o.sales_channel_id where ri.id=${id}::uuid and sc.code='shop' for update of ri`;if(!ri)throw bad('Shop return item not found',404);if(ri.inspection_status!=='pending')throw bad('This pair has already been inspected');
 await stockReturn(tx,ri.inventory_balance_id,ri.quantity,x.disposition,actor,ri.return_id,ri.order_id);
 await tx`update bouzid.return_items set inspection_status='accepted',disposition=${x.disposition},inspected_by=${actor}::uuid,inspected_at=now() where id=${id}::uuid`;
 await tx`update bouzid.returns set status='completed' where id=${ri.return_id}::uuid and not exists(select 1 from bouzid.return_items where return_id=${ri.return_id}::uuid and inspection_status='pending')`;
 const r={returnItemId:id,disposition:x.disposition};await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${actor}::uuid,'shop.return.inspected','return_item',${id}::uuid,${JSON.stringify(r)}::jsonb)`;await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(r)}::jsonb)`;return r;});res.json(result);
 }catch(e){fail(res,e);}});
}
