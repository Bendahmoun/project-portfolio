'use strict';
const fs=require('node:fs'),path=require('node:path');const {spawn}=require('node:child_process');
const {normalizeUrl}=require('./core');const {userError}=require('./video-service.cjs');
class Sharing{
 constructor({resolve,shell,dialog,clipboard,window,helper,platform=process.platform,shareMenu,inspectPath=()=>{}}){Object.assign(this,{resolve,shell,dialog,clipboard,window,helper,platform,shareMenu,inspectPath});this.children=new Set();}
 async item(section,id){const {item,job}=await this.resolve(section,id);if(job&&job.state!=='complete')throw userError('Finish downloading before sharing.');return item;}
 async file(item){if(!item.filePath)throw userError('This video has no saved file.');const stat=await fs.promises.lstat(item.filePath).catch(()=>null);if(!stat?.isFile()||!stat.size||stat.isSymbolicLink())throw userError('The saved file is missing or unavailable.');return item.filePath;}
 async share(section,id,action){const item=await this.item(section,id),title=String(item.title||'Kizuna video').slice(0,200);
  if(action==='copy'){await this.clipboard.writeText(normalizeUrl(item.url));return{message:'Original link copied'};}
  if(['whatsapp','telegram'].includes(action)){const url=normalizeUrl(item.url);await this.shell.openExternal(action==='whatsapp'?'https://wa.me/?text='+encodeURIComponent(title+'\n'+url):'https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent(title));return{message:'Choose a recipient and confirm in the sharing app'};}
  if(action==='export'){const source=await this.file(item);const result=await this.dialog.showSaveDialog(this.window(),{title:'Save a copy to share',defaultPath:path.basename(source)});if(result.canceled)return{message:'Cancelled'};if(path.resolve(source).toLowerCase()===path.resolve(result.filePath).toLowerCase())throw userError('Choose a different destination for the copy.');await this.inspectPath(result.filePath);const target=await fs.promises.lstat(result.filePath).catch(e=>{if(e.code==='ENOENT')return null;throw e;});const sourceStat=await fs.promises.stat(source);if(target&&(!target.isFile()||target.isSymbolicLink()||target.dev===sourceStat.dev&&target.ino===sourceStat.ino))throw userError('Choose a separate regular file for the copy.');await fs.promises.copyFile(source,result.filePath);return{message:'Copy saved · original kept'};}
  if(!['file','link'].includes(action))throw userError('Choose a sharing option.');
  const value=action==='file'?await this.file(item):normalizeUrl(item.url);
  if(this.platform==='darwin'&&this.shareMenu){new this.shareMenu(action==='file'?{filePaths:[value]}:{urls:[value]}).popup({window:this.window()});return{message:'Sharing menu opened'};}
  if(this.platform!=='win32'||!fs.existsSync(this.helper)){if(action==='file')this.shell.showItemInFolder(value);else await this.clipboard.writeText(value);return{message:action==='file'?'Drag the selected file into your sharing app':'Original link copied'};}
  await new Promise((resolve,reject)=>{const child=spawn(this.helper,[action,value,title],{windowsHide:true,stdio:['ignore','pipe','pipe']});this.children.add(child);let ready=false,err='';const timeout=setTimeout(()=>{if(!ready){child.kill();reject(userError('Windows sharing took too long. Try Save a copy.'));}},15000);child.stdout.on('data',data=>{if(String(data).includes('SHARE_UI_OPENED')){ready=true;clearTimeout(timeout);resolve();}});child.stderr.on('data',data=>{err=(err+data).slice(-1000);});child.on('error',()=>{clearTimeout(timeout);reject(userError('Windows sharing is unavailable. Try Save a copy.'));});child.on('exit',()=>{this.children.delete(child);clearTimeout(timeout);if(!ready)reject(userError(err||'Windows sharing could not open. Try Save a copy.'));});});return{message:'Windows sharing opened · choose an app and recipient'};
 }
 close(){for(const child of this.children)child.kill();this.children.clear();}
}
module.exports={Sharing};
