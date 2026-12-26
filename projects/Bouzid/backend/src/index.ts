import 'dotenv/config';
import {installStorefront} from './storefront.js';
import {installOnlineOrders} from './online-orders.js';
import {startHoldSweeper} from './order-holds.js';
import express from 'express';
import cors from 'cors';
import { installHostedFrontend } from './hosted-frontend.js';
import postgres from 'postgres';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import crypto from 'node:crypto';
import { installCatalog } from './catalog.js';
import { installStockReceipts } from './stock-receipts.js';
import { installWorkerWorkspace } from './worker-workspace.js';
import { businessScopes, BusinessScope, actorPermissions } from './access.js';
import { installScopedOperations } from './scoped-operations.js';
import { installUsers, claimApprovedAccount } from './users.js';
import {installShopReturns} from './shop-returns.js';
import { installShopSales } from './shop-sales.js';

const PORT = Number(process.env.PORT || 8787);
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY!;
const DATABASE_URL = process.env.DATABASE_URL!;
if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !DATABASE_URL) {
  throw new Error('Missing required environment variables');
}

const db = postgres(DATABASE_URL, { ssl: 'require', max: 10 });
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const app = express();
if (process.env.NODE_ENV !== 'production') app.use(cors({ origin: true, credentials: false }));
app.disable('x-powered-by');
app.set('trust proxy', 1); // Render terminates HTTPS at its reverse proxy.
app.use(express.json({ limit: '2mb' }));

app.get('/health', (_req, res) => res.json({ ok: true, service: 'bouzid-backend' }));

type Actor = { id: string; auth_user_id: string; display_name: string; permissions: Set<string>; roles: string[]; scopes: BusinessScope[] };
declare global { namespace Express { interface Request { actor?: Actor } } }

async function auth(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: 'Invalid session' });
    await claimApprovedAccount(db, data.user);

    const rows = await db`
      select au.id, au.auth_user_id, au.display_name,
             coalesce(array_agg(distinct r.code) filter (where r.code is not null), '{}') as roles,
             coalesce(array_agg(distinct p.code) filter (where p.code is not null), '{}') as permissions
      from bouzid.app_users au
      left join bouzid.user_roles ur on ur.user_id = au.id
      left join bouzid.roles r on r.id = ur.role_id
      left join bouzid.role_permissions rp on rp.role_id = ur.role_id
      left join bouzid.permissions p on p.id = rp.permission_id
      where au.auth_user_id = ${data.user.id}::uuid and au.status = 'active'
      group by au.id
    `;
    if (!rows.length) return res.status(403).json({ error: 'User is not activated in Bouzid yet' });
    const r = rows[0] as any;
    req.actor = { id: r.id, auth_user_id: r.auth_user_id, display_name: r.display_name, permissions: actorPermissions(r.roles,r.permissions), roles: r.roles, scopes: businessScopes(r.roles) };
    next();
  } catch (e: any) {
    res.status(500).json({ error: e.message || 'Authentication failed' });
  }
}

function requirePermission(permission: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.actor?.permissions.has(permission)) return res.status(403).json({ error: `Missing permission: ${permission}` });
    next();
  };
}

installStorefront(app, db, SUPABASE_URL);
app.use('/api', auth);
app.get('/api/me', (req, res) => res.json({ id: req.actor!.id, name: req.actor!.display_name, permissions: [...req.actor!.permissions], roles: req.actor!.roles, scopes: req.actor!.scopes }));
installStockReceipts(app,db,requirePermission);
installWorkerWorkspace(app,db,requirePermission,SUPABASE_URL);

app.get('/api/products', requirePermission('catalog.read'), async (_req, res) => {
  const rows = await db`
    select p.id, p.sku, p.status,
           coalesce(ar.name, en.name, p.sku) as name,
           c.code as category,
           v.id as variant_id, v.color, v.size_label, v.size_system, v.current_cost, v.selling_price,
           coalesce(sum(ib.saleable_on_hand),0)::int as on_hand,
           coalesce(sum(ib.reserved_quantity),0)::int as reserved,
           coalesce(sum(ib.allocated_quantity),0)::int as allocated
    from bouzid.products p
    left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
    left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
    left join bouzid.categories c on c.id=p.category_id
    left join bouzid.product_variants v on v.product_id=p.id
    left join bouzid.inventory_balances ib on ib.variant_id=v.id
    where p.status='active' and v.status='active'
    group by p.id,p.sku,p.status,ar.name,en.name,c.code,v.id,v.color,v.size_label,v.size_system,v.current_cost,v.selling_price
    order by p.created_at desc, v.size_label
  `;
  res.json(rows);
});

