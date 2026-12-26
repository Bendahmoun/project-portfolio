'use strict';
const {spawn}=require('child_process');const {EventEmitter}=require('events');const path=require('path');const readline=require('readline');const crypto=require('crypto');const {windowsEnvironment}=require('./external-browser');
class WebViewHost extends EventEmitter {
 constructor({executable,profile,parent='0',qa=false}){
  super();this.pending=new Map();this.closed=false;this.closing=false;this.failed=false;this.runtime='';
  const env=windowsEnvironment();
  this.child=spawn(executable,[profile,String(parent),...(qa?['--qa']:[])],{windowsHide:true,stdio:['pipe','pipe','pipe'],cwd:path.dirname(executable),env});
  this.ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{reject(Error('The Microsoft WebView2 browser did not start.'));this.close();},30000);this.once('ready',s=>{clearTimeout(timer);resolve(s);});this.once('failure',e=>{clearTimeout(timer);reject(e);});});
  // A pipe can fail after a successful write or while the native window is closing.
  // Handle stream errors as well as write callbacks; otherwise Electron shows an uncaught EPIPE dialog.
  const disconnect=()=>this.disconnect(Error('The browser connection closed. Reopen it to continue.'));
  this.child.stdin.on('error',disconnect);this.child.stdout.on('error',disconnect);this.child.stderr.on('error',disconnect);
  this.child.on('error',e=>this.disconnect(e));
  this.child.on('exit',()=>{this.closed=true;this.closing=true;this.rejectPending(Error('The browser closed. Open it again to continue.'));this.emit('failure',Error('The browser closed.'));this.emit('closed');});
  this.child.stderr.on('data',()=>{});
  const reader=readline.createInterface({input:this.child.stdout});reader.on('error',disconnect);
  reader.on('line',line=>{let msg;try{msg=JSON.parse(line);}catch{return;}
   if(msg.id){const request=this.pending.get(msg.id);if(!request)return;this.pending.delete(msg.id);clearTimeout(request.timer);msg.ok?request.resolve(msg.value):request.reject(Error(msg.error||'Browser action could not finish.'));return;}
   if(msg.eventName==='ready'){this.runtime=msg.runtime;this.emit('ready',msg);}else if(msg.eventName==='fatal')this.disconnect(Error(msg.message));else this.emit('event',msg);
  });
 }
 rejectPending(error){for(const {reject,timer}of this.pending.values()){clearTimeout(timer);reject(error);}this.pending.clear();}
 disconnect(error){if(this.closed||this.failed)return;this.failed=true;this.rejectPending(error);this.emit('failure',error);try{this.child.kill();}catch{}}
 async request(op,values={}){
  await this.ready;
  if(this.closed||this.failed||this.closing&&op!=='close'||this.child.stdin.destroyed||!this.child.stdin.writable)throw Error('The browser is closed. Reopen it to continue.');
  return new Promise((resolve,reject)=>{
   const id=crypto.randomUUID();const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('The browser took too long to respond.'));},20000);this.pending.set(id,{resolve,reject,timer});
   try{this.child.stdin.write(JSON.stringify({...values,op,id})+'\n',e=>{if(e){clearTimeout(timer);this.pending.delete(id);reject(Error('The browser connection closed.'));this.disconnect(e);}});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(Error('The browser connection closed.'));this.disconnect(e);}
  });
 }
 close(){
  if(this.closed||this.closing)return;this.closing=true;
  this.request('close').catch(()=>{});
  const timer=setTimeout(()=>{if(!this.closed){try{this.child.kill();}catch{}}},2500);timer.unref();
 }
}
module.exports={WebViewHost};
