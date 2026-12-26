import express from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';

export function installStockReceipts(app: express.Express, db: any, permission: any) {
  app.post('/api/stock/receipts', permission('inventory.write'), async (req,res) => {
    try {
      const actor = req.actor!;
      if (!actor.scopes.includes('shop')) return res.status(403).json({error:'Shop stock receipts are not permitted'});
      const x = z.object({commandId:z.string().uuid(),variantId:z.string().uuid(),quantity:z.number().int().positive().max(1000000),reason:z.string().trim().min(1).max(500)}).parse(req.body);
      const result = await db.begin(async (tx:any) => {
        const payload=JSON.stringify({...x,actor:actor.id});
        const [receipt]=await tx`select bouzid.begin_command(${x.commandId}::uuid,'stock.receipt',${payload}::jsonb,${actor.id}::uuid) as result`;
        if(receipt.result) return receipt.result;
        // Use the same lock order as catalog saves. Receive without changing current cost.
        const [p]=await tx`select p.id,p.status from bouzid.products p join bouzid.product_variants v on v.product_id=p.id where v.id=${x.variantId}::uuid for update of p`;
        const [v]=await tx`select id,status from bouzid.product_variants where id=${x.variantId}::uuid for update`;
        if(!p||!v||p.status==='archived'||v.status==='archived') throw new Error('This variant is unavailable for stock receipts');
        const [owner]=await tx`select id from bouzid.stock_owners where name='Bouzid Family Shop'`;
        const [location]=await tx`select id from bouzid.stock_locations where name='Main Shop' and status='active'`;
        if(!owner||!location) throw new Error('Main Shop stock configuration is missing');
        const [received]=await tx`select bouzid.receive_stock(${crypto.randomUUID()}::uuid,${x.variantId}::uuid,${owner.id}::uuid,${location.id}::uuid,${x.quantity},${null}::numeric,${actor.id}::uuid,${x.reason}) as result`;
        await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(received.result)}::jsonb)`;
        return received.result;
      });
      res.status(201).json(result);
    } catch(e:any) {res.status(400).json({error:e instanceof z.ZodError?'Enter a positive whole quantity and a reason.':e.code?'Stock receipt failed; retry after checking the product.':e.message});}
  });
}
