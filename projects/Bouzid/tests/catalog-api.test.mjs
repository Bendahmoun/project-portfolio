import test from 'node:test';
import assert from 'node:assert/strict';
import express from '../backend/node_modules/express/index.js';
import { installCatalog } from '../backend/.test-build/catalog.js';

const body=()=>({commandId:'11111111-1111-4111-8111-111111111111',sku:'TEST',nameAr:'اختبار',nameEn:'Test',categoryCode:'TEST',categoryAr:'اختبار',categoryEn:'Test',brand:'Bouzid',status:'draft',variants:[{color:'Black',size:'40',cost:100,price:299,stock:2}]});
async function server(t,{replay,conflict}={}){
 const queries=[];
 const db=async (parts,...values)=>{const sql=parts.join('');queries.push(parts.join('?'));if(sql.includes('begin_command')&&(replay||conflict))return [{result:replay||null}];if(conflict&&sql.includes('for update'))return [{id:values[0]}];if(conflict&&sql.includes('left join bouzid.categories'))return [{sku:'Changed elsewhere'}];if(conflict&&sql.includes('select * from bouzid.product_variants'))return [];throw new Error('Unexpected database access')};
 db.begin=async fn=>fn(db);
 const app=express();app.use(express.json());app.use((req,_res,next)=>{const permissions=req.headers['x-permissions']?.split(',')||[];req.actor={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',permissions:new Set(permissions)};next()});
 const permission=code=>(req,res,next)=>req.actor.permissions.has(code)?next():res.status(403).json({error:'Forbidden'});
 installCatalog(app,db,permission,'https://synthetic.invalid','synthetic-key');
 const handle=app.listen(0,'127.0.0.1');await new Promise(resolve=>handle.once('listening',resolve));t.after(()=>new Promise(resolve=>handle.close(resolve)));
 const request=(path,payload,permissions='catalog.write,inventory.write',extra={})=>fetch(`http://127.0.0.1:${handle.address().port}${path}`,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer synthetic','X-Permissions':permissions,...extra.headers},body:payload===undefined?undefined:JSON.stringify(payload),...extra});
 return {queries,request};
}
test('catalog writes reject users without permission before database access',async t=>{const s=await server(t);const r=await s.request('/api/catalog/products',body(),'catalog.read');assert.equal(r.status,403);assert.equal(s.queries.length,0)});
test('initial stock also requires inventory.write',async t=>{const s=await server(t);const r=await s.request('/api/catalog/products',body(),'catalog.write');assert.equal(r.status,403);assert.equal(s.queries.length,0)});
test('invalid variant input rejects the complete request before any writes',async t=>{const s=await server(t);const b=body();b.variants.push({...b.variants[0],stock:-1});const r=await s.request('/api/catalog/products',b);assert.equal(r.status,400);assert.equal(s.queries.length,0)});
test('stock receipt cannot be supplied for existing variant',async t=>{const s=await server(t);const b=body();b.variants[0].id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';const r=await s.request('/api/catalog/products',b);assert.equal(r.status,400);assert.equal(s.queries.length,0)});
test('replayed product command returns saved IDs without entering creation or stock code',async t=>{const replay={productId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',sku:'TEST',variantIds:['dddddddd-dddd-4ddd-8ddd-dddddddddddd']};const s=await server(t,{replay});const r=await s.request('/api/catalog/products',body());assert.equal(r.status,201);assert.deepEqual(await r.json(),replay);assert.equal(s.queries.length,1)});
test('photo endpoint rejects invalid bytes without storage or database writes',async t=>{const s=await server(t);const r=await s.request('/api/catalog/products/cccccccc-cccc-4ccc-8ccc-cccccccccccc/media',undefined,'catalog.write',{headers:{'Content-Type':'image/png','Authorization':'Bearer synthetic','X-Permissions':'catalog.write','X-Image-Id':'dddddddd-dddd-4ddd-8ddd-dddddddddddd'},body:Buffer.from('not a PNG')});assert.equal(r.status,400);assert.equal(s.queries.length,0)});
test('offline stale revision returns a conflict before overwriting any product or stock',async t=>{const s=await server(t,{conflict:true});const b=body();b.expectedRevision='a'.repeat(64);b.variants[0].stock=0;const r=await s.request('/api/catalog/products/cccccccc-cccc-4ccc-8ccc-cccccccccccc',b,undefined,{method:'PUT'});assert.equal(r.status,409);assert.match((await r.json()).error,/changed on another device/);assert.equal(s.queries.some(q=>/^update|^insert|receive_stock/.test(q.trim())),false)});
test('already accepted offline edit replays successfully even if its old revision is stale',async t=>{const s=await server(t,{replay:{productId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',variantIds:[]}});const b=body();b.expectedRevision='a'.repeat(64);b.variants[0].stock=0;const r=await s.request('/api/catalog/products/cccccccc-cccc-4ccc-8ccc-cccccccccccc',b,undefined,{method:'PUT'});assert.equal(r.status,200);assert.equal(s.queries.length,1)});
