export type ShopVariant = {id:string; color:string; size:string; sizeSystem:string; price:number; maxQuantity:number};
export type CatalogFilters = {query?:string; size?:string; color?:string; availableOnly?:boolean; minPrice?:number; maxPrice?:number};
type CatalogProduct = {sku:string; name_ar?:string; name_en?:string; brand?:string; category_ar?:string; category_en?:string; variants:ShopVariant[]};
export const sizeKey = (variant: Pick<ShopVariant,'size'|'sizeSystem'>) => JSON.stringify([variant.sizeSystem,variant.size]);
export const sizeLabel = (variant: Pick<ShopVariant,'size'|'sizeSystem'>) => [variant.sizeSystem,variant.size].filter(Boolean).join(' ');
const normalize = (value:string) => value.normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase().trim();

// Every constraint must match one variant, rather than another colour/size on the same model.
export function matchingVariants(product:Pick<CatalogProduct,'variants'>, filters:CatalogFilters={}) {
  return product.variants.filter(v => (!filters.size || sizeKey(v)===filters.size)
    && (!filters.color || v.color===filters.color)
    && (!filters.availableOnly || v.maxQuantity>0)
    && (filters.minPrice===undefined || v.price>=filters.minPrice)
    && (filters.maxPrice===undefined || v.price<=filters.maxPrice));
}
export function matchesCatalogFilters(product:CatalogProduct, filters:CatalogFilters) {
  const variants=matchingVariants(product,filters);
  if (!variants.length) return false;
  const modelText=[product.sku,product.name_ar,product.name_en,product.brand,product.category_ar,product.category_en].filter(Boolean).join(' ');
  const terms=normalize(filters.query||'').split(/\s+/).filter(Boolean);
  return variants.some(v=>{
    const text=normalize([modelText,v.color,v.sizeSystem,v.size].join(' '));
    return terms.every(term=>text.includes(term));
  });
}
export function matchingPrice(product:Pick<CatalogProduct,'variants'>, filters:CatalogFilters={}) {
  return Math.min(...matchingVariants(product,filters).map(v=>v.price));
}
