import crypto from 'node:crypto';

// Exclude inventory totals and photos: receipts are additive and photos have their own IDs.
export function catalogRevision(p: any): string {
  const fields = ['sku','status','category_code','category_ar','category_en','brand','name_ar','name_en','description_ar','description_en'];
  const data = fields.map(k => p[k] || '');
  const variants = [...p.variants].sort((a,b) => a.id.localeCompare(b.id)).map(v =>
    [v.id,v.color,v.size_label,v.size_system,Number(v.current_cost),Number(v.selling_price),v.status]);
  return crypto.createHash('sha256').update(JSON.stringify([data,variants])).digest('hex');
}

export async function currentCatalogRevision(tx: any, id: string): Promise<string> {
  const [p] = await tx`select p.sku,p.status,c.code as category_code,ca.name as category_ar,ce.name as category_en,b.name as brand,
    ar.name as name_ar,en.name as name_en,ar.description as description_ar,en.description as description_en
    from bouzid.products p left join bouzid.categories c on c.id=p.category_id
    left join bouzid.category_translations ca on ca.category_id=c.id and ca.locale='ar'
    left join bouzid.category_translations ce on ce.category_id=c.id and ce.locale='en'
    left join bouzid.brands b on b.id=p.brand_id
    left join bouzid.product_translations ar on ar.product_id=p.id and ar.locale='ar'
    left join bouzid.product_translations en on en.product_id=p.id and en.locale='en' where p.id=${id}::uuid`;
  const variants = await tx`select * from bouzid.product_variants where product_id=${id}::uuid`;
  return catalogRevision({...p,variants});
}
