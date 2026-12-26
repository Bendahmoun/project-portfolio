'use strict';
// Download format selection follows ytDownloader's renderer.js; execution uses its
// original yt-dlp-wrap-plus dependency. This module adds bounded recovery policies.
function safeQuality(value) { const q=String(value ?? 'best'); return /^\d{1,5}$/.test(q) && Number(q)>=1 && Number(q)<=16384 ? String(Number(q)) : 'best'; }
function videoQualities(info={}, tools={}) {
  const groups=new Map();
  for(const f of info.formats || []) {
    if(f.has_drm===true||f.vcodec==='none' || /storyboard|images/i.test(String(f.format_note||'')) || f.ext==='mhtml') continue;
    const height=Number(f.height); if(!Number.isInteger(height) || safeQuality(height)==='best') continue;
    const canDownload=!!tools.ffmpegPath || (!!f.acodec && f.acodec!=='none');
    const existing=groups.get(height);
    if(!existing || (canDownload && !existing.available) || (canDownload===existing.available && Number(f.fps||0)>existing.fps)) groups.set(height,{height,width:Number(f.width)||0,fps:Number(f.fps)||0,available:canDownload});
  }
  return [...groups.values()].sort((a,b)=>b.height-a.height);
}
const FORMATS = new Set(['mp4', 'mkv', 'webm', 'mp3', 'm4a', 'opus', 'original']);
const BROWSERS = new Set(['', 'chrome', 'edge', 'firefox', 'brave']);
function normalizeUrl(raw) {
  let value = String(raw ?? '').trim().replace(/^<|>$/g, '');
  if (!value || value.length > 8192 || /[\x00-\x20\x7f]/.test(value)) throw new Error('invalidUrl');
  if (/^(www\.|youtu\.be\/)/i.test(value)) value = 'https://' + value;
  let url; try { url = new URL(value); } catch { throw new Error('invalidUrl'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) throw new Error('invalidUrl');
  return url.href;
}
function parseLinks(raw) {
  const text = String(raw ?? '');
  const matches = text.match(/https?:\/\/[^\s<>"']+/gi);
  const candidates = matches || text.split(/\r?\n/).filter(x => x.trim());
  const links = [...new Set(candidates.map(normalizeUrl))];
  if (!links.length || links.length > 100) throw new Error('invalidUrl');
  return links;
}
function sourceName(url) {
  let h; try { h = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'Website'; }
  const domain = d => h === d || h.endsWith('.' + d);
  if (domain('youtube.com') || domain('youtu.be')) return 'YouTube';
  if (domain('twitter.com') || domain('x.com') || domain('t.co')) return 'X / Twitter';
  if (domain('facebook.com') || domain('fb.watch') || domain('fb.com')) return 'Facebook';
  if (domain('instagram.com')) return 'Instagram';
  if (domain('tiktok.com')) return 'TikTok';
  return 'Website';
}
function cleanOptions(options = {}) {
  const mode = options.mode === 'audio' ? 'audio' : 'video';
  let format = FORMATS.has(options.format) ? options.format : (mode === 'audio' ? 'mp3' : 'mp4');
  if (mode === 'audio' && !['mp3', 'm4a', 'opus', 'original'].includes(format)) format = 'mp3';
  if (mode === 'video' && !['mp4', 'mkv', 'webm'].includes(format)) format = 'mp4';
  return { mode, format, quality: safeQuality(options.quality), exactQuality: !!options.exactQuality,
    browser: BROWSERS.has(options.browser) ? options.browser : '', playlist: !!options.playlist };
}
function classifyFailure(error) {
  const text = String(error?.message ?? error ?? '').toLowerCase();
  if (/invalidurl|invalid url|unsupported protocol/.test(text)) return {code:'link', text:'Paste a complete video or playlist link.', action:'edit', retry:false};
  if (/drm|protected content|encrypted media/.test(text)) return {code:'protected', text:'This video is protected and cannot be saved.', action:'open', retry:false};
  if (/dpapi|failed to decrypt.*cookie/.test(text)) return {code:'cookies', text:'Your selected browser protects its login cookies, so Kizuna cannot read them. Choose another signed-in browser in Settings.', action:'settings', retry:false};
  if (/could not (copy|find).*cookie|failed to copy.*cookie|cookie.*(database|store|locked)/.test(text)) return {code:'cookies', text:'Browser login could not be read. Close the selected browser or choose another in Settings.', action:'settings', retry:false};
  if (/private|login|log in|sign in|cookie|authentication|age.restricted|not a bot/.test(text)) return {code:'login', text:'This site needs your login. Choose your signed-in browser in Settings, then retry.', action:'settings', retry:false};
  if (/requested format|format.*not available|merg.*ffmpeg|ffmpeg.*not found/.test(text)) return {code:'format', text:'Trying another available format…', action:'retry', retry:true};
  if (/404|not found|deleted|removed|unavailable|geo.restricted|not available/.test(text)) return {code:'unavailable', text:'This video is unavailable. Open the original page to check access.', action:'open', retry:false};
  if (/unsupported url|no suitable extractor|no video formats|no video could|not a supported/.test(text)) return {code:'unsupported', text:'No downloadable video was found on this page. Try the video’s direct link.', action:'edit', retry:false};
  if (/enospc|no space left|disk.*full/.test(text)) return {code:'space', text:'Your drive is full. Free some space or choose another save folder.', action:'folder', retry:false};
  if (/eacces|permission denied|access is denied|read.only/.test(text)) return {code:'folder', text:'This folder is not writable. Choose another save location.', action:'folder', retry:false};
  if (/429|too many requests|rate.limit/.test(text)) return {code:'busy', text:'The website is busy. Wait a little, then retry.', action:'retry', retry:true};
  if (/savedfilemissing|download finished without a saved file/.test(text)) return {code:'file', text:'The saved file could not be verified. Check the download folder, then retry.', action:'folder', retry:false};
  if (/enoent|cannot find.*file|failed to spawn/.test(text)) return {code:'tools', text:'The download engine needs repair. Use Update engine in Settings.', action:'settings', retry:false};
  if (/timeout|timed out|connection|network|enotfound|econn|socket|503|502|403|http error|tls|certificate/.test(text)) return {code:'network', text:'The connection did not finish. Check access to the original page, then retry.', action:'retry', retry:true};
  return {code:'other', text:'The website could not provide this video. Retry, or update the engine in Settings.', action:'retry', retry:true};
}
function commonArgs(options, tools = {}, request = {}) {
  const args = ['--ignore-config', '--encoding', 'utf-8', '--no-warnings', '--socket-timeout', '20', '--retries', '5', '--fragment-retries', '5', '--extractor-retries', '3', '--retry-sleep', 'linear=1:5:1'];
  if(request.cookieFile)args.push('--cookies',request.cookieFile);else if (options.browser) args.push('--cookies-from-browser', options.browser);
  if(request.referer)args.push('--referer',normalizeUrl(request.referer));
  if(request.userAgent&&!/[\r\n\0]/.test(request.userAgent))args.push('--user-agent',request.userAgent);
  if(request.impersonate==='chrome-99')args.push('--impersonate','chrome-99');
  if(request.twitterApi==='syndication')args.push('--extractor-args','twitter:api=syndication');
  if(request.youtubeClient){
    args.push('--extractor-args','youtube:player_client='+request.youtubeClient);
    if(tools.nodePath)args.push('--remote-components','ejs:npm');
  }
  if (tools.nodePath) args.push('--js-runtimes', 'node:' + tools.nodePath);
  if (tools.ffmpegPath) args.push('--ffmpeg-location', tools.ffmpegPath);
  return args;
}
function buildDownloadArgs(url, rawOptions, folder, tools = {}, fallback = 0, request = {}) {
  const options = cleanOptions(rawOptions); const args = commonArgs(options, tools, request);
  args.push('--newline', '--progress', '--continue', '--no-overwrites', '--windows-filenames', '--trim-filenames', '180',
    '-P', folder, '-o', '%(title).160s [%(id)s]' + (options.mode==='video' && options.quality!=='best' ? ' ['+options.quality+'p]' : '') + '.%(ext)s', '--print', 'after_move:filepath');
  args.push(options.playlist ? '--yes-playlist' : '--no-playlist');
  if (options.playlist) args.push('--playlist-end', '100');
  const height = options.quality === 'best' ? '' : '[height' + (options.exactQuality ? '=' : '<=') + options.quality + ']';
  if (options.mode === 'audio') {
    args.push('-f', 'bestaudio/best');
    if (options.format !== 'original' && tools.ffmpegPath) args.push('-x', '--audio-format', options.format, '--audio-quality', '0');
  } else if (!tools.ffmpegPath || fallback >= 2) {
    args.push('-f', 'best' + height + '[ext=mp4]/best' + height + (height ? '' : '/best'));
  } else if (fallback === 1) {
    args.push('-f', 'bv*' + height + '+ba/b' + height + (height ? '' : '/best'), '--merge-output-format', options.format);
  } else {
    const ext = options.format === 'webm' ? 'webm' : 'mp4';
    const audioExt = ext === 'mp4' ? 'm4a' : 'webm';
    args.push('-f', 'bv*' + height + '[ext=' + ext + ']+ba[ext=' + audioExt + ']/b' + height + '[ext=' + ext + ']/bv*' + height + '+ba/b' + height + (height ? '' : '/best'), '--merge-output-format', options.format);
  }
  args.push('--', normalizeUrl(request.targetUrl||url)); return args;
}
function buildMetadataArgs(url, rawOptions, tools = {}, request = {}) {
  const options = cleanOptions(rawOptions);
  return [...commonArgs(options, tools, request), '--dump-single-json', '--skip-download',
    ...(options.playlist ? ['--flat-playlist', '--playlist-end', '100'] : ['--no-playlist']), '--', normalizeUrl(request.targetUrl||url)];
}
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)));
  return Number((bytes / 1024 ** i).toFixed(1)) + ' ' + units[i];
}
module.exports = {safeQuality, videoQualities, normalizeUrl, parseLinks, sourceName, cleanOptions, classifyFailure, commonArgs, buildDownloadArgs, buildMetadataArgs, formatBytes};
