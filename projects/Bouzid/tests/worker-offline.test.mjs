import test from 'node:test';import assert from 'node:assert/strict';
import {StockOffline,emptyStock,projectedWorkerProducts} from '../app/src/stock-offline.ts';
import React from '../app/node_modules/react/index.js';import {renderToStaticMarkup} from '../app/node_modules/react-dom/server.node.js';import {WorkerWorkspace} from '../app/src/worker-workspace.tsx';
const actor={id:'worker',roles:['shop_worker'],scopes:['shop'],permissions:['worker.read','worker.sell','worker.submit']};
const row={sku:'SHOE',product_id:'p',variant_id:'v',inventory_balance_id:'balance',selling_price:200,available:5};
function fixture(transport){let saved={...emptyStock('a'),me:actor,workerProducts:[row]};const storage={load:async()=>structuredClone(saved),save:async s=>{saved=structuredClone(s);}};return {storage,engine:new StockOffline(storage,transport||(async()=>{throw Error('Offline')})),read:()=>structuredClone(saved)};}
const sale=q=>({commandId:crypto.randomUUID(),inventoryBalanceId:'balance',quantity:q});
test('worker counter renders selling prices and stock actions without cost information or approval controls',()=>{const html=renderToStaticMarkup(React.createElement(WorkerWorkspace,{lang:'en',mode:'shop',rows:[{...row,name_en:'Classic shoes',color:'Brown',size_system:'EU',size_label:'42',device_available:5,current_cost:123.45}],requests:[],options:{},permissions:actor.permissions,online:true,busy:false}));for(const label of ['Search products','200.00 MAD','Sold · remove stock','+ Request stock','+ Add product request'])assert.ok(html.includes(label));assert.doesNotMatch(html,/123\.45|Owner cost|Approve addition|Review addition/);});
test('owner approval list provides review actions and workers see only request status',()=>{const r={id:'r',kind:'receipt',status:'pending',payload:{quantity:4,reason:'Delivery'},created_at:'2026-10-09',submitted_by:'Worker',sku:'SHOE',color:'Brown',size_label:'42'};const p={lang:'en',rows:[],requests:[r],options:{},online:true,busy:false};const owner=renderToStaticMarkup(React.createElement(WorkerWorkspace,{...p,mode:'approvals',permissions:['worker.approve']}));assert.match(owner,/Review/);const worker=renderToStaticMarkup(React.createElement(WorkerWorkspace,{...p,mode:'requests',permissions:actor.permissions}));assert.match(worker,/Awaiting owner approval/);assert.doesNotMatch(worker,/>Review</);});
test('offline sold quantities survive reopening and reduce local availability without changing confirmed stock',async()=>{
 const f=fixture();await f.engine.enqueue('/api/workers/sales',{method:'POST',body:JSON.stringify(sale(2))});const s=await new StockOffline(f.storage,async()=>{}).state();assert.equal(s.workerProducts[0].available,5);assert.equal(projectedWorkerProducts(s)[0].device_available,3);assert.equal(projectedWorkerProducts(s)[0].pending_sold,2);
 await assert.rejects(f.engine.enqueue('/api/workers/sales',{method:'POST',body:JSON.stringify(sale(4))}),/Not enough/);
});
test('lost sale replies replay one ID and deduct stock only once',async()=>{
 let available=5,lost=true;const ids=new Set(),calls=[];const f=fixture(async(path,opts)=>{
  if(path==='/api/me')return actor;if(path==='/api/workers/products')return [{...row,available}];if(path==='/api/workers/requests')return [];if(path==='/api/workers/options')return {categories:[]};
  assert.equal(path,'/api/workers/sales');const x=JSON.parse(opts.body);calls.push(x);if(!ids.has(x.commandId)){ids.add(x.commandId);available-=x.quantity;}if(lost){lost=false;throw Error('Reply lost');}return {};
 });await f.engine.enqueue('/api/workers/sales',{method:'POST',body:JSON.stringify(sale(2))});await assert.rejects(f.engine.sync(),/Reply lost/);await f.engine.sync();assert.equal(available,3);assert.deepEqual(calls[0],calls[1]);assert.equal(f.read().tasks.length,0);assert.equal(projectedWorkerProducts(f.read())[0].device_available,3);
});
test('addition requests wait for approval and never raise cached stock',async()=>{
 const f=fixture();await f.engine.enqueue('/api/workers/requests',{method:'POST',body:JSON.stringify({commandId:crypto.randomUUID(),kind:'receipt',variantId:'v',quantity:10,reason:'Delivery'})});assert.equal(projectedWorkerProducts(f.read())[0].device_available,5);assert.equal(f.read().tasks.length,1);
});
test('server stock conflicts preserve the sold-quantity record for review',async()=>{
 let writes=0;const f=fixture(async(path)=>{if(path==='/api/me')return actor;if(path==='/api/workers/products')return [{...row,available:0}];if(path==='/api/workers/requests')return [];if(path==='/api/workers/options')return {};writes++;throw Object.assign(Error('Not enough stock'),{status:409});});await f.engine.enqueue('/api/workers/sales',{method:'POST',body:JSON.stringify(sale(2))});await f.engine.sync();await f.engine.sync();assert.equal(writes,1);assert.equal(f.read().tasks[0].status,'blocked');assert.equal(f.read().tasks[0].body.quantity,2);
});
test('workers cannot queue direct catalog edits, unapproved receipts, or owner approvals',async()=>{
 const f=fixture();for(const path of ['/api/catalog/products','/api/stock/receipts','/api/workers/requests/x/review'])await assert.rejects(f.engine.enqueue(path,{method:'POST',body:'{}'}));assert.equal(f.read().tasks.length,0);
});
test('worker sync never fetches cost-bearing catalog endpoints and clears an earlier owner cache',async()=>{
 const calls=[];const f=fixture(async path=>{calls.push(path);if(path==='/api/me')return actor;if(path==='/api/workers/products')return [row];if(path==='/api/workers/requests')return [];if(path==='/api/workers/options')return {};throw Error('Unexpected cost request');});const s=f.read();s.catalog=[{variants:[{current_cost:100}]}];await f.storage.save(s);await f.engine.sync();assert.deepEqual(f.read().catalog,[]);assert.equal(calls.some(p=>p.startsWith('/api/catalog')),false);
});
test('role revocation prevents queued sale writes',async()=>{
 let writes=0;const f=fixture(async path=>{if(path==='/api/me')return {...actor,permissions:[]};writes++;throw Error('Unexpected write');});await f.engine.enqueue('/api/workers/sales',{method:'POST',body:JSON.stringify(sale(1))});await f.engine.sync();assert.equal(writes,0);assert.equal(f.read().tasks[0].status,'blocked');assert.deepEqual(f.read().workerProducts,[]);
});
test('accepted sale stays retryable if the worker snapshot cannot refresh',async()=>{
 const f=fixture(async path=>{if(path==='/api/me')return actor;if(path==='/api/workers/products')throw Error('Refresh failed');return {};});await f.engine.enqueue('/api/workers/sales',{method:'POST',body:JSON.stringify(sale(1))});await assert.rejects(f.engine.sync(),/Refresh failed/);assert.equal(f.read().tasks[0].status,'queued');
});
