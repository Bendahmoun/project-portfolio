import test from 'node:test';
import assert from 'node:assert/strict';
import express from '../backend/node_modules/express/index.js';
import {installWorkerWorkspace,workerRequestInput,workerSaleInput,workerReviewInput,submitWorkerRequest,sellWorkerStock,reviewWorkerRequest,workerVisibleProduct} from '../backend/.test-build/worker-workspace.js';
import {actorPermissions,businessScopes} from '../backend/.test-build/access.js';
import {accountRole} from '../backend/.test-build/users.js';
const actor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',balance='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',variant='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const product=()=>({commandId:crypto.randomUUID(),kind:'product',product:{sku:'TEST-WORKER',nameAr:'حذاء',nameEn:'Shoe',categoryCode:'SHOES',categoryAr:'أحذية',categoryEn:'Shoes',brand:'Bouzid',variants:[{color:'Black',size:'40',sizeSystem:'EU',price:200,stock:3}]}});
function database({request,replay=null,access=true,available=5,failReceive=false}={}){
 const queries=[];let sold=0,received=0;
 const db=async(parts,...values)=>{const sql=parts.join('?');queries.push({sql,values});
  if(sql.includes('select au.id'))return access?[{id:actor}]:[];
  if(sql.includes('begin_command'))return [{result:replay}];
  if(sql.includes('select * from bouzid.worker_requests'))return request?[structuredClone(request)]:[];
  if(sql.includes('for update of ib'))return [{id:balance,available,selling_price:200}];
  if(sql.includes('complete_shop_sale')){sold+=values[2];return [{result:{quantity_sold:values[2]}}];}
  if(sql.includes('select p.id,p.status'))return [{id:'p',status:'active'}];
  if(sql.includes('select id,status from bouzid.product_variants'))return [{id:variant,status:'active'}];
  if(sql.includes('select v.id from bouzid.product_variants'))return [{id:variant}];
  if(sql.includes('select id from bouzid.categories'))return [{id:'cat'}];
  if(sql.includes('select id from bouzid.brands'))return [{id:'brand'}];
  if(sql.includes('insert into bouzid.products'))return [{id:crypto.randomUUID()}];
  if(sql.includes('select id from bouzid.product_variants'))return [];
  if(sql.includes('insert into bouzid.product_variants'))return [{id:crypto.randomUUID()}];
  if(sql.includes('stock_owners'))return [{id:'stock-owner'}];
  if(sql.includes('stock_locations'))return [{id:'shop'}];
  if(sql.includes('receive_stock')){if(failReceive)throw Object.assign(Error('Stock failure'),{code:'P0001'});received+=values[4];return [{result:{}}];}
  if(sql.includes('insert ')||sql.includes('update ')||sql.includes('finish_command'))return [];
  throw Error('Unexpected query: '+sql);
 };db.begin=async fn=>{const old={sold,received};try{return await fn(db);}catch(e){sold=old.sold;received=old.received;throw e;}};
 return {db,queries,sold:()=>sold,received:()=>received};
}
test('worker role has shop scope and cannot inherit cost or approval access from mixed roles',()=>{
 assert.equal(accountRole.parse('shop_worker'),'shop_worker');assert.deepEqual(businessScopes(['shop_worker','owner']),['shop']);
 assert.deepEqual([...actorPermissions(['shop_worker','owner'],['catalog.read','catalog.write','worker.read','worker.submit','worker.sell','worker.approve','users.manage'])],['worker.read','worker.submit','worker.sell']);
});
test('worker product input rejects injected cost, existing IDs, duplicate variants and negative stock',()=>{
 for(const change of [p=>p.product.variants[0].cost=10,p=>p.product.variants[0].id=variant,p=>p.product.variants.push({...p.product.variants[0]}),p=>p.product.variants[0].stock=-1]){const p=product();change(p);assert.throws(()=>workerRequestInput.parse(p));}
 assert.throws(()=>workerSaleInput.parse({commandId:crypto.randomUUID(),inventoryBalanceId:balance,quantity:0}));assert.throws(()=>workerReviewInput.parse({commandId:crypto.randomUUID(),decision:'approve',costs:[1.001]}));
});
test('worker response is an allow-list and excludes costs and supplier data',()=>{
 const r=workerVisibleProduct({product_id:'p',sku:'SHOE',selling_price:200,available:3,current_cost:50,cost:50,supplier_reference:'private',image_key:'products/p/a b.jpg'},'https://test.supabase.co');
 assert.equal(r.selling_price,200);assert.equal('current_cost' in r,false);assert.equal('cost' in r,false);assert.equal('supplier_reference' in r,false);assert.match(r.image_url,/a%20b.jpg$/);
});
test('new product submission writes a pending request without creating stock or products',async()=>{
 const f=database(),x=workerRequestInput.parse(product());assert.equal((await submitWorkerRequest(f.db,actor,x)).status,'pending');
 assert.equal(f.queries.some(q=>q.sql.includes('insert into bouzid.products')||q.sql.includes('receive_stock')),false);assert.equal(f.received(),0);
 assert.equal(f.queries.find(q=>q.sql.includes('worker_requests')).values[0],x.commandId);
});
test('submission and sale retries stop at the durable command receipt',async()=>{
 for(const op of ['submit','sale']){const f=database({replay:{ok:true}});const r=op==='submit'?await submitWorkerRequest(f.db,actor,workerRequestInput.parse(product())):await sellWorkerStock(f.db,actor,{commandId:crypto.randomUUID(),inventoryBalanceId:balance,quantity:2});assert.deepEqual(r,{ok:true});assert.equal(f.sold(),0);assert.equal(f.queries.length,2);assert.match(f.queries[1].values[1],/aaaaaaaa/);}
});
test('sold quantities lock shop stock, reject overselling and do not require approval',async()=>{
 const f=database();await sellWorkerStock(f.db,actor,{commandId:crypto.randomUUID(),inventoryBalanceId:balance,quantity:2});assert.equal(f.sold(),2);assert.match(f.queries[2].sql,/for update of ib/);assert.match(f.queries[2].sql,/location_type in/);assert.equal(f.queries.some(q=>q.sql.includes('worker_requests')),false);
 const low=database({available:1});await assert.rejects(sellWorkerStock(low.db,actor,{commandId:crypto.randomUUID(),inventoryBalanceId:balance,quantity:2}),/Not enough/);assert.equal(low.sold(),0);
});
test('revoked access prevents changes before command or stock writes',async()=>{
 for(const fn of [f=>submitWorkerRequest(f.db,actor,workerRequestInput.parse(product())),f=>sellWorkerStock(f.db,actor,{commandId:crypto.randomUUID(),inventoryBalanceId:balance,quantity:1}),f=>reviewWorkerRequest(f.db,actor,crypto.randomUUID(),{commandId:crypto.randomUUID(),decision:'reject',note:''})]){const f=database({access:false});await assert.rejects(fn(f),/access changed/);assert.equal(f.queries.length,1);}
});
test('owner approval requires every variant cost and creates product and stock atomically',async()=>{
 const x=workerRequestInput.parse(product()),request={id:x.commandId,kind:'product',payload:x,status:'pending'};
 const missing=database({request});await assert.rejects(reviewWorkerRequest(missing.db,actor,x.commandId,{commandId:crypto.randomUUID(),decision:'approve',costs:[],note:''}),/Enter the cost/);assert.equal(missing.received(),0);
 const f=database({request});const result=await reviewWorkerRequest(f.db,actor,x.commandId,{commandId:crypto.randomUUID(),decision:'approve',costs:[80],note:''});assert.equal(result.status,'approved');assert.ok(result.productId);assert.equal(f.received(),3);assert.match(f.queries.find(q=>q.sql.includes('select * from bouzid.worker_requests')).sql,/for update/);
 const receive=f.queries.find(q=>q.sql.includes('receive_stock'));assert.equal(receive.values[5],80);
});
test('stock request approval preserves existing cost and rejection changes no stock',async()=>{
 const x=workerRequestInput.parse({commandId:crypto.randomUUID(),kind:'receipt',variantId:variant,quantity:4,reason:'Delivery'});
 for(const decision of ['approve','reject']){const f=database({request:{id:x.commandId,payload:x,status:'pending'}});const r=await reviewWorkerRequest(f.db,actor,x.commandId,{commandId:crypto.randomUUID(),decision,note:'Checked'});assert.equal(r.status,decision==='approve'?'approved':'rejected');assert.equal(f.received(),decision==='approve'?4:0);if(decision==='approve')assert.equal(f.queries.find(q=>q.sql.includes('receive_stock')).values[5],null);}
});
test('already reviewed additions cannot be applied again by another command',async()=>{
 const x=product(),f=database({request:{payload:x,status:'approved'}});await assert.rejects(reviewWorkerRequest(f.db,actor,x.commandId,{commandId:crypto.randomUUID(),decision:'approve',costs:[80],note:''}),/already been reviewed/);assert.equal(f.received(),0);
});
test('a stock failure cannot mark an addition approved',async()=>{
 const x=product(),f=database({request:{payload:x,status:'pending'},failReceive:true});await assert.rejects(reviewWorkerRequest(f.db,actor,x.commandId,{commandId:crypto.randomUUID(),decision:'approve',costs:[80],note:''}),/Stock failure/);assert.equal(f.received(),0);assert.equal(f.queries.some(q=>q.sql.includes('update bouzid.worker_requests')),false);
});
async function server(t,permissions,scopes=['shop']){
 const queries=[];const db=async(parts,...values)=>{queries.push({sql:parts.join('?'),values});return [];};const app=express();app.use(express.json());app.use((req,res,next)=>{req.actor={id:actor,permissions:new Set(permissions),scopes};next();});
 installWorkerWorkspace(app,db,code=>(req,res,next)=>req.actor.permissions.has(code)?next():res.status(403).json({error:'Forbidden'}),'https://synthetic.invalid');
 const handle=app.listen(0,'127.0.0.1');await new Promise(r=>handle.once('listening',r));t.after(()=>new Promise(r=>handle.close(r)));return {queries,fetch:(path,body)=>fetch(`http://127.0.0.1:${handle.address().port}${path}`,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})};
}
test('workers cannot approve and online-only users cannot enter the worker APIs',async t=>{
 const worker=await server(t,['worker.read','worker.sell','worker.submit']);assert.equal((await worker.fetch('/api/workers/requests/'+crypto.randomUUID()+'/review',{commandId:crypto.randomUUID(),decision:'approve'})).status,403);assert.equal(worker.queries.length,0);
 const online=await server(t,['worker.read'],['online']);assert.equal((await online.fetch('/api/workers/products')).status,403);assert.equal(online.queries.length,0);
});
test('worker request listing is scoped to its author while owners can see all',async t=>{
 for(const approve of [false,true]){const f=await server(t,approve?['worker.read','worker.approve']:['worker.read']);assert.equal((await f.fetch('/api/workers/requests')).status,200);assert.deepEqual(f.queries[0].values,[approve,actor]);assert.match(f.queries[0].sql,/r.created_by=/);}
});
