const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('kokoro',Object.freeze({
  connect:()=>ipcRenderer.invoke('kokoro:connect'),
  request:(operation,args={})=>ipcRenderer.invoke('kokoro:request',operation,args),
  minimize:()=>ipcRenderer.send('kokoro:minimize'),
  maximize:()=>ipcRenderer.send('kokoro:maximize'),
  close:()=>ipcRenderer.send('kokoro:close'),
  onRefresh:callback=>{const listener=()=>callback();ipcRenderer.on('kokoro:refresh',listener);return()=>ipcRenderer.removeListener('kokoro:refresh',listener);}
}));
