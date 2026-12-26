import test from 'node:test';import assert from 'node:assert/strict';
import {sendOrderAlert,orderAlertText} from '../backend/.test-build/order-alerts.js';
const order={reference:'BW-1A2B3C4D-AAAA-BBBB',subtotal:598,pairs:2};
test('alert text has no customer data',()=>{const t=orderAlertText(order);assert.match(t,/BW-1A2B3C4D · 2 pairs · 598.00 MAD/);});
test('no URL means no alert',async()=>{let called=false;assert.equal(await sendOrderAlert(order,'',async()=>{called=true;}),false);assert.equal(called,false);});
test('alerts only go to https and never throw',async()=>{const sent=[];const ok=await sendOrderAlert(order,'https://ntfy.sh/topic-x',async(u,o)=>{sent.push([String(u),o.body]);return {ok:true};});assert.equal(ok,true);assert.equal(sent[0][0],'https://ntfy.sh/topic-x');
 assert.equal(await sendOrderAlert(order,'http://ntfy.sh/x',async()=>({ok:true})),false);
 assert.equal(await sendOrderAlert(order,'https://ntfy.sh/x',async()=>{throw new Error('down')}),false);});
