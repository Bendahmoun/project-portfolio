import React, {useEffect,useRef,useState,useCallback} from 'react';
import {createRoot} from 'react-dom/client';
import {createClient} from '@supabase/supabase-js';
import {Products} from './catalog';
import {Users} from './users';
import {WorkerWorkspace} from './worker-workspace';
import {OrderWorkspace} from './order-workspace';
import {StockOffline,stockVault,StockState,projectedCatalog,projectedWorkerProducts} from './stock-offline';
import './style.css';
import './stock-app.css';

const auth=createClient(import.meta.env.VITE_SUPABASE_URL,import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,{auth:{storageKey:'bouzid-native-auth-v2'}});
const API='https://bouzid.online';
const activeKey='bouzid-native-account-v2';
function StockApp(){
 const [lang,setLang]=useState<'en'|'ar'>((localStorage.getItem('bouzid-stock-lang') as any)||'ar');
 const [account,setAccount]=useState(localStorage.getItem(activeKey)||''),[state,setState]=useState<StockState|null>(null);
 const [page,setPage]=useState('shop'),[error,setError]=useState(''),[busy,setBusy]=useState(false),[online,setOnline]=useState(navigator.onLine);
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[receipt,setReceipt]=useState<any>(null);
 const [signup,setSignup]=useState(false),[orders,setOrders]=useState<any[]|null>(null),[ordersError,setOrdersError]=useState('');
 const [quantity,setQuantity]=useState(''),[reason,setReason]=useState(''),[saving,setSaving]=useState(false);
 const engine=useRef<StockOffline|null>(null),active=useRef(account),syncing=useRef(false);active.current=account;
 const text=(en:string,ar:string)=>lang==='ar'?ar:en;
 useEffect(()=>{document.documentElement.classList.add('stock-client');document.documentElement.dir=lang==='ar'?'rtl':'ltr';document.documentElement.lang=lang;localStorage.setItem('bouzid-stock-lang',lang);},[lang]);
 useEffect(()=>{const change=()=>setOnline(navigator.onLine);window.addEventListener('online',change);window.addEventListener('offline',change);return()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change);};},[]);
 const transport=useCallback(async(path:string,opts:any={},expectedAccount=active.current)=>{
   if(!navigator.onLine)throw new Error(text('Offline. Your saved work will sync when connected.','دون اتصال. ستتم مزامنة عملك المحفوظ عند الاتصال.'));
   const {data,error}=await auth.auth.getSession();if(error)throw error;
   if(active.current!==expectedAccount||!data.session||data.session.user.id!==expectedAccount)throw Object.assign(new Error(text('Sign in again to synchronize. Your pending work is kept.','سجل الدخول مجدداً للمزامنة. عملك المعلق محفوظ.')),{status:401});
   const r=await fetch(API+path,{...opts,signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${data.session.access_token}`,...opts.headers}});
   const body=await r.json();if(!r.ok)throw Object.assign(new Error(typeof body.error==='string'?body.error:JSON.stringify(body.error)),{status:r.status});return body;
 },[lang]);
 const loadState=useCallback(async()=>{const current=engine.current;if(!current)return;const s=await current.state();if(s.account===active.current)setState(s);},[]);
 async function sync(){
   if(syncing.current||!engine.current||!navigator.onLine)return;
   const current=engine.current;syncing.current=true;setBusy(true);setError('');
   try{await current.sync();await loadState();}catch(e:any){if(current===engine.current)setError(e.message);}finally{syncing.current=false;setBusy(false);}
 }
 useEffect(()=>{
   let cancelled=false;engine.current=null;setState(null);setError('');
   if(account)stockVault(account).then(async storage=>{
     if(cancelled)return;
     const current=new StockOffline(storage,(path,opts)=>transport(path,opts,account),()=>{if(!cancelled)loadState();});engine.current=current;await loadState();if(navigator.onLine)sync();
   }).catch(e=>{if(!cancelled)setError(text('Local storage could not open: ','تعذر فتح التخزين المحلي: ')+e.message);});
   return()=>{cancelled=true;};
 },[account]);
 useEffect(()=>{if(online&&account)sync();const timer=window.setInterval(()=>{if(navigator.onLine&&document.visibilityState==='visible')sync();},30000);const wake=()=>{if(document.visibilityState==='visible')sync();};document.addEventListener('visibilitychange',wake);return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',wake);};},[online,account]);

 const loadOrders=useCallback(async()=>{
   if(!navigator.onLine||!active.current)return;
   try{const rows=await transport('/api/orders');if(Array.isArray(rows)){setOrders(rows);setOrdersError('');}}
   catch(e:any){setOrdersError(e.message);}
 },[transport]);
 useEffect(()=>{
   if(page!=='orders'||!account)return;
   loadOrders();
   const timer=window.setInterval(()=>{if(document.visibilityState==='visible')loadOrders();},20000);
   return()=>clearInterval(timer);
 },[page,account,online,loadOrders]);
 async function signIn(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{
   if(signup){const {error}=await auth.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:'https://bouzid.online/admin'}});if(error)throw error;setPassword('');setSignup(false);setError(text('Check your email to confirm your approved account, then sign in.','تحقق من بريدك لتأكيد الحساب المعتمد ثم سجل الدخول.'));return;}
   const {data,error}=await auth.auth.signInWithPassword({email:email.trim(),password});if(error)throw error;
   localStorage.setItem(activeKey,data.user!.id);setPassword('');setAccount(data.user!.id);
 }catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function signOut(){if(syncing.current||saving)return;localStorage.removeItem(activeKey);setAccount('');setState(null);engine.current=null;await auth.auth.signOut({scope:'local'});}
 const api=useCallback(async(path:string,opts:any={})=>{
   const current=engine.current;if(!current||active.current!==account)throw new Error('This account is no longer open. Saved work stays with its original account.');
   if(!opts.method||opts.method==='GET'){
     const s=await current.state();if(path==='/api/catalog/products')return projectedCatalog(s);if(path==='/api/catalog/options')return s.options;if(path==='/api/workers/products')return projectedWorkerProducts(s);if(path==='/api/workers/requests')return s.workerRequests||[];if(path==='/api/workers/options')return s.workerOptions||{categories:[]};return transport(path,opts);
   }
   if(opts.body instanceof Blob){
     const photoData=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(opts.body);});
     opts={...opts,body:{photoData}};
   }
   const result=await current.enqueue(path,opts);await loadState();return result;
 },[account,transport,loadState]);
 if(!account)return <main className="login"><form className="card auth" onSubmit={signIn}><h1>BOUZID <small>Stock</small></h1><p>{text('Sign in online once. Then your saved catalog and stock receipts work offline.','سجل الدخول بالإنترنت مرة واحدة. بعدها يعمل الكتالوج المحفوظ واستلام المخزون دون اتصال.')}</p><button type="button" className="secondary" onClick={()=>setLang(lang==='ar'?'en':'ar')}>{lang==='ar'?'English':'العربية'}</button><label>{text('Email','البريد الإلكتروني')}<input required type="email" autoComplete="username" dir="ltr" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>{text('Password','كلمة المرور')}<input required type="password" minLength={signup?8:undefined} autoComplete={signup?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)}/></label><button disabled={busy||!online}>{busy?text('Signing in…','جار الدخول…'):signup?text('Create approved account','إنشاء حساب معتمد'):text('Sign in','تسجيل الدخول')}</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setSignup(!signup);setError('');setPassword('');}}>{signup?text('Return to sign in','العودة لتسجيل الدخول'):text('Create approved account','إنشاء حساب معتمد')}</button>{signup&&<p className="hint">{text('Your administrator must approve your email first.','يجب أن يعتمد المسؤول بريدك الإلكتروني أولاً.')}</p>}{error&&<p className="error" role="alert">{error}</p>}</form></main>;
 const me=state?.me,rows=state?projectedCatalog(state):[],pending=state?.tasks.length||0;
 const isWorker=me?.roles?.includes('shop_worker'),canWorker=me?.permissions.includes('worker.read'),canApprove=me?.permissions.includes('worker.approve');
 const canEdit=me?.permissions.includes('catalog.write'),canReceive=me?.permissions.includes('inventory.write')&&me?.scopes.includes('shop');
 return <div className="stock-app"><header className="stock-header"><div><span className="stock-brand">BOUZID <small>STOCK</small></span><p>{me?.name||text('Your workspace','مساحة العمل')}</p></div><div className="actions"><span className={'stock-status '+(!online?'offline':'')}>{busy?text('Syncing…','جار المزامنة…'):online?text('Connected','متصل'):text('Offline','دون اتصال')}</span><button className="secondary" disabled={busy||!online} onClick={sync}>{text('Sync now','مزامنة الآن')}</button><button className="secondary" onClick={()=>setLang(lang==='ar'?'en':'ar')}>{lang==='ar'?'English':'العربية'}</button><button className="secondary" disabled={busy||saving} onClick={signOut}>{text('Sign out','خروج')}</button></div></header>
 <nav className="stock-nav">{[...(canWorker?[['shop',text('Worker counter','واجهة العامل')],['requests',text('Addition requests','طلبات الإضافة')]]:[]),...(canApprove?[['approvals',text('Owner approvals','موافقات المالك')]]:[]),...(me?.permissions.includes('catalog.read')?[['products',text('Product catalog','كتالوج المنتجات')],['inventory',text('Inventory','المخزون')]]:[]),...(me?.permissions.includes('orders.read')?[['orders',text('Online orders','الطلبات الإلكترونية')]]:[]),...(me?.permissions.includes('users.manage')?[['users',text('Staff accounts','حسابات الموظفين')]]:[]),['pending',text('Pending changes','التغييرات المعلقة')+` (${pending})`]].map(([id,label])=><button key={id} className={page===id?'':'secondary'} onClick={()=>setPage(id)}>{label}</button>)}</nav>
 <main className="stock-main"><div className="stock-summary" role="status"><span>{state?.syncedAt?text('Last server update: ','آخر تحديث من الخادم: ')+new Date(state.syncedAt).toLocaleString(lang,{timeZone:'Africa/Casablanca'}):text('No server snapshot saved yet.','لم تُحفظ بيانات الخادم بعد.')}</span><span>{text('Changes save on this device first. Additions wait for approval; sold quantities wait for synchronization.','تُحفظ التغييرات على الجهاز أولاً. الإضافات تنتظر الموافقة والكميات المباعة تنتظر المزامنة.')}</span></div>{error&&<div role="alert" className="error banner">{error}{/sign in|سجل الدخول/i.test(error)&&<button className="secondary" disabled={busy} onClick={signOut}>{text('Return to sign in','العودة لتسجيل الدخول')}</button>}</div>}
 {!state&&<div className="card">{text('Opening saved workspace…','جار فتح مساحة العمل المحفوظة…')}</div>}
 {state&&!me&&<div className="card"><p>{text('Connect and sign in to load your approved access and catalog.','اتصل وسجل الدخول لتحميل صلاحياتك والكتالوج.')}</p><button disabled={!online||busy} onClick={sync}>{text('Load workspace','تحميل مساحة العمل')}</button></div>}
 {me&&!me.permissions.includes('catalog.read')&&!canWorker&&<div className="card">{text('This account has no catalog access. Ask the administrator to approve access.','هذا الحساب لا يملك صلاحية الكتالوج. اطلب اعتماد الصلاحيات من المسؤول.')}</div>}
 {canWorker&&['shop','requests','approvals'].includes(page)&&state&&(page!=='approvals'||canApprove)&&<WorkerWorkspace key={account+':'+page} lang={lang} mode={page as 'shop'|'requests'|'approvals'} rows={projectedWorkerProducts(state)} requests={state.workerRequests||[]} options={state.workerOptions} permissions={me.permissions} api={api} review={transport} refresh={sync} online={online} busy={busy} onSaved={()=>{setPage('pending');}}/>}

 {me?.permissions.includes('orders.read')&&page==='orders'&&<>{!online&&<p className="hint">{text('Offline. Orders show again when the connection is back.','دون اتصال. ستظهر الطلبات عند عودة الاتصال.')}</p>}{ordersError&&<p role="alert" className="error banner">{ordersError}</p>}{orders===null?<div className="card">{text('Loading orders…','جار تحميل الطلبات…')}</div>:<OrderWorkspace key={account} rows={orders} products={[]} lang={lang} api={transport} refresh={loadOrders} allowNew={false} canWrite={me.permissions.includes('orders.write')&&me.scopes.includes('online')}/>}</>}
 {me?.permissions.includes('users.manage')&&page==='users'&&<Users lang={lang} api={transport} currentId={me.id}/>}
 {me?.permissions.includes('catalog.read')&&page==='shop'&&!canWorker&&<button onClick={()=>setPage('products')}>{text('Open catalog','فتح الكتالوج')}</button>}
 {me?.permissions.includes('catalog.read')&&page==='products'&&<Products rows={rows} lang={lang} api={api} refresh={loadState} direct={transport} afterDirect={sync} online={online} canWrite={canEdit&&!busy}/>}
 {me?.permissions.includes('catalog.read')&&page==='inventory'&&<><h1>{text('Confirmed inventory','المخزون المؤكد')}</h1><div className="table card"><table><thead><tr>{[text('Product','المنتج'),text('Color / size','اللون / المقاس'),text('On hand','الموجود'),text('Reserved','المحجوز'),text('Available','المتاح'),text('Receive','استلام')].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.flatMap(p=>p.variants.map((v:any)=><tr key={v.id}><td>{p.sku}<small className="stock-cell-note">{lang==='ar'?p.name_ar:p.name_en}{p.pending?' · '+text('Pending draft','مسودة معلقة'):''}</small></td><td>{v.color} · {v.size_system} {v.size_label}</td><td>{v.on_hand}</td><td>{v.reserved+v.allocated}</td><td>{v.available}</td><td>{canReceive&&<button className="secondary" disabled={busy||p.pending||v.status==='archived'} onClick={()=>{setReceipt({p,v});setQuantity('');setReason('');}}>{text('+ Receive stock','+ استلام مخزون')}</button>}</td></tr>))}</tbody></table></div><p className="hint">{text('Stock additions can be recorded offline. Use Worker counter to record sold stock. Financial sales, returns and payments use the online dashboard.','يمكن تسجيل إضافة المخزون دون اتصال. سجّل الكميات المباعة عبر واجهة العامل. المبيعات المالية والمرتجعات والدفعات عبر لوحة التحكم بالإنترنت.')}</p></>}
 {page==='pending'&&state&&<><h1>{text('Pending changes','التغييرات المعلقة')}</h1>{!pending&&<div className="card">{text('All saved changes have synchronized.','تمت مزامنة جميع التغييرات المحفوظة.')}</div>}{state.tasks.map(task=><article className="card stock-task" key={task.id}><div><strong>{task.label}</strong><p>{task.status==='blocked'?text('Needs review','يحتاج مراجعة'):text('Saved on this device · waiting to sync','محفوظ على الجهاز · بانتظار المزامنة')}</p><small>{new Date(task.createdAt).toLocaleString(lang)}</small>{task.error&&<p className="error">{task.error}</p>}</div>{task.status==='blocked'&&<div className="actions"><button disabled={busy} className="secondary" onClick={async()=>{await engine.current!.retry(task.id);await sync();}}>{text('Retry unchanged draft','إعادة محاولة المسودة')}</button><button disabled={busy} className="danger" onClick={async()=>{if(confirm(text('Discard this rejected draft and its pending photos? Confirmed server stock will stay as it is.','حذف هذه المسودة المرفوضة وصورها المعلقة؟ المخزون المؤكد في الخادم يبقى كما هو.'))){await engine.current!.discard(task.id);await loadState();}}}>{text('Discard rejected draft','حذف المسودة المرفوضة')}</button></div>}<details><summary>{text('Review saved draft','عرض المسودة المحفوظة')}</summary><pre>{JSON.stringify(isWorker&&!task.path.startsWith('/api/workers/')?{draft:'Saved before the account access changed. Administrator review required.'}:task.body?.photoData?{photo:'Saved locally'}:task.body,null,2)}</pre></details></article>)}<p className="hint">{text('For a conflicting product: review your saved draft, discard the rejected draft, then edit the refreshed product. This keeps changes from other devices.','عند تعارض المنتج: راجع المسودة المحفوظة ثم احذف المسودة المرفوضة وعدل المنتج بعد تحديثه. هذا يحفظ تغييرات الأجهزة الأخرى.')}</p></>}
 {receipt&&<div className="stock-modal"><form className="card" onSubmit={async e=>{e.preventDefault();setSaving(true);setError('');try{await api('/api/stock/receipts',{method:'POST',body:JSON.stringify({commandId:crypto.randomUUID(),variantId:receipt.v.id,quantity:Number(quantity),reason:reason.trim()})});setReceipt(null);setPage('pending');}catch(e:any){setError(e.message);}finally{setSaving(false);}}}><h2>{text('Receive stock','استلام مخزون')} · {receipt.p.sku}</h2><p>{receipt.v.color} · {receipt.v.size_label}</p><label>{text('Quantity received','الكمية المستلمة')}<input autoFocus required type="number" min="1" max="1000000" step="1" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label><label>{text('Reason / supplier reference','السبب / مرجع المورد')}<input required maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label><p>{text('Saved locally first; confirmed stock updates after synchronization.','يُحفظ محلياً أولاً؛ يتغير المخزون المؤكد بعد المزامنة.')}</p><div className="actions"><button disabled={saving}>{text('Save receipt','حفظ الاستلام')}</button><button type="button" className="secondary" disabled={saving} onClick={()=>setReceipt(null)}>{text('Cancel','إلغاء')}</button></div></form></div>}
 </main></div>;
}
createRoot(document.getElementById('root')!).render(<StockApp/>);
