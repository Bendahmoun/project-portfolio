'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const channels=new Set(['video-state','video-configure','video-clear','video-preview','video-enqueue','video-share','module-open','save-background','connection-status','connection-attach','connection-start','connection-stop','connection-api','connection-folder','delivery-status','delivery-configure','delivery-retry','open-browser','browser-request-download','browser-state','browser-navigate','browser-action','browser-sessions','browser-forget','browser-media-preview','browser-media-enqueue','copy-download-link','remove-download','save-theme','bootstrap','spotify-inspect','spotify-enqueue','spotify-action','spotify-history','spotify-clear','spotify-show-file','spotify-open-folder','parse-links','enqueue','preview','job-action','clear-finished','history','clipboard','select-folder','save-browser','open-folder','show-file','open-page','install-tools','update-engine','window-action']);
const startupTheme=process.argv.find(a=>a.startsWith('--quartz-theme='))?.split('=')[1]==='light'?'light':'dark';
contextBridge.exposeInMainWorld('quartz',{
  startupTheme,
  call:(channel,...args)=>channels.has(channel)?ipcRenderer.invoke(channel,...args):Promise.resolve({ok:false,message:'This action is unavailable.'}),
  on:(channel,callback)=>{if(!['video-state','delivery-state','delivery-error','browser-download-request','browser-state','browser-theme','job','jobs','spotify-job','spotify-jobs','tool-status'].includes(channel))return;const listener=(_event,value)=>callback(value);ipcRenderer.on(channel,listener);return()=>ipcRenderer.removeListener(channel,listener);}
});
