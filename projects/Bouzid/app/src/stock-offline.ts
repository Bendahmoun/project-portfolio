// Saved photos are kept as data: URLs. fetch() on a data: URL is blocked by the app's
// Content-Security-Policy (connect-src), so decode it directly instead.
export function dataUrlToBlob(dataUrl:string){
  const match=/^data:([^;,]+)(;base64)?,(.*)$/s.exec(dataUrl);
  if(!match)throw new Error('Saved photo is damaged. Remove it and add it again.');
  const [,type,base64,data]=match;
  if(!base64)return new Blob([decodeURIComponent(data)],{type});
  const binary=atob(data),bytes=new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
  return new Blob([bytes],{type});
}
export type Task = {id:string;path:string;method:string;body:any;headers?:any;label:string;target:string;status:'queued'|'blocked';error?:string;createdAt:string};
export type StockState = {account:string;me:any;catalog:any[];options:any;tasks:Task[];ids:Record<string,string>;syncedAt:string|null;workerProducts?:any[];workerRequests?:any[];workerOptions?:any};
export const emptyStock = (account:string):StockState => ({account,me:null,catalog:[],options:{categories:[],brands:[]},tasks:[],ids:{},syncedAt:null,workerProducts:[],workerRequests:[],workerOptions:{categories:[]}});
const taskPermission=(path:string)=>path==='/api/workers/sales'?'worker.sell':path==='/api/workers/requests'?'worker.submit':path==='/api/stock/receipts'?'inventory.write':'catalog.write';
const shopTask=(path:string)=>path.startsWith('/api/workers/')||path==='/api/stock/receipts';
type Storage = {load:()=>Promise<StockState>;save:(state:StockState)=>Promise<void>};
export type Transport = (path:string,opts?:any)=>Promise<any>;
export class StockOffline {
  private serial:Promise<any> = Promise.resolve();
  constructor(private storage:Storage,private transport:Transport,private changed:()=>void=()=>{}){}
  private run<T>(fn:(s:StockState)=>Promise<T>):Promise<T> {
    const task=this.serial.then(async()=>{const s=await this.storage.load();const result=await fn(s);await this.storage.save(s);this.changed();return result;});
    this.serial=task.catch(()=>{});return task;
  }
  state(){return this.serial.then(()=>this.storage.load());}
  async accept(me:any,catalog:any[],options:any) {return this.run(async s=>{s.me=me;s.catalog=catalog;s.options=options;s.syncedAt=new Date().toISOString();});}
  async enqueue(path:string,opts:any={}) {
    return this.run(async s=>{
      if(!s.me) throw new Error('Sign in online once before saving offline work.');
      const method=opts.method||'GET', body=typeof opts.body==='string'?JSON.parse(opts.body):opts.body;
      const permission=taskPermission(path);
      if(!s.me.permissions.includes(permission)) throw new Error('Your account cannot make this change.');
      if(shopTask(path)&&!s.me.scopes.includes('shop')) throw new Error('Shop stock access is required.');
      const productSave=/^\/api\/catalog\/products(?:\/[^/]+)?$/.test(path)&&['POST','PUT'].includes(method);
      const media=/^\/api\/catalog\/products\/[^/]+\/media(?:\/[^/]+(?:\/primary)?)?$/.test(path);
      const workerChange=['/api/workers/sales','/api/workers/requests'].includes(path)&&method==='POST';
      if(!productSave&&!media&&!workerChange&&!(path==='/api/stock/receipts'&&method==='POST')) throw new Error('This action requires an online connection.');
      let id=productSave||workerChange||path==='/api/stock/receipts'?body.commandId:crypto.randomUUID();
      if(s.tasks.some(t=>t.id===id)) {
        const prior=s.tasks.find(t=>t.id===id)!;
        if(prior.path!==path||prior.method!==method||JSON.stringify({...prior.body,expectedRevision:undefined})!==JSON.stringify({...body,expectedRevision:undefined}))throw new Error('This saved command ID already belongs to another change.');
        return this.result(prior);
      }
      let target=path.split('/')[4]||'';
      if(productSave){
        if(body.variants.some((v:any)=>v.stock>0)&&!s.me.permissions.includes('inventory.write')) throw new Error('Stock editing is not permitted.');
        if(method==='PUT'){
          if(s.tasks.some(t=>t.target===target&&/^\/api\/catalog\/products(?:\/[^/]+)?$/.test(t.path))) throw new Error('This product has a pending draft. Sync or review it before editing again.');
          const current=s.catalog.find(p=>p.id===target);
          if(!current?.revision) throw new Error('Refresh this product online before editing it.');
          body.expectedRevision=current.revision;
        } else target='local:'+id;
      }
      if(path==='/api/stock/receipts'){
        if(!Number.isInteger(body.quantity)||body.quantity<=0||body.quantity>1000000||!body.reason?.trim()) throw new Error('Enter a positive whole quantity and a reason.');
        target=body.variantId;
        if(!s.catalog.some(p=>p.variants.some((v:any)=>v.id===target))) throw new Error('Sync the new product before receiving more stock.');
      }
      if(workerChange){
        if(!body?.commandId)throw new Error('Missing saved command ID.');
        if(path==='/api/workers/sales'){
          const row=projectedWorkerProducts(s).find(r=>r.inventory_balance_id===body.inventoryBalanceId);
          if(!Number.isInteger(body.quantity)||body.quantity<1||body.quantity>10000||!row||row.device_available<body.quantity)throw new Error('Not enough available stock on this device. Refresh or review pending sales.');
          target=body.inventoryBalanceId;
        }else{
          if(!['product','receipt'].includes(body.kind))throw new Error('Choose a product or stock request.');
          target=body.kind==='product'?'request:'+id:body.variantId;
        }
      }
      const task:Task={id,path,method,body,headers:opts.headers,label:workerChange?(path==='/api/workers/sales'?`Sold ${body.quantity}`:body.kind==='product'?body.product.sku:`Request +${body.quantity} stock`):productSave?body.sku:path==='/api/stock/receipts'?`+${body.quantity} stock`:'Product photo',target,status:'queued',createdAt:new Date().toISOString()};
      if(body?.photoData&&s.tasks.reduce((size,t)=>size+(t.body?.photoData?.length||0),body.photoData.length)>40*1024*1024)throw new Error('Pending photos reached the device limit. Sync the saved photos before adding more.');
      s.tasks.push(task);return this.result(task);
    });
  }
  private result(t:Task){return {queued:true,productId:t.target,variantIds:t.body?.variants?.map((v:any,i:number)=>v.id||`local:${t.id}:${i}`)};}
  async discard(id:string) {return this.run(async s=>{
    const task=s.tasks.find(t=>t.id===id);if(!task) return;
    if(task.status!=='blocked') throw new Error('Only rejected drafts can be discarded. Pending commands may already have reached the server.');
    const product=/^\/api\/catalog\/products(?:\/[^/]+)?$/.test(task.path);
    s.tasks=s.tasks.filter(t=>t.id!==id&&!(product&&t.target===task.target&&t.path.includes('/media')));
  });}
  async retry(id:string){return this.run(async s=>{const t=s.tasks.find(t=>t.id===id);if(t){t.status='queued';delete t.error;}});}
  async sync() {
    return this.run(async s=>{
      // Recheck activation and permissions before sending any queued operation.
      let me:any;
      try{me=await this.transport('/api/me');s.me=me;if(!me.permissions.includes('catalog.read')){s.catalog=[];s.options={categories:[],brands:[]};}await this.storage.save(s);this.changed();}catch(e:any){
        if((e.status===401||e.status===403)&&s.me){s.me={...s.me,permissions:[],scopes:[]};await this.storage.save(s);this.changed();}
        throw e;
      }
      for(const task of [...s.tasks]){
        if(task.status==='blocked') continue;
        if(s.tasks.some(t=>t.target===task.target&&t.status==='blocked'&&t.createdAt<=task.createdAt)) continue;
        const permission=taskPermission(task.path);
        if(!me.permissions.includes(permission)||(shopTask(task.path)&&!me.scopes.includes('shop'))||task.body?.variants?.some((v:any)=>v.stock>0)&&!me.permissions.includes('inventory.write')){
          task.status='blocked';task.error='Your access changed. This draft was kept for review.';await this.storage.save(s);this.changed();continue;
        }
        let path=task.path;
        for(const [local,remote] of Object.entries(s.ids)) path=path.replace(local,remote);
        let result:any;
        try {
          const opts:any={method:task.method,headers:task.headers};
          if(task.body?.photoData){
            opts.body=dataUrlToBlob(task.body.photoData);
          } else if(task.body!==undefined) opts.body=JSON.stringify(task.body);
          result=await this.transport(path,opts);
        } catch(e:any){
          if(e.status===401) {await this.storage.save(s);throw e;}
          if(e.status>=400&&e.status<500){task.status='blocked';task.error=e.message;await this.storage.save(s);this.changed();continue;}
          await this.storage.save(s);throw e;
        }
        // Pull failures never classify an accepted command as rejected. Keep its ID for safe replay.
        try {
          const catalog=me.permissions.includes('catalog.read')?await this.transport('/api/catalog/products'):[];
          await this.pullWorkerData(s,me);
          if(task.target.startsWith('local:')&&result.productId) s.ids[task.target]=result.productId;
          s.catalog=catalog;s.tasks=s.tasks.filter(t=>t.id!==task.id);s.syncedAt=new Date().toISOString();
          await this.storage.save(s);this.changed();
        } catch(e) {await this.storage.save(s);throw e;}
      }
      if(me.permissions.includes('catalog.read')) {
        s.catalog=await this.transport('/api/catalog/products');s.options=await this.transport('/api/catalog/options');s.syncedAt=new Date().toISOString();
      } else {s.catalog=[];s.options={categories:[],brands:[]};}
      await this.pullWorkerData(s,me);
    });
  }
  private async pullWorkerData(s:StockState,me:any){
    if(!me.permissions.includes('worker.read')){s.workerProducts=[];s.workerRequests=[];s.workerOptions={categories:[]};return;}
    const products=await this.transport('/api/workers/products'),requests=await this.transport('/api/workers/requests'),options=await this.transport('/api/workers/options');
    s.workerProducts=products;s.workerRequests=requests;s.workerOptions=options;s.syncedAt=new Date().toISOString();
  }
}

