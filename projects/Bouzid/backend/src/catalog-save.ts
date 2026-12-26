import crypto from 'node:crypto';
import { currentCatalogRevision } from './catalog-revision.js';
export async function saveCatalogProduct(tx:any,actor:{id:string},x:any,id?:string){
        // Include actor + target in payload because the existing receipt helper compares payload, not actor.
        const payload = JSON.stringify({ ...x, actor: actor.id, productId: id || null });
        const [receipt] = await tx`select bouzid.begin_command(${x.commandId}::uuid,'catalog.save',${payload}::jsonb,${actor.id}::uuid) as result`;
        if (receipt.result) return receipt.result;
        if (id) {
          const [p] = await tx`select id from bouzid.products where id=${id}::uuid for update`;
          if (!p) throw new Error('Product not found');
          if (x.expectedRevision && x.expectedRevision !== await currentCatalogRevision(tx,id)) {
            throw Object.assign(new Error('This product changed on another device. Review the current product before saving your draft.'), {status:409});
          }
        }
        let [cat] = await tx`select id from bouzid.categories where code=${x.categoryCode}`;
        if (!cat) {
          [cat] = await tx`insert into bouzid.categories(code,status) values(${x.categoryCode},'active') on conflict(code) do update set code=excluded.code returning id`;
          await tx`insert into bouzid.category_translations(category_id,locale,name) values(${cat.id},'ar',${x.categoryAr}),(${cat.id},'en',${x.categoryEn})`;
        } else {
          // Preserve shared category names; add missing English without overwriting existing labels.
          await tx`insert into bouzid.category_translations(category_id,locale,name) values(${cat.id},'ar',${x.categoryAr}),(${cat.id},'en',${x.categoryEn}) on conflict(category_id,locale) do nothing`;
        }
        let [brand] = await tx`select id from bouzid.brands where name=${x.brand}`;
        if (!brand) [brand] = await tx`insert into bouzid.brands(name) values(${x.brand}) returning id`;
        let productId = id;
        if (id) await tx`update bouzid.products set sku=${x.sku},category_id=${cat.id},brand_id=${brand.id},status=${x.status} where id=${id}::uuid`;
        else {
          const [p] = await tx`insert into bouzid.products(sku,category_id,brand_id,status) values(${x.sku},${cat.id},${brand.id},${x.status}) returning id`;
          productId = p.id;
        }
        await tx`insert into bouzid.product_translations(product_id,locale,name,description)
          values(${productId}::uuid,'ar',${x.nameAr},${x.descriptionAr}),(${productId}::uuid,'en',${x.nameEn},${x.descriptionEn})
          on conflict(product_id,locale) do update set name=excluded.name,description=excluded.description`;
        const existing = await tx`select id from bouzid.product_variants where product_id=${productId}::uuid`;
        if (existing.some((v: any) => !x.variants.some((n:any) => n.id === v.id))) throw new Error('Keep existing variants and archive them instead of deleting stock history');
        const variantIds: string[] = [];
        for (const v of x.variants) {
          let variantId = v.id;
          if (v.id) {
            const [updated] = await tx`update bouzid.product_variants set color=${v.color},size_label=${v.size},size_system=${v.sizeSystem},current_cost=${v.cost},selling_price=${v.price},status=${v.status}
              where id=${v.id}::uuid and product_id=${productId}::uuid returning id`;
            if (!updated) throw new Error('Variant does not belong to this product');
          } else {
            const [created] = await tx`insert into bouzid.product_variants(product_id,color,size_label,size_system,current_cost,selling_price,status)
              values(${productId}::uuid,${v.color},${v.size},${v.sizeSystem},${v.cost},${v.price},${v.status}) returning id`;
            variantId = created.id;
          }
          variantIds.push(variantId!);
          if (v.stock) {
            const [owner] = await tx`select id from bouzid.stock_owners where name='Bouzid Family Shop'`;
            const [loc] = await tx`select id from bouzid.stock_locations where name='Main Shop' and status='active'`;
            if (!owner || !loc) throw new Error('Initial stock owner / location is missing');
            await tx`select bouzid.receive_stock(${crypto.randomUUID()}::uuid,${variantId}::uuid,${owner.id}::uuid,${loc.id}::uuid,${v.stock},${v.cost},${actor.id}::uuid,'initial product entry')`;
          }
        }
        const output = { productId, sku: x.sku, variantIds };
        await tx`select bouzid.finish_command(${x.commandId}::uuid,${JSON.stringify(output)}::jsonb)`;
        return output;
}
