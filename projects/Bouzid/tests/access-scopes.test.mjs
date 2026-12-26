import test from 'node:test';
import assert from 'node:assert/strict';
import express from '../backend/node_modules/express/index.js';
import { businessScopes, canAccessChannel } from '../backend/.test-build/access.js';
import { installScopedOperations } from '../backend/.test-build/scoped-operations.js';

test('shop roles cannot gain online access from generic permissions', () => {
  for (const role of ['provider','physical_operator','stock_manager','viewer']) {
    const scopes = businessScopes([role]);
    assert.deepEqual(scopes,['shop']);
    for (const channel of ['instagram','facebook','whatsapp','jumia','other']) assert.equal(canAccessChannel(scopes,channel),false);
  }
  assert.deepEqual(businessScopes(['unknown']),[]);
  assert.equal(canAccessChannel([], 'shop'),false);
});
test('administrator sees both, operational roles can be combined without admin rights', () => {
  assert.deepEqual(businessScopes(['owner']),['shop','online']);
  assert.deepEqual(businessScopes(['digital_operator','physical_operator']),['shop','online']);
  assert.deepEqual(businessScopes(['digital_operator']),['online']);
});

async function server(t,{roles=['physical_operator'],channel='instagram',status='confirmed',delivered=false,failUpdate=false,covered=true}={}) {
  const queries=[]; let committed=false; let rolledBack=false;
  const db=async (parts,...values)=> {
    const sql=parts.join('?'); queries.push({sql,values});
    if(sql.includes('for update of o')) return [{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',channel,order_status:status,fulfillment_status:delivered?'delivered':'pending'}];
    if(sql.includes('as covered')) return [{covered}];
    if(sql.includes("from bouzid.stock_reservations")) return [{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'},{id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc'}];
    if(sql.includes('update bouzid.orders')&&failUpdate) throw new Error('synthetic update failure');
    if(sql.includes('as products')) return [{}];
    return [];
  };
  db.begin=async fn=>{try { const x=await fn(db); committed=true;return x; }catch(e){rolledBack=true;throw e;}};
  const app=express();app.use(express.json());app.use((req,_res,next)=>{req.actor={id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',scopes:businessScopes(roles)};next()});
  installScopedOperations(app,db,()=> (_req,_res,next)=>next());
  const h=app.listen(0,'127.0.0.1');await new Promise(r=>h.once('listening',r));t.after(()=>new Promise(r=>h.close(r)));
  return {queries,request:(path,method='GET')=>fetch(`http://127.0.0.1:${h.address().port}${path}`,{method}),state:()=>({committed,rolledBack})};
}
test('shop-only order listing passes shop=true online=false into database predicate',async t=>{
  const s=await server(t); assert.equal((await s.request('/api/orders')).status,200);
  assert.deepEqual(s.queries[0].values,[true,false]);
  assert.match(s.queries[0].sql,/where \(sc.code='shop'/);
});
test('shop dashboard revenue and order counts both exclude online channels',async t=>{
  const s=await server(t);assert.equal((await s.request('/api/dashboard')).status,200);
  assert.deepEqual(s.queries[0].values,[true,false,true,false]);
});
test('guessing an online order ID does not allow shop user to deliver it',async t=>{
  const s=await server(t);const r=await s.request('/api/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete-sale','POST');
  assert.equal(r.status,404);assert.equal(s.queries.length,1);assert.equal(s.state().rolledBack,true);
});
test('all reservations and order status commit within the same transaction',async t=>{
  const s=await server(t,{roles:['owner']});const r=await s.request('/api/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete-sale','POST');
  assert.equal(r.status,200);assert.equal(s.queries.filter(q=>q.sql.includes('complete_sale')).length,2);assert.equal(s.state().committed,true);
});
test('failure updating order status propagates to transaction rollback',async t=>{
  const s=await server(t,{roles:['owner'],failUpdate:true});assert.equal((await s.request('/api/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete-sale','POST')).status,400);
  assert.deepEqual(s.state(),{committed:false,rolledBack:true});
});
test('delivered order retry returns success without consuming stock again',async t=>{
  const s=await server(t,{roles:['owner'],status:'completed',delivered:true});assert.equal((await s.request('/api/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete-sale','POST')).status,200);assert.equal(s.queries.length,1);
});
test('cancelled orders and shop orders cannot enter online completion',async t=>{
  for(const setup of [{status:'cancelled'},{channel:'shop'}]) {
    const s=await server(t,{roles:['owner'],...setup});assert.equal((await s.request('/api/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete-sale','POST')).status,400);assert.equal(s.queries.length,1);
  }
});
test('partial reservations cannot mark the whole order delivered',async t=>{
  const s=await server(t,{roles:['owner'],covered:false});assert.equal((await s.request('/api/orders/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete-sale','POST')).status,400);
  assert.equal(s.queries.filter(q=>q.sql.includes('complete_sale')).length,0);assert.equal(s.state().rolledBack,true);
});