export function projectedWorkerProducts(s:StockState){
 return (s.workerProducts||[]).map(row=>{const waiting=s.tasks.filter(t=>t.path==='/api/workers/sales'&&t.target===row.inventory_balance_id&&t.status==='queued').reduce((n,t)=>n+t.body.quantity,0);return {...row,pending_sold:waiting,device_available:Math.max(0,Number(row.available)-waiting)};});
}

export function projectedCatalog(s:StockState){
  const rows=structuredClone(s.catalog);
  for(const t of s.tasks){
    if(!/^\/api\/catalog\/products(?:\/[^/]+)?$/.test(t.path)) continue;
    const b=t.body,old=rows.find(p=>p.id===t.target);
    const p={...old,id:t.target,sku:b.sku,name_ar:b.nameAr,name_en:b.nameEn,description_ar:b.descriptionAr,description_en:b.descriptionEn,category_code:b.categoryCode,category_ar:b.categoryAr,category_en:b.categoryEn,brand:b.brand,status:b.status,media:old?.media||[],pending:true,
      variants:b.variants.map((v:any,i:number)=>({...old?.variants?.find((o:any)=>o.id===v.id),id:v.id||`local:${t.id}:${i}`,color:v.color,size_label:v.size,size_system:v.sizeSystem,current_cost:v.cost,selling_price:v.price,status:v.status,on_hand:old?.variants?.find((o:any)=>o.id===v.id)?.on_hand||0,reserved:old?.variants?.find((o:any)=>o.id===v.id)?.reserved||0,allocated:old?.variants?.find((o:any)=>o.id===v.id)?.allocated||0,available:old?.variants?.find((o:any)=>o.id===v.id)?.available||0}))};
    if(old)rows[rows.indexOf(old)]=p;else rows.unshift(p);
  }
  for(const t of s.tasks){
    const p=rows.find(p=>p.id===t.target||p.id===s.ids[t.target]);if(!p||!t.path.includes('/media'))continue;
    const image=t.headers?.['X-Image-Id'];
    if(t.body?.photoData&&!p.media.some((m:any)=>m.id===image))p.media.push({id:image,url:t.body.photoData,is_primary:!p.media.length});
  }
  return rows;
}

// One encrypted snapshot per account. Keys are non-exportable and live in app-private IndexedDB.
export async function stockVault(account:string):Promise<Storage>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('bouzid-stock-v2',1);
    req.onupgradeneeded=()=>{req.result.createObjectStore('records');};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  const read=(key:string)=>new Promise<any>((resolve,reject)=>{const req=db.transaction('records').objectStore('records').get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
  const write=(key:string,value:any)=>new Promise<void>((resolve,reject)=>{const tx=db.transaction('records','readwrite');tx.objectStore('records').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
  let key:CryptoKey=await read('key:'+account);
  if(!key){key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);await write('key:'+account,key);}
  const aad=new TextEncoder().encode(account);
  return {
    load:async()=>{const record=await read('state:'+account);if(!record)return emptyStock(account);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:aad},key,record.bytes);return JSON.parse(new TextDecoder().decode(plain));},
    save:async(state)=>{if(state.account!==account)throw new Error('Account mismatch');const iv=crypto.getRandomValues(new Uint8Array(12));const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,new TextEncoder().encode(JSON.stringify(state)));await write('state:'+account,{iv,bytes});}
  };
}