app.post('/api/stock/shop-sale', requirePermission('inventory.write'), async (req, res) => {
  try {
    if (!req.actor!.scopes.includes('shop')) return res.status(403).json({ error: 'Shop operations are not permitted' });
    const x = z.object({ inventoryBalanceId: z.string().uuid(), quantity: z.number().int().positive(), reason: z.string().optional() }).parse(req.body);
    const [r] = await db`select bouzid.complete_shop_sale(${crypto.randomUUID()}::uuid,${x.inventoryBalanceId}::uuid,${x.quantity},${req.actor!.id}::uuid,${x.reason || 'physical shop sale'}) as result`;
    res.json(r.result);
  } catch (e: any) { res.status(400).json({ error: e?.issues || e.message }); }
});

const quickOrder = z.object({
  customerName: z.string().min(1), phone: z.string().min(4), city: z.string().min(1), address: z.string().min(1),
  channel: z.enum(['instagram','facebook','whatsapp','jumia','shop','other']), variantId: z.string().uuid(), quantity: z.number().int().positive(), deliveryCharge: z.number().nonnegative().default(0)
});

app.post('/api/orders/quick', requirePermission('orders.write'), async (req, res) => {
  try {
    const x = quickOrder.parse(req.body); const actor = req.actor!;
    if (!actor.scopes.includes('online')) return res.status(403).json({ error: 'Online operations are not permitted' });
    if (x.channel === 'shop') return res.status(400).json({ error: 'Use the physical shop sale workflow' });
    const result = await db.begin(async tx => {
      const [v] = await tx`
        select v.id,v.selling_price,v.current_cost,v.color,v.size_label,p.sku,
               coalesce(ar.name,en.name,p.sku) as product_name
        from bouzid.product_variants v join bouzid.products p on p.id=v.product_id
        left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
        left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
        where v.id=${x.variantId}::uuid and v.status='active' and p.status='active'
      `;
      if (!v) throw new Error('Variant not found');
      const [cust] = await tx`insert into bouzid.customers(name,phone,preferred_language) values(${x.customerName},${x.phone},'ar') returning id`;
      await tx`insert into bouzid.customer_addresses(customer_id,city,address_text) values(${cust.id},${x.city},${x.address})`;
      const [channel] = await tx`select id from bouzid.sales_channels where code=${x.channel}`;
      const subtotal = Number(v.selling_price) * x.quantity; const total = subtotal + x.deliveryCharge;
      const orderNumber = 'BZ-' + Date.now().toString();
      const [order] = await tx`insert into bouzid.orders(order_number,customer_id,sales_channel_id,created_by,order_status,payment_status,subtotal,delivery_charge,total) values(${orderNumber},${cust.id},${channel.id},${actor.id},'confirmed','cod_pending',${subtotal},${x.deliveryCharge},${total}) returning id,order_number`;
      await tx`insert into bouzid.order_items(order_id,variant_id,quantity,unit_price,unit_cost_snapshot,product_name_snapshot,variant_snapshot) values(${order.id},${v.id},${x.quantity},${v.selling_price},${v.current_cost},${v.product_name},${`${v.color} / ${v.size_label}`})`;
      const [bal] = await tx`
        select ib.id from bouzid.inventory_balances ib
        join bouzid.stock_locations sl on sl.id=ib.location_id
        where ib.variant_id=${v.id} and sl.name in ('Main Shop','Online Allocation')
          and (ib.saleable_on_hand-ib.reserved_quantity-ib.allocated_quantity) >= ${x.quantity}
        order by case when sl.name='Online Allocation' then 0 else 1 end limit 1
      `;
      if (!bal) throw new Error('Insufficient stock');
      const [reserved] = await tx`select bouzid.reserve_stock(${crypto.randomUUID()}::uuid,${bal.id}::uuid,${order.id}::uuid,${x.quantity},${actor.id}::uuid,null) as result`;
      return { orderId: order.id, orderNumber: order.order_number, reservation: reserved.result };
    });
    res.status(201).json(result);
  } catch (e: any) { res.status(400).json({ error: e?.issues || e.message }); }
});

installScopedOperations(app, db, requirePermission);
installOnlineOrders(app, db, requirePermission);
installUsers(app, db, requirePermission);
installShopSales(app, db, requirePermission);
installShopReturns(app, db, requirePermission);

installCatalog(app, db, requirePermission, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

if (process.env.NODE_ENV === 'production') installHostedFrontend(app, undefined, { supabaseUrl: SUPABASE_URL });

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(err.status === 413 ? 413 : 500).json({ error: err.status === 413 ? 'Image exceeds 10 MB limit' : 'Request failed' });
});

app.listen(PORT, '0.0.0.0', () => { console.log(`Bouzid backend listening on http://localhost:${PORT}`); startHoldSweeper(db); });
