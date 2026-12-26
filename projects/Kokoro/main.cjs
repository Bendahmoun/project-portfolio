const {app,BrowserWindow,ipcMain,session,Menu,Tray,nativeImage}=require('electron');
const fs=require('node:fs');const path=require('node:path');const {spawn}=require('node:child_process');const readline=require('node:readline');
const {allowedOperation,trustedSender,allowedNetwork,assetPath}=require('./policy.cjs');
const {graphPolicy,readSolarAssets,solarDocument}=require('./graph-document.cjs');
const config=JSON.parse(fs.readFileSync(path.join(__dirname,'app-config.json'),'utf8'));
const ORIGIN=config.origin;const ENTRY=ORIGIN+'/kokoro/index.html';
const background=process.argv.includes('--background');
const review=process.argv.includes('--review');const reviewDir=process.env.KOKORO_REVIEW_DIR;
if(review&&reviewDir){fs.mkdirSync(reviewDir,{recursive:true});fs.writeFileSync(path.join(reviewDir,'launch.json'),JSON.stringify({status:'STARTING',stage:'desktop runtime'}));}
app.setName('Kokoro');app.setAppUserModelId('Ayoub.Kokoro.SecondBrain');
app.setPath('userData',path.join(app.getPath('appData'),'Kokoro'));
let win,tray,worker,serial=0,quitting=false,connectPromise=null,renewal,currentExpiry=0;
const pending=new Map();let browserSession;
const icon=nativeImage.createFromPath(path.join(__dirname,'assets','icon.png'));
if(!review&&!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',(_event,argv)=>{if(!argv.includes('--background')&&win){win.show();win.focus();}});
 app.whenReady().then(launch).catch(error=>{if(review&&reviewDir)fs.writeFileSync(path.join(reviewDir,'launch.json'),JSON.stringify({status:'FAILED',stage:'desktop launch',error_name:error.name,error_code:error.code||null}));app.quit();});
}
function startWorker(){
 worker=spawn(config.python,['-I','-B',path.join(__dirname,'bridge.py')],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONIOENCODING:'utf-8'}});
 // Errors never log request bodies, credentials or private notes.
 worker.stderr.on('data',()=>{});
 readline.createInterface({input:worker.stdout}).on('line',line=>{
  let response;try{response=JSON.parse(line);}catch{return;}
  const p=pending.get(response.id);if(!p)return;pending.delete(response.id);clearTimeout(p.timer);
  if(response.ok)p.resolve(response.result);else p.reject(new Error(response.error||'Your brain is unavailable.'));
 });
 worker.on('error',rejectPending);worker.on('exit',rejectPending);
}
function rejectPending(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('Your brain connection stopped. Reopen Kokoro to reconnect.'));}pending.clear();}
function call(op,args={}){return new Promise((resolve,reject)=>{
 if(!worker||worker.exitCode!==null)return reject(new Error('Reopen Kokoro to reconnect.'));
 const id=++serial;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('Your brain is taking longer than expected. Please retry.'));},180000);
 pending.set(id,{resolve,reject,timer});worker.stdin.write(JSON.stringify({id,op,args})+'\n');
});}
async function connect(){
 if(connectPromise)return connectPromise;
 connectPromise=(async()=>{
  const auth=await call('authenticate');
  if(auth.origin!==ORIGIN||typeof auth.cookie!=='string')throw Error('Your brain identity could not be verified.');
  await browserSession.cookies.set({url:ORIGIN,name:'second_brain_owner',value:auth.cookie,httpOnly:true,sameSite:'strict',path:'/'});
  currentExpiry=Date.parse(auth.expires_at);
  // Session partition is in-memory; no persistent passwords, codes or cookies.
  return {origin:ORIGIN,project_id:config.project_id,expires_at:auth.expires_at};
 })();try{return await connectPromise;}finally{connectPromise=null;}
}
async function launch(){
 Menu.setApplicationMenu(null);
 browserSession=session.fromPartition('kokoro-owner-memory',{cache:false});
 await browserSession.setProxy({mode:'direct'});
 browserSession.setPermissionRequestHandler((_web,_permission,callback)=>callback(false));
 browserSession.setPermissionCheckHandler(()=>false);
 browserSession.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!allowedNetwork(details.url,ORIGIN)}));
 const rendererRoot=path.join(__dirname,'renderer');
 readSolarAssets(path.join(rendererRoot,'solar'));
 browserSession.protocol.handle('http',async req=>{
  if(!allowedNetwork(req.url,ORIGIN))return new Response('Unavailable',{status:403});
  const asset=assetPath(req.url,ORIGIN,rendererRoot);
  if(asset){const ext=path.extname(asset);return new Response(fs.readFileSync(asset),{headers:{'Content-Type':{'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'}[ext],
   'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'",'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});}
  if(!new URL(req.url).pathname.startsWith('/ui/graph'))return new Response('Unavailable',{status:403});
  const response=await browserSession.fetch(req,{bypassCustomProtocolHandlers:true,credentials:'include'});
  if(new URL(req.url).pathname==='/ui/graph'&&response.ok){
   try{return new Response(solarDocument(await response.text()),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':graphPolicy,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});}
   catch{return new Response('Your solar view needs a fresh connection. Reconnect to your brain.',{status:503});}
  }return response;
 });
 startWorker();
 win=new BrowserWindow({width:1460,height:940,minWidth:960,minHeight:680,backgroundColor:'#0d121a',title:'Kokoro · My Second Brain',icon,frame:false,show:!review&&!background,webPreferences:{session:browserSession,preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,spellcheck:false,backgroundThrottling:!review}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(e,url)=>{if(url!==ENTRY)e.preventDefault();});
 win.webContents.on('will-frame-navigate',(event,details)=>{const url=typeof details==='string'?details:details?.url;if(url&&!allowedNetwork(url,ORIGIN))event.preventDefault();});
 win.webContents.on('will-attach-webview',event=>event.preventDefault());
 const trusted=event=>trustedSender(event,win,ENTRY);
 ipcMain.handle('kokoro:connect',async event=>{if(!trusted(event))throw Error('Unavailable');return connect();});
 ipcMain.handle('kokoro:request',async(event,operation,args)=>{if(!trusted(event)||!allowedOperation(operation)||!args||typeof args!=='object'||JSON.stringify(args).length>750000)throw Error('Unavailable');if(currentExpiry&&Date.now()>currentExpiry-60000)await connect();return call(operation,args);});
 for(const action of ['minimize','maximize','close'])ipcMain.on('kokoro:'+action,event=>{if(!trusted(event))return;if(action==='minimize')win.minimize();if(action==='maximize')win.isMaximized()?win.unmaximize():win.maximize();if(action==='close')win.close();});
 if(!review){tray=new Tray(icon);tray.setToolTip('Kokoro · Your shared Second Brain');tray.setContextMenu(Menu.buildFromTemplate([{label:'Open Kokoro',click:()=>{win.show();win.focus();}},{type:'separator'},{label:'Quit Kokoro (brain stays available)',click:()=>{quitting=true;app.quit();}}]));tray.on('double-click',()=>{win.show();win.focus();});}
 win.on('close',event=>{if(!quitting&&!review){event.preventDefault();win.hide();}});
 await win.loadURL(ENTRY);
 if(review)win.showInactive();
 renewal=setInterval(async()=>{if(!win||win.isDestroyed()||!win.isVisible())return;try{await connect();win.webContents.send('kokoro:refresh');}catch{}},45*60*1000);
 if(review)await runReview();
}
async function runReview(){
 const results={format:'kokoro-desktop-review-v1',checks:[],errors:[],actual_bend4_verified:false,juyodo_app_connected:false};
 try{
  const wait=async expression=>{for(let i=0;i<160;i++){if(await win.webContents.executeJavaScript(expression))return;await new Promise(r=>setTimeout(r,500));}throw Error('Review timed out');};
  await wait("document.body.dataset.ready==='true'");
  const read=await win.webContents.executeJavaScript('window.kokoroReviewSummary()');
  results.checks.push({check:'Windows owner auto-sign-in and real API reads',...read});
  await wait("!!document.querySelector('#graphFrame').contentDocument?.querySelector('svg[aria-label=\"Memory graph\"]')");
  await wait(`document.querySelector('#graphFrame').contentDocument?.querySelectorAll('[data-node]').length===${Math.min(read.notes,100)}`);
  const graph=await win.webContents.executeJavaScript("({nodes:document.querySelector('#graphFrame').contentDocument.querySelectorAll('[data-node]').length,projects:document.querySelector('#graphFrame').contentDocument.querySelectorAll('[data-project]').length})");
  if(graph.nodes!==Math.min(read.notes,100)||graph.projects!==1)throw Error('Incomplete graph');
  results.checks.push({check:'Authenticated live 3D graph renders all current notes',...graph});
  const garden=await win.webContents.executeJavaScript("(()=>{const d=document.querySelector('#graphFrame').contentDocument,worlds=[...d.querySelectorAll('[data-subject]')];return{moonGarden:!!d.querySelector('[data-solar-system]'),stars:Number(d.querySelector('.starfield')?.dataset.starCount||0),moons:d.querySelectorAll('[data-orb-kind=moon]').length,suns:d.querySelectorAll('[data-orb-kind=sun]').length,subjects:worlds.length,distinctColors:new Set(worlds.map(w=>w.dataset.subjectColor)).size,agents:d.querySelectorAll('[data-client]').length,orbitPaths:d.querySelectorAll('.orbit-guide').length};})()");
  if(!garden.moonGarden||garden.stars!==1000||garden.moons!==1||garden.suns!==0||garden.agents!==read.agents||!garden.subjects||garden.distinctColors!==garden.subjects)throw Error('Incomplete moon garden');
  results.checks.push({check:'Authenticated moon garden, subject planets and animated depth starfield',...garden});
  await wait("(()=>{const d=document.querySelector('#graphFrame').contentDocument;return d.querySelectorAll('.planet-texture[data-material-ready=true]').length===d.querySelectorAll('[data-subject]').length+1;})()");
  const materials=await win.webContents.executeJavaScript("(()=>{const d=document.querySelector('#graphFrame').contentDocument;return{rendered:d.querySelectorAll('.planet-texture[data-material-ready=true]').length,errors:d.querySelectorAll('.planet-texture[data-material-ready=error]').length};})()");
  if(materials.errors)throw Error('Surface material failed to decode');results.checks.push({check:'Offline spherical planetary materials render in the installed app',...materials});
  fs.mkdirSync(reviewDir,{recursive:true});
  await new Promise(r=>setTimeout(r,1500));fs.writeFileSync(path.join(reviewDir,'kokoro-graph.png'),(await win.webContents.capturePage()).toPNG());
  for(const page of ['Notes','Files','Agents','Review','Settings']){
   await win.webContents.executeJavaScript(`window.kokoroReviewNavigate(${JSON.stringify(page)})`);
   await new Promise(r=>setTimeout(r,800));
   const info=await win.webContents.executeJavaScript('window.kokoroReviewSummary()');results.checks.push({check:page,...info});
   fs.writeFileSync(path.join(reviewDir,'kokoro-'+page.toLowerCase()+'.png'),(await win.webContents.capturePage()).toPNG());
  }
  await win.webContents.executeJavaScript("window.kokoroReviewOpenFirstNote()");await wait("!!document.querySelector('#detailContent').textContent");
  await new Promise(r=>setTimeout(r,800));
  fs.writeFileSync(path.join(reviewDir,'kokoro-note-detail.png'),(await win.webContents.capturePage()).toPNG());
  results.checks.push({check:'Full approved note and citation detail',...await win.webContents.executeJavaScript('window.kokoroReviewSummary()')});
  if(await win.webContents.executeJavaScript('window.kokoroReviewOpenInferredProposal()')){
   const confirmation=await win.webContents.executeJavaScript("({notice:document.querySelector('#detailEvidence').textContent.includes('original sources and uncertainty remain attached'),unchecked:!document.querySelector('#detailEvidence input').checked,approvalDisabled:document.querySelector('#detailActions button').disabled})");
   if(!confirmation.notice||!confirmation.unchecked||!confirmation.approvalDisabled)throw Error('Incomplete owner confirmation');
   results.checks.push({check:'Inferred suggestion shows confirmation and waits for owner approval',...confirmation,live_approval_performed:false});
   await new Promise(r=>setTimeout(r,800));fs.writeFileSync(path.join(reviewDir,'kokoro-owner-confirmation.png'),(await win.webContents.capturePage()).toPNG());
  }
  const injection=await win.webContents.executeJavaScript("window.kokoroReviewLiteralText('<img src=x onerror=alert(1)>')");results.checks.push({check:'Untrusted note text remains literal',passed:injection});
  results.status='PASS';
 }catch{results.status='FAIL';results.errors.push('A desktop check failed; no private errors or credentials were recorded.');try{results.diagnostic=await win.webContents.executeJavaScript("({ready:document.body.dataset.ready,graphPrepared:document.querySelector('#graphFrame')?.contentDocument?.documentElement?.dataset.kokoroPrepared,nodes:document.querySelector('#graphFrame')?.contentDocument?.querySelectorAll('[data-node]').length})");if(reviewDir){fs.mkdirSync(reviewDir,{recursive:true});fs.writeFileSync(path.join(reviewDir,'review-failure.png'),(await win.webContents.capturePage()).toPNG());}}catch{}}
 finally{if(reviewDir){fs.mkdirSync(reviewDir,{recursive:true});fs.writeFileSync(path.join(reviewDir,'review.json'),JSON.stringify(results,null,2));}quitting=true;app.quit();}
}
app.on('before-quit',()=>{quitting=true;clearInterval(renewal);if(worker){worker.stdin.end();worker.kill();}rejectPending();});
app.on('window-all-closed',()=>{if(quitting||review)app.quit();});

