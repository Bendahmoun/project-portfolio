'use strict';
const {EventEmitter} = require('events');
const {StringDecoder} = require('string_decoder');
const fs = require('fs'); const path = require('path'); const crypto = require('crypto');
const {needsSocialSession,accessError}=require('./browser-support');
const {identity,atomic}=require('./video-service.cjs');
const {videoQualities, normalizeUrl, parseLinks, sourceName, cleanOptions, classifyFailure, buildDownloadArgs, buildMetadataArgs} = require('./core');
class DownloadManager extends EventEmitter {
  constructor({engine, folder, tools = {}, history, concurrency = 2, authentication = null, stateFile='', delay = ms => new Promise(r => setTimeout(r, ms))}) {
    super();this.authentication=authentication;this.contexts=new Map(); this.engine = engine; this.folder = folder; this.tools = tools; this.history = history;
    this.concurrency = Math.max(1, Math.min(3, Number(concurrency) || 2)); this.delay = delay;
    this.jobs = new Map(); this.active = new Map(); this.closed = false; this.metadataRequests = new Set();
    this.stateFile=stateFile;this.persistTimer=null;
  }
  snapshot() { return [...this.jobs.values()].map(({controller, ...job}) => ({...job})); }
  notify(job) { this.emit('changed', {...job});this.persistSoon(); }
  persistSoon(){if(!this.stateFile||this.persistTimer||this.closed)return;this.persistTimer=setTimeout(()=>{this.persistTimer=null;this.persist();},500);}
  persist(){if(this.stateFile)try{atomic(this.stateFile,{jobs:this.snapshot(),contexts:[...this.contexts]});}catch(error){this.emit('diagnostic',{message:'Queue could not be saved: '+error.message});}}
  restore(){if(!this.stateFile)return;try{const saved=JSON.parse(fs.readFileSync(this.stateFile,'utf8'));for(const item of (saved.jobs||[]).slice(0,500)){normalizeUrl(item.url);if(typeof item.id!=='string'||!Array.isArray(item.files))continue;const job={...item,options:cleanOptions(item.options)};if(!['complete','cancelled','attention','paused'].includes(job.state)){job.state='paused';job.message='App reopened · resume when ready';}this.jobs.set(job.id,job);}for(const[id,context]of(saved.contexts||[])){if(this.jobs.has(id)&&context&&normalizeUrl(context.pageUrl)&&normalizeUrl(context.mediaUrl))this.contexts.set(id,context);}}catch{} }
  async request(url,context,mode,fn){const request={targetUrl:context?.preferPage?url:context?.mediaUrl||url,referer:context&&!context.preferPage?context.pageUrl||'':'',twitterApi:mode==='syndication'?'syndication':'',youtubeClient:mode==='embedded'?'web_embedded,android':mode==='android'?'android':''};if(!context?.publicOnly&&this.authentication&&(mode==='session'||context&&!context.preferPage))return this.authentication.withRequest(url,context,request,fn);return fn(request);}
  async metadata(url, rawOptions, context=null) {
    const safe=normalizeUrl(url),options=cleanOptions(rawOptions),ac=new AbortController();this.metadataRequests.add(ac);let mode=context&&!context.preferPage?'session':sourceName(safe)==='YouTube'?'embedded':'public',browser='',networkRetries=0;const tried=new Set([mode]);
    try{for(let attempt=0;attempt<6;attempt++){
      if(this.closed||ac.signal.aborted)throw new Error('cancelled');
      try{const output=await this.request(safe,context,mode,request=>this.engine.execPromise(buildMetadataArgs(safe,{...options,browser},this.tools,request),{shell:false,windowsHide:true,timeout:60000,maxBuffer:32*1024*1024,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}},ac.signal));const info=JSON.parse(output);if(info?.has_drm===true||(info?.formats?.length&&info.formats.every(f=>f.has_drm===true)))throw new Error('DRM protected content');if(!info||!info.id)throw new Error('No downloadable video found');const entries=(info.entries||[]).filter(Boolean);return{url:safe,title:context?.kind==='Page video'?(info.title||context.title||info.id):(context?.title||info.title||info.id),thumbnail:context?'':info.thumbnail||'',source:sourceName(safe),duration:info.duration||0,playlist:options.playlist&&entries.length>0,count:entries.length,formats:videoQualities(info,this.tools).map(f=>f.height),qualities:videoQualities(info,this.tools)};
      }catch(error){const r=classifyFailure(error),social=needsSocialSession(error,safe);if(ac.signal.aborted)throw error;if(context?.publicOnly){if(r.code==='network'&&r.retry&&networkRetries++<2&&attempt<5){await this.delay(400*networkRetries);continue;}throw error;}
        if((r.code==='login'||mode==='embedded'&&r.code==='format')&&sourceName(safe)==='YouTube'&&!tried.has('android')){mode='android';browser='';tried.add(mode);continue;}
        if((!context||context.preferPage)&&social&&sourceName(safe)==='X / Twitter'&&!tried.has('syndication')&&!tried.has('session')&&!browser){mode='syndication';tried.add(mode);continue;}
        if((!context||context.preferPage)&&(social||r.code==='login')&&!tried.has('session')&&this.authentication&&await this.authentication.available(safe)){mode='session';tried.add(mode);browser='';continue;}
        if((!context||context.preferPage)&&(social||r.code==='login'||mode==='android'&&r.code==='format')&&options.browser&&!browser&&!tried.has('external')){browser=options.browser;mode='external';tried.add(mode);continue;}
        if(r.code==='cookies')throw error;
        if(this.authentication&&(social||r.code==='cookies'||r.code==='login'))throw accessError(safe);
        if(!r.retry||networkRetries++>=2||attempt===5)throw error;await this.delay(400*networkRetries);
      }
    }throw accessError(safe);}finally{this.metadataRequests.delete(ac);}
  }
  enqueue(raw, rawOptions = {}, metadata = null, context = null) {
    if (this.closed) throw new Error('closed');
    const options = cleanOptions(rawOptions); const links = parseLinks(raw);
    if (this.jobs.size + links.length > 500) throw new Error('Queue full. Clear completed items first.');
    const added = [];
    for (const url of links) {
      const dedupeKey=identity(url,options,context);
      const duplicate=[...this.jobs.values()].find(j=>(j.dedupeKey||identity(j.url,j.options,this.contexts.get(j.id)))===dedupeKey&&(!['complete','cancelled','attention'].includes(j.state)||j.state==='complete'&&j.filePath&&fs.existsSync(j.filePath)));
      const saved=!duplicate&&this.history?.history?.find(h=>(h.dedupeKey===dedupeKey||!h.dedupeKey&&(!context||context.preferPage)&&h.url===url&&options.quality==='best'&&!options.playlist&&h.format===options.format)&&h.filePath&&fs.existsSync(h.filePath));
      if(saved){added.push({...saved,state:'complete',progress:100,message:'Already in your library',files:[saved.filePath],options});continue;}
      if (duplicate) { added.push(duplicate); continue; }
      const job = {id:crypto.randomUUID(), dedupeKey, url, source:sourceName(url), title:metadata?.url === url ? metadata.title : new URL(url).hostname,
        thumbnail:metadata?.url === url ? metadata.thumbnail : '', duration:metadata?.duration || 0,
        options:{...options}, folder:this.folder, state:'queued', progress:0, speed:'', attempts:0, fallback:0,
        message:'Waiting for a download slot', createdAt:Date.now(), filePath:'', files:[]};
      this.jobs.set(job.id, job);if(context)this.contexts.set(job.id,{...context}); added.push(job); this.notify(job);
    }
    this.pump(); return added;
  }
  pump() {
    if (this.closed) return;
    for (const job of this.jobs.values()) {
      if (this.active.size >= this.concurrency) break;
      if (job.state === 'queued') this.run(job);
    }
  }
  run(job) {
    const ac = new AbortController(); this.active.set(job.id, ac); job.state = 'downloading'; job.message = 'Connecting…'; this.notify(job);
    const go = async () => {
      let browser='',mode=this.contexts.has(job.id)&&!this.contexts.get(job.id)?.preferPage?'session':job.source==='YouTube'?'embedded':'public';const tried=new Set([mode]);
      try {
        await fs.promises.mkdir(job.folder, {recursive:true});
        for (;;) {
          if (ac.signal.aborted || this.closed) return;
          job.attempts++; job.state = 'downloading'; this.notify(job);
          try {
            await this.request(job.url,this.contexts.get(job.id),mode,request=>this.transfer(job,ac,browser,request));
            if (ac.signal.aborted || this.closed) return;
            // Never report completion from an exit code alone: verify the actual file.
            if (!job.filePath) throw new Error('savedFileMissing');
            let stat;
            try { stat = await fs.promises.stat(job.filePath); } catch(error) {
              if(error.code === 'ENOENT') throw new Error('savedFileMissing');
              throw error;
            }
            if (!stat.isFile() || stat.size === 0) throw new Error('savedFileMissing');
            if (this.history) await this.history.addDownload({title:job.title, url:job.url, filename:path.basename(job.filePath), filePath:job.filePath,
              fileSize:stat.size, format:path.extname(job.filePath).slice(1), thumbnail:job.thumbnail, duration:job.duration,dedupeKey:job.dedupeKey,options:job.options});
            job.state = 'complete'; job.progress = 100; job.speed = ''; job.message = job.options.playlist ? `Saved ${job.files.length} file${job.files.length === 1 ? '' : 's'}` : 'Saved to your computer';
            this.notify(job); return;
          } catch (error) {
            if (ac.signal.aborted || this.closed) return;
            const result = classifyFailure(error);
            const social=needsSocialSession(error,job.url);
            if(this.contexts.get(job.id)?.publicOnly){if(result.code==='network'&&result.retry&&job.attempts<3){job.state='retrying';job.message='Reconnecting to public video…';this.notify(job);await this.delay(750*job.attempts);continue;}job.state='attention';job.message=result.text;job.action=result.action;job.speed='';this.notify(job);return;}
            if((result.code==='login'||mode==='embedded'&&result.code==='format')&&job.source==='YouTube'&&!tried.has('android')){mode='android';browser='';tried.add(mode);job.message='Trying another public YouTube stream…';this.notify(job);continue;}
            if((!this.contexts.has(job.id)||this.contexts.get(job.id)?.preferPage)&&social&&job.source==='X / Twitter'&&!tried.has('syndication')&&!tried.has('session')&&!browser){mode='syndication';tried.add(mode);job.message='Trying the public video endpoint…';this.notify(job);continue;}
            if((!this.contexts.has(job.id)||this.contexts.get(job.id)?.preferPage)&&(social||result.code==='login')&&!tried.has('session')&&this.authentication&&await this.authentication.available(job.url)){mode='session';tried.add(mode);job.message='Using your in-app sign-in…';this.notify(job);continue;}
            if((!this.contexts.has(job.id)||this.contexts.get(job.id)?.preferPage)&&(social||result.code==='login'||mode==='android'&&result.code==='format')&&job.options.browser&&!browser&&!tried.has('external')){browser=job.options.browser;mode='external';tried.add(mode);job.message='Trying your selected browser login…';this.notify(job);continue;}
            if(result.code==='cookies'){job.state='attention';job.message=result.text;job.action='settings';job.speed='';this.notify(job);return;}
            if(this.authentication&&(social||result.code==='cookies'||result.code==='login')){job.state='attention';job.message=accessError(job.url).message;job.action='browser';job.speed='';this.notify(job);return;}
            if (result.retry && job.attempts < 3) {
              if (result.code === 'format') job.fallback = Math.min(2, job.fallback + 1);
              job.state = 'retrying'; job.message = `Reconnecting · attempt ${job.attempts + 1} of 3`; job.speed = ''; this.notify(job);
              await this.delay(750 * job.attempts); continue;
            }
            job.state = 'attention'; job.message = result.code === 'format' ? 'No compatible format could be saved. Update the engine, then retry.' : result.text;
            job.action = result.action; job.speed = ''; this.emit('diagnostic', {id:job.id, message:String(error?.message || error).slice(-6000)}); this.notify(job); return;
          }
        }
      } catch (error) {
        if (!ac.signal.aborted && !this.closed) { job.state='attention'; const r=classifyFailure(error); job.message=r.text; job.action=r.action; this.notify(job); }
      } finally { this.active.delete(job.id); this.pump(); }
    };
    void go();
  }
  transfer(job, ac, browser = job.options.browser, request = {}) {
    return new Promise((resolve, reject) => {
      const args = buildDownloadArgs(job.url, {...job.options,browser}, job.folder, this.tools, job.fallback, request);
      const process = this.engine.exec(args, {shell:false, windowsHide:true, env:{...global.process.env,ELECTRON_RUN_AS_NODE:'1'}}, ac.signal);
      let text = ''; let settled = false; const decoder = new StringDecoder('utf8');
      const finish = fn => value => { if (!settled) { settled = true; ac.signal.removeEventListener('abort', abort); fn(value); } };
      const done = finish(resolve); const fail = finish(reject);
      const abort = () => { try { process.ytDlpProcess?.kill(); } catch {} done(); };
      ac.signal.addEventListener('abort', abort, {once:true});
      process.on('progress', p => { if (ac.signal.aborted) return; job.progress = Math.max(0, Math.min(99, Number(p.percent) || 0)); job.speed = p.currentSpeed || ''; job.message = job.options.playlist ? 'Saving playlist…' : 'Downloading'; this.notify(job); });
      process.on('ytDlpEvent', (type, data) => { if (ac.signal.aborted) return;
        if (['Merger','ExtractAudio','VideoRemuxer'].includes(type)) { job.message='Finishing your file…'; this.notify(job); }
        const title = String(data || '').match(/Destination:\s+(.+)/); if (title && job.title === new URL(job.url).hostname) { job.title=path.basename(title[1]).replace(/\.f\d+\.[^.]+$/, '').replace(/\.[^.]+$/, ''); this.notify(job); }
      });
      process.ytDlpProcess?.stdout?.on('data', chunk => {
        text += Buffer.isBuffer(chunk) ? decoder.write(chunk) : String(chunk); const lines = text.split(/\r?\n/); text = lines.pop();
        for (const line of lines) this.recordFile(job, line.trim());
      });
      process.on('close', code => { text += decoder.end(); if (text.trim()) this.recordFile(job, text.trim()); if (code === 0 || ac.signal.aborted) done(); else fail(new Error('Download exited without completing.')); });
      process.on('error', fail);
    });
  }
  recordFile(job, value) {
    const root = path.resolve(job.folder); const candidate = path.resolve(value);
    if (!path.isAbsolute(value) || !candidate.toLowerCase().startsWith((root + path.sep).toLowerCase()) || value.includes('\0')) return;
    job.filePath = candidate; if (!job.files.includes(candidate)) job.files.push(candidate);
  }
  pause(id) { const job = this.jobs.get(id); if (!job || !['queued','downloading','retrying'].includes(job.state)) return false;
    job.state='paused'; job.message='Paused · your partial file is kept'; this.active.get(id)?.abort(); this.notify(job); return true; }
  resume(id) { const job=this.jobs.get(id); if (!job || !['paused','attention','cancelled'].includes(job.state) || this.active.has(id)) return false;
    job.state='queued'; job.message='Resuming…'; job.attempts=0; delete job.action; this.notify(job); this.pump(); return true; }
  cancel(id) { const job=this.jobs.get(id); if (!job || job.state==='complete') return false;
    job.state='cancelled'; job.message='Cancelled'; this.active.get(id)?.abort(); this.notify(job); this.pump(); return true; }
  clearFinished() { for (const [id,job] of this.jobs) if (['complete','cancelled'].includes(job.state) && !this.active.has(id)) {this.jobs.delete(id);this.contexts.delete(id);} this.emit('reset', this.snapshot());this.persistSoon(); }
  close() { if(this.closed)return;clearTimeout(this.persistTimer);this.persistTimer=null;this.persist();this.closed=true;this.contexts.clear(); for(const ac of this.metadataRequests) ac.abort(); for (const ac of this.active.values()) ac.abort(); }
}
module.exports = {DownloadManager};
