import express from 'express';
import { saveCatalogProduct } from './catalog-save.js';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { imageType, productInput } from './catalog-validation.js';
import { catalogRevision } from './catalog-revision.js';

export function installCatalog(app: express.Express, db: any, permission: any, url: string, key: string) {
  const uuid = (x: unknown) => z.string().uuid().parse(x);
  const storage = (req: express.Request) => createClient(url, key, {
    global: { headers: { Authorization: req.headers.authorization! } },
    auth: { persistSession: false, autoRefreshToken: false }
  }).storage.from('product-media');
  const mediaURL = (path: string) => `${url}/storage/v1/object/public/product-media/${path.split('/').map(encodeURIComponent).join('/')}`;
  function fail(res: express.Response, e: any) {
    const message = e instanceof z.ZodError ? e.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
      : e.code === '23505' ? 'This SKU or color / size already exists'
      : e.code ? 'Catalog operation failed; check the input and try again' : e.message || 'Catalog operation failed';
    res.status(e.status || 400).json({ error: message });
  }

  app.get('/api/catalog/options', permission('catalog.read'), async (_req, res) => {
    const categories = await db`select c.id,c.code,ar.name as name_ar,en.name as name_en from bouzid.categories c
      left join bouzid.category_translations ar on ar.category_id=c.id and ar.locale='ar'
      left join bouzid.category_translations en on en.category_id=c.id and en.locale='en' order by c.code`;
    const brands = await db`select id,name from bouzid.brands order by name`;
    res.json({ categories, brands });
  });
  app.get('/api/catalog/products', permission('catalog.read'), async (_req, res) => {
    // Independent aggregates prevent photo joins from multiplying inventory quantities.
    const products = await db`select p.id,p.sku,p.status,p.updated_at,c.code as category_code,
      ca.name as category_ar,ce.name as category_en,b.name as brand,
      ar.name as name_ar,en.name as name_en,ar.description as description_ar,en.description as description_en
      from bouzid.products p left join bouzid.categories c on c.id=p.category_id
      left join bouzid.category_translations ca on ca.category_id=c.id and ca.locale='ar'
      left join bouzid.category_translations ce on ce.category_id=c.id and ce.locale='en'
      left join bouzid.brands b on b.id=p.brand_id
      left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
      left join bouzid.product_translations en on en.product_id=p.id and en.locale='en'
      order by p.created_at desc`;
    const variants = await db`select v.*,coalesce(sum(ib.saleable_on_hand),0)::int as on_hand,
      coalesce(sum(ib.reserved_quantity),0)::int as reserved,coalesce(sum(ib.allocated_quantity),0)::int as allocated
      from bouzid.product_variants v left join bouzid.inventory_balances ib on ib.variant_id=v.id
      group by v.id order by v.color,v.size_label`;
    const media = await db`select * from bouzid.product_media where media_type='image' order by is_primary desc,sort_order,created_at`;
    res.json(products.map((p: any) => ({ ...p,
      revision: catalogRevision({...p, variants: variants.filter((v: any) => v.product_id === p.id)}),
      variants: variants.filter((v: any) => v.product_id === p.id).map((v: any) => ({ ...v, available: v.on_hand-v.reserved-v.allocated })),
      media: media.filter((m: any) => m.product_id === p.id).map((m: any) => ({ ...m, url: mediaURL(m.storage_key) }))
    })));
  });

  async function save(req: express.Request, res: express.Response) {
    try {
      const x = productInput.parse(req.body), actor = req.actor!;
      const id = req.params.id ? uuid(req.params.id) : undefined;
      if (!id && x.variants.some(v => v.id)) throw new Error('New products cannot use existing variants');
      if (x.variants.some(v => v.stock > 0) && !actor.permissions.has('inventory.write')) return res.status(403).json({ error: 'Missing permission: inventory.write' });
      const result = await db.begin(async (tx: any) => {
        return saveCatalogProduct(tx,actor,x,id);
      });
      res.status(id ? 200 : 201).json(result);
    } catch (e) { fail(res, e); }
  }
  app.post('/api/catalog/products', permission('catalog.write'), save);
  app.put('/api/catalog/products/:id', permission('catalog.write'), save);

  app.post('/api/catalog/products/:id/media', permission('catalog.write'), express.raw({ type: ['image/jpeg','image/png','image/webp'], limit: '10mb' }), async (req, res) => {
    let uploaded = false, path = '';
    const bucket = storage(req);
    try {
      const id = uuid(req.params.id), imageId = uuid(req.headers['x-image-id']);
      const type = imageType(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), req.headers['content-type'] || '');
      path = `products/${id}/${imageId}.${type.extension}`;
      const media = await db.begin(async (tx: any) => {
        const [product] = await tx`select id from bouzid.products where id=${id}::uuid for update`;
        if (!product) throw new Error('Product not found');
        const [prior] = await tx`select * from bouzid.product_media where id=${imageId}::uuid`;
        if (prior) {
          if (prior.product_id !== id || prior.storage_key !== path) throw new Error('Image ID is already used');
          return prior;
        }
        const [count] = await tx`select count(*)::int as n,coalesce(max(sort_order),-1)::int as last from bouzid.product_media where product_id=${id}::uuid and media_type='image'`;
        if (count.n >= 20) throw new Error('Maximum 20 images per product');
        const { error } = await bucket.upload(path, req.body, { contentType: type.mime, upsert: false });
        if (error) throw new Error('Photo upload failed. Check storage access and try again.');
        uploaded = true;
        const [m] = await tx`insert into bouzid.product_media(id,product_id,media_type,storage_key,sort_order,is_primary)
          values(${imageId}::uuid,${id}::uuid,'image',${path},${count.last+1},${count.n === 0}) returning *`;
        return m;
      });
      res.status(201).json({ ...media, url: mediaURL(media.storage_key) });
    } catch (e) {
      if (uploaded) {
        const { error } = await bucket.remove([path]);
        if (error) console.error('Photo rollback cleanup failed; inspect unreferenced storage objects');
      }
      fail(res, e);
    }
  });

  app.patch('/api/catalog/products/:id/media/:mediaId/primary', permission('catalog.write'), async (req, res) => {
    try {
      const id = uuid(req.params.id), mediaId = uuid(req.params.mediaId);
      await db.begin(async (tx: any) => {
        await tx`select id from bouzid.products where id=${id}::uuid for update`;
        const [m] = await tx`select id from bouzid.product_media where id=${mediaId}::uuid and product_id=${id}::uuid and media_type='image'`;
        if (!m) throw new Error('Image not found');
        await tx`update bouzid.product_media set is_primary=(id=${mediaId}::uuid) where product_id=${id}::uuid and media_type='image'`;
      });
      res.json({ ok: true });
    } catch (e) { fail(res,e); }
  });
  // Saves the photo order chosen in the editor. The main photo still shows first on the website.
  app.put('/api/catalog/products/:id/media-order', permission('catalog.write'), async (req, res) => {
    try {
      const id = uuid(req.params.id);
      const { ids } = z.object({ ids: z.array(z.string().uuid()).min(1).max(20) }).parse(req.body);
      if (new Set(ids).size !== ids.length) throw new Error('Duplicate photo in order');
      await db.begin(async (tx: any) => {
        const [p] = await tx`select id from bouzid.products where id=${id}::uuid for update`;
        if (!p) throw Object.assign(new Error('Product not found'), { status: 404 });
        const current = await tx`select id from bouzid.product_media where product_id=${id}::uuid and media_type='image'`;
        const known = new Set(current.map((m: any) => m.id));
        if (current.length !== ids.length || ids.some(m => !known.has(m)))
          throw Object.assign(new Error('Photos changed. Refresh the product and try again.'), { status: 409 });
        for (let i = 0; i < ids.length; i++)
          await tx`update bouzid.product_media set sort_order=${i} where id=${ids[i]}::uuid and product_id=${id}::uuid`;
      });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  // Real delete is only for mistakes: a product that never had stock, sales, orders or staff requests.
  // Anything with history must be archived so reports and sales records stay complete.
  app.delete('/api/catalog/products/:id', permission('catalog.write'), async (req, res) => {
    try {
      const id = uuid(req.params.id);
      const keys: string[] = await db.begin(async (tx: any) => {
        const [p] = await tx`select id,sku from bouzid.products where id=${id}::uuid for update`;
        if (!p) throw Object.assign(new Error('Product not found'), { status: 404 });
        await tx`select id from bouzid.product_variants where product_id=${id}::uuid for update`;
        const [u] = await tx`select
          exists(select 1 from bouzid.stock_movements m join bouzid.product_variants v on v.id=m.variant_id where v.product_id=${id}::uuid) as moved,
          exists(select 1 from bouzid.order_items i join bouzid.product_variants v on v.id=i.variant_id where v.product_id=${id}::uuid) as ordered,
          exists(select 1 from bouzid.stock_reservations r join bouzid.product_variants v on v.id=r.variant_id where v.product_id=${id}::uuid) as reserved,
          exists(select 1 from bouzid.inventory_balances b join bouzid.product_variants v on v.id=b.variant_id where v.product_id=${id}::uuid
            and (b.saleable_on_hand<>0 or b.reserved_quantity<>0 or b.allocated_quantity<>0 or b.damaged_quantity<>0)) as stocked,
          exists(select 1 from bouzid.worker_requests w where strpos(w.payload::text||coalesce(w.result::text,''), ${id}::text)>0
            or exists(select 1 from bouzid.product_variants v where v.product_id=${id}::uuid and strpos(w.payload::text||coalesce(w.result::text,''), v.id::text)>0)) as requested`;
        if (u.moved || u.ordered || u.reserved || u.stocked || u.requested)
          throw Object.assign(new Error('This product has stock, sales or staff request history, so it cannot be deleted. Archive it instead.'), { status: 409 });
        const media = await tx`select storage_key from bouzid.product_media where product_id=${id}::uuid`;
        await tx`delete from bouzid.inventory_balances where variant_id in (select id from bouzid.product_variants where product_id=${id}::uuid)`;
        await tx`delete from bouzid.products where id=${id}::uuid`;
        await tx`insert into bouzid.audit_events(actor_user_id,event_type,entity_type,entity_id,payload) values(${req.actor!.id}::uuid,'catalog.product.deleted','product',${id}::uuid,${JSON.stringify({ sku: p.sku })}::jsonb)`;
        return media.map((m: any) => m.storage_key);
      });
      if (keys.length) {
        const { error } = await storage(req).remove(keys);
        if (error) console.error('Deleted product photos could not be removed from storage; inspect unreferenced objects');
      }
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  app.delete('/api/catalog/products/:id/media/:mediaId', permission('catalog.write'), async (req, res) => {
    try {
      const id = uuid(req.params.id), mediaId = uuid(req.params.mediaId);
      await db.begin(async (tx: any) => {
        await tx`select id from bouzid.products where id=${id}::uuid for update`;
        const [m] = await tx`select * from bouzid.product_media where id=${mediaId}::uuid and product_id=${id}::uuid and media_type='image'`;
        if (!m) return;
        const { error } = await storage(req).remove([m.storage_key]);
        if (error) throw new Error('Photo removal failed; try again');
        await tx`delete from bouzid.product_media where id=${mediaId}::uuid`;
        if (m.is_primary) await tx`update bouzid.product_media set is_primary=true where id=(select id from bouzid.product_media where product_id=${id}::uuid and media_type='image' order by sort_order,created_at limit 1)`;
      });
      res.json({ ok: true });
    } catch (e) { fail(res,e); }
  });
}
