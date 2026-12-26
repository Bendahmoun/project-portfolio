import express from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { canAccessChannel } from './access.js';

export function installScopedOperations(app: express.Express, db: any, permission: any) {
  app.get('/api/dashboard', permission('reports.read'), async (req, res) => {
    const scopes = req.actor!.scopes;
    const [summary] = await db`
      select
        (select count(*)::int from bouzid.products where status <> 'archived') as products,
        (select count(*)::int from bouzid.product_variants where status <> 'archived') as variants,
        (select coalesce(sum(saleable_on_hand-reserved_quantity-allocated_quantity),0)::int from bouzid.inventory_balances) as available_units,
        (select count(*)::int from bouzid.orders o join bouzid.sales_channels sc on sc.id=o.sales_channel_id
          where o.order_status in ('new','confirmed')
          and ((sc.code='shop' and ${scopes.includes('shop')}) or (sc.code<>'shop' and ${scopes.includes('online')}))) as open_orders,
        (select coalesce(sum(case when sc.code='shop' then o.total-coalesce((select sum(s.credit_amount) from bouzid.shop_return_records s join bouzid.returns r on r.id=s.return_id where r.order_id=o.id),0) else o.total end),0)::numeric from bouzid.orders o join bouzid.sales_channels sc on sc.id=o.sales_channel_id
          where (o.fulfillment_status='delivered' or (sc.code='shop' and o.fulfillment_status in ('partially_returned','returned')))
          and ((sc.code='shop' and ${scopes.includes('shop')}) or (sc.code<>'shop' and ${scopes.includes('online')}))) as delivered_revenue
    `;
    res.json(summary);
  });

  app.get('/api/orders', permission('orders.read'), async (req, res) => {
    const scopes = req.actor!.scopes;
    const rows = await db`
      select o.id,o.order_number,o.order_status,o.payment_status,o.fulfillment_status,o.settlement_status,o.total,o.currency,o.created_at,
             coalesce(sd.customer_name,c.name) as customer_name,coalesce(sd.customer_phone,c.phone) as phone,sc.code as channel
      from bouzid.orders o left join bouzid.customers c on c.id=o.customer_id
      left join bouzid.shop_sale_details sd on sd.order_id=o.id
      join bouzid.sales_channels sc on sc.id=o.sales_channel_id
      where (sc.code='shop' and ${scopes.includes('shop')}) or (sc.code<>'shop' and ${scopes.includes('online')})
      order by o.created_at desc limit 200
    `;
    res.json(rows);
  });

  app.post('/api/orders/:id/complete-sale', permission('orders.write'), async (req, res) => {
    try {
      const orderId = z.string().uuid().parse(req.params.id);
      const result = await db.begin(async (tx: any) => {
        const [order] = await tx`
          select o.id,o.order_status,o.fulfillment_status,sc.code as channel from bouzid.orders o
          join bouzid.sales_channels sc on sc.id=o.sales_channel_id where o.id=${orderId}::uuid for update of o
        `;
        // Check scope before reading reservations or returning any order details.
        if (!order || !canAccessChannel(req.actor!.scopes, order.channel)) {
          throw Object.assign(new Error('Order not found'), { status: 404 });
        }
        if (order.channel === 'shop') throw new Error('Use the physical shop sale workflow');
        if (order.order_status === 'completed' && order.fulfillment_status === 'delivered') {
          return { orderId, status: 'delivered' }; // Safe retry after a lost response.
        }
        if (order.order_status !== 'confirmed') throw new Error('Order must be confirmed before completing a sale');
        const reservations = await tx`select id from bouzid.stock_reservations
          where order_id=${orderId}::uuid and status='active' order by inventory_balance_id,id for update`;
        if (!reservations.length) throw new Error('No active reservation');
        const [coverage] = await tx`
          select not exists (
            select 1 from
              (select variant_id,sum(quantity) as quantity from bouzid.order_items where order_id=${orderId}::uuid group by variant_id) items
            full join
              (select variant_id,sum(quantity) as quantity from bouzid.stock_reservations where order_id=${orderId}::uuid and status='active' group by variant_id) reserved
            using (variant_id)
            where coalesce(items.quantity,0) <> coalesce(reserved.quantity,0)
          ) as covered
        `;
        if (!coverage?.covered) throw new Error('Reservations do not cover every order item');
        for (const reservation of reservations) {
          await tx`select bouzid.complete_sale(${crypto.randomUUID()}::uuid,${reservation.id}::uuid,${req.actor!.id}::uuid)`;
        }
        await tx`update bouzid.orders set order_status='completed',fulfillment_status='delivered' where id=${orderId}::uuid`;
        return { orderId, status: 'delivered' };
      });
      res.json(result);
    } catch (e: any) { res.status(e.status || 400).json({ error: e instanceof z.ZodError ? 'Invalid order ID' : e.message }); }
  });
}
