/* Runs in the isolated extension world. Never reads cookies, forms or passwords. */
(()=>{
 if(globalThis.__kizunaDetector)return;globalThis.__kizunaDetector=true;
 const api=globalThis.browser||globalThis.chrome,seen=new Set();let pending=[],timer;
 function kind(raw){try{const u=new URL(raw,location.href);if(!/^https?:$/.test(u.protocol))return'';if(/\.(mp4|webm|mov)$/i.test(u.pathname))return'Video';if(/\.m3u8$/i.test(u.pathname))return'HLS stream';if(/\.mpd$/i.test(u.pathname))return'DASH stream';}catch{}return'';}
 function found(raw,knownKind=''){try{const u=new URL(raw,location.href);if(!/^https?:$/.test(u.protocol))return;u.hash='';const type=kind(u.href)||knownKind;if(!type||seen.has(u.href))return;seen.add(u.href);if(seen.size>2000)seen.delete(seen.values().next().value);pending.push({mediaUrl:u.href,kind:type,title:document.title.slice(0,300)});if(pending.length>160)pending.shift();clearTimeout(timer);timer=setTimeout(flush,350);}catch{}}
 function flush(){if(!pending.length)return;const items=pending.splice(0,20);api.runtime.sendMessage({type:'media',items}).catch(()=>{});if(pending.length)timer=setTimeout(flush,500);}
 function scan(){for(const video of document.querySelectorAll('video')){if(video.mediaKeys)continue;const src=video.currentSrc||video.src;if(src&&!src.startsWith('blob:'))found(src,'Video');for(const source of video.querySelectorAll('source[src]'))found(source.src,'Video');}for(const source of document.querySelectorAll('a[href]')){if(kind(source.href))found(source.href);}for(const entry of performance.getEntriesByType('resource'))if(kind(entry.name))found(entry.name);}
 let scanTimer;const schedule=()=>{if(scanTimer)return;scanTimer=setTimeout(()=>{scanTimer=null;scan();},500);};
 new MutationObserver(schedule).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['src','href']});
 document.addEventListener('loadedmetadata',schedule,true);document.addEventListener('play',schedule,true);document.addEventListener('encrypted',e=>{if(e.target instanceof HTMLMediaElement)e.target.dataset.kizunaProtected='true';},true);
 try{new PerformanceObserver(entries=>{for(const e of entries.getEntries())if(kind(e.name))found(e.name);}).observe({type:'resource',buffered:true});}catch{}
 let last=location.href;setInterval(()=>{if(last!==location.href){last=location.href;seen.clear();pending=[];}scan();},3000);scan();
})();
