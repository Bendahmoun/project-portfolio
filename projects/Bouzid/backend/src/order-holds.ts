import crypto from 'node:crypto';

/** How long a website order holds its pairs while the shop contacts the customer. */
export const HOLD_HOURS = 48;

export type HoldItem = { variant_id: string; quantity: number };
const shortage = () => Object.assign(new Error('A selected size is no longer available in that quantity. Please refresh the collection.'), { status: 409 });

/**
 * Reserves `quantity` of each variant for the order across the sellable balances.
 * Balances are locked first, so two customers can never hold the same last pair.
 * Must run inside a transaction. All or nothing: a shortage throws and rolls back.
 */
export async function holdStock(tx: any, orderId: string, items: HoldItem[], actorId: string | null, expiresAt: Date | null) {
  for (const item of [...items].sort((a, b) => a.variant_id.localeCompare(b.variant_id))) {
    let remaining = Number(item.quantity);
    if (remaining <= 0) continue;
    const balances = await tx`select ib.id, ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity as available
      from bouzid.inventory_balances ib join bouzid.stock_locations sl on sl.id=ib.location_id
      where ib.variant_id=${item.variant_id}::uuid and sl.status='active' and sl.name in ('Main Shop','Online Allocation')
      order by ib.id for update of ib`;
    for (const b of balances) {
      const qty = Math.min(remaining, Math.max(0, Number(b.available)));
      if (!qty) continue;
      await tx`select bouzid.reserve_stock(${crypto.randomUUID()}::uuid,${b.id}::uuid,${orderId}::uuid,${qty},${actorId}::uuid,${expiresAt})`;
      remaining -= qty;
      if (!remaining) break;
    }
    if (remaining) throw shortage();
  }
}

/** Items of an order that are not yet covered by active reservations. */
export async function uncoveredItems(tx: any, orderId: string): Promise<HoldItem[]> {
  const rows = await tx`select i.variant_id, i.quantity - coalesce(r.quantity,0) as missing
    from (select variant_id,sum(quantity)::int as quantity from bouzid.order_items where order_id=${orderId}::uuid group by variant_id) i
    left join (select variant_id,sum(quantity)::int as quantity from bouzid.stock_reservations where order_id=${orderId}::uuid and status='active' group by variant_id) r
    using (variant_id) order by i.variant_id`;
  return rows.filter((r: any) => Number(r.missing) > 0).map((r: any) => ({ variant_id: r.variant_id, quantity: Number(r.missing) }));
}

/**
 * Gives back the pairs of website orders nobody confirmed in time.
 * The order stays "new": confirming it later reserves again if stock is still there.
 */
export async function releaseExpiredHolds(db: any, limit = 50) {
  const due = await db`select distinct r.order_id from bouzid.stock_reservations r join bouzid.orders o on o.id=r.order_id
    where o.order_status='new' and r.status='active' and r.expires_at is not null and r.expires_at<now() limit ${limit}`;
  let released = 0;
  for (const { order_id } of due) {
    released += await db.begin(async (tx: any) => {
      const [o] = await tx`select id,order_status from bouzid.orders where id=${order_id}::uuid for update skip locked`;
      if (!o || o.order_status !== 'new') return 0;
      const rows = await tx`select id from bouzid.stock_reservations where order_id=${order_id}::uuid and status='active'
        and expires_at is not null and expires_at<now() order by inventory_balance_id,id for update`;
      for (const r of rows) {
        await tx`select bouzid.release_reservation(${crypto.randomUUID()}::uuid,${r.id}::uuid,${null}::uuid,${`Not confirmed within ${HOLD_HOURS} hours`})`;
        await tx`update bouzid.stock_reservations set status='expired' where id=${r.id}::uuid`;
      }
      if (rows.length) await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload)
        values(${null}::uuid,'order.hold_expired','order',${order_id}::uuid,${JSON.stringify({ reservations: rows.length, hours: HOLD_HOURS })}::jsonb)`;
      return rows.length;
    });
  }
  return released;
}

/** Runs the expiry now and every few minutes. Errors are logged, never thrown. */
export function startHoldSweeper(db: any, everyMs = 5 * 60 * 1000) {
  const run = () => releaseExpiredHolds(db).then(n => { if (n) console.log(`Released ${n} expired website order hold(s)`); })
    .catch(() => console.error('Expired hold release failed; it will retry'));
  run();
  const timer = setInterval(run, everyMs);
  timer.unref?.();
  return timer;
}
