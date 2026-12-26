'use strict';
const fs=require('fs');const path=require('path');const assert=require('assert/strict');const cp=require('child_process');const execute=require('util').promisify(cp.execFile);
module.exports=async({app,window,manager,spotify,history,spotifyHistory,capabilities})=>{
 const root=process.env.QUARTZ_TEST_ROOT;const url='https://open.spotify.com/playlist/6rpT9aoAznrzvh9DrDwxDH';
 const report={version:app.getVersion(),started:new Date().toISOString(),url,results:[],passed:false};const js=s=>window.webContents.executeJavaScript(s,true);
 const wait=async(fn,ms=300000)=>{const end=Date.now()+ms;while(!await fn()){if(Date.now()>end)throw Error('Spotify live test timed out');await new Promise(r=>setTimeout(r,200));}};
 const frame=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const capture=async name=>{await frame();fs.mkdirSync(path.join(root,'release'),{recursive:true});fs.writeFileSync(path.join(root,'release',name),(await window.webContents.capturePage()).toPNG());};
 try{
 await wait(()=>js('document.getElementById("tools-footer").textContent!=="Checking tools…"'),10000);assert.equal(capabilities().mediaReady,true);assert.equal(capabilities().spotifyReady,true);
 await js('document.querySelector("[data-view=spotify]").click();document.getElementById("spotify-links").value='+JSON.stringify(url)+';document.getElementById("spotify-load").click()');
 await wait(()=>js('!document.getElementById("spotify-load").disabled'),180000);
 const collection=await js('spotifyState.collection');assert.ok(collection,await js('document.getElementById("spotify-notice").textContent'));assert.equal(collection.count,32);report.importedTracks=collection.count;report.collection=collection.title;assert.equal(manager.jobs.size,0);
 await capture('Spotify-import-preview.png');
 await js('document.getElementById("spotify-select-all").click();document.querySelectorAll("#spotify-track-list input")[0].click();document.querySelectorAll("#spotify-track-list input")[1].click();document.getElementById("spotify-format").value="mp3";document.getElementById("spotify-download").click()');
 await wait(()=>spotify.jobs.size===2,10000);await wait(()=>spotify.snapshot().every(j=>['complete','attention'].includes(j.state)),420000);
 for(const job of spotify.jobs.values()){
 assert.equal(job.state,'complete',job.message);assert.equal(job.source,'Spotify');assert.ok(job.filePath.includes(path.sep+'Spotify'+path.sep));assert.equal(path.extname(job.filePath),'.mp3');const stat=fs.statSync(job.filePath);assert.ok(stat.size>100000);
 const tools=capabilities();const probe=JSON.parse((await execute(path.join(tools.ffmpegPath,'ffprobe.exe'),['-v','error','-show_entries','format=duration,size:format_tags:stream=codec_type,codec_name','-of','json',job.filePath],{windowsHide:true,timeout:20000})).stdout);
 assert.ok(probe.streams.some(s=>s.codec_type==='audio'&&s.codec_name==='mp3'));assert.ok(Number(probe.format.duration)>10);assert.equal(probe.format.tags.title,job.song.name);assert.ok(probe.format.tags.artist.includes(job.song.artists[0]));
 await execute(path.join(tools.ffmpegPath,'ffmpeg.exe'),['-v','error','-xerror','-i',job.filePath,'-map','0:a:0','-f','null','-'],{windowsHide:true,timeout:180000,maxBuffer:2000000});
 assert.ok((await spotifyHistory.getHistory()).some(h=>h.filePath===job.filePath));report.results.push({title:job.title,url:job.url,matchedUrl:job.matchedUrl,filePath:job.filePath,bytes:stat.size,probe,fullDecodePassed:true,historyRecorded:true});
 }
 assert.equal(manager.jobs.size,0);assert.equal((await history.getHistory()).length,0);assert.equal((await spotifyHistory.getHistory()).length,2);report.videoQueueAndHistorySeparate=true;
 await frame();await capture('Spotify-downloads-preview.png');await js('document.querySelector("main").scrollTop=0');await capture('Spotify-section-preview.png');report.passed=true;
 }catch(error){report.error=error.message;report.jobs=spotify.snapshot();}finally{fs.mkdirSync(path.join(root,'release'),{recursive:true});fs.writeFileSync(path.join(root,'release','spotify-live-results.json'),JSON.stringify(report,null,2));app.exit(report.passed?0:1);}
};