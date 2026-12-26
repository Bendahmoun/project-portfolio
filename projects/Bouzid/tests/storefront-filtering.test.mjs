import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesCatalogFilters, matchingVariants, matchingPrice, sizeKey} from '../app/src/storefront-filtering.ts';
const variant=(id,color,size,price,maxQuantity,sizeSystem='EU')=>({id,color,size,price,maxQuantity,sizeSystem});
const product={sku:'BZ-104',name_ar:'حذاء أسود',name_en:'Classic leather shoe',brand:'Bouzid',variants:[
 variant('black-38','Black','38',200,0),variant('black-39','Black','39',250,2),variant('brown-38','Brown','38',300,3)
]};
test('a size available in another colour does not satisfy the selected pair',()=>{
 const size=sizeKey(product.variants[0]);
 assert.equal(matchesCatalogFilters(product,{size,color:'Black',availableOnly:true}),false);
 assert.equal(matchesCatalogFilters(product,{size,color:'Brown',availableOnly:true}),true);
});
test('price and availability must match the selected size and colour',()=>{
 assert.equal(matchesCatalogFilters(product,{color:'Black',maxPrice:220,availableOnly:true}),false);
 assert.equal(matchesCatalogFilters(product,{color:'Black',minPrice:220,maxPrice:260,availableOnly:true}),true);
 assert.equal(matchingPrice(product,{color:'Black',availableOnly:true}),250);
 assert.equal(matchingPrice(product,{color:'Brown'}),300);
});
test('size systems remain separate even when their numeric labels are identical',()=>{
 const p={...product,variants:[variant('eu9','Black','9',200,0),variant('us9','Black','9',250,1,'US')]};
 assert.equal(matchesCatalogFilters(p,{size:sizeKey(p.variants[0]),availableOnly:true}),false);
 assert.equal(matchesCatalogFilters(p,{size:sizeKey(p.variants[1]),availableOnly:true}),true);
});
test('unavailable models stay discoverable until the shopper requests available sizes only',()=>{
 const p={...product,variants:[product.variants[0]]};
 assert.equal(matchesCatalogFilters(p,{}),true);
 assert.equal(matchesCatalogFilters(p,{availableOnly:true}),false);
 assert.equal(matchingVariants(product,{size:sizeKey(product.variants[0])}).length,2);
});
test('search supports reference, model, Arabic diacritics and eligible sizes',()=>{
 assert.equal(matchesCatalogFilters(product,{query:'BZ-104 leather'}),true);
 assert.equal(matchesCatalogFilters(product,{query:'حِذاء أَسود'}),true);
 assert.equal(matchesCatalogFilters(product,{query:'38',color:'Black',availableOnly:true}),false);
 assert.equal(matchesCatalogFilters(product,{query:'38',color:'Brown',availableOnly:true}),true);
 assert.equal(matchesCatalogFilters(product,{query:'Black 38',availableOnly:true}),false);
 assert.equal(matchesCatalogFilters(product,{query:'Brown 38',availableOnly:true}),true);
});
