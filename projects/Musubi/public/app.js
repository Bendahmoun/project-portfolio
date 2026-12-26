const $ = selector => document.querySelector(selector);
let token = '';
let snapshot = { folders: [], peers: [] };
let refreshing = false;
let stopped = false;
let settingsState = null;
const bytes = value => value < 1024 ? `${value} B` : value < 1048576 ? `${(value/1024).toFixed(1)} KB` : value < 1073741824 ? `${(value/1048576).toFixed(1)} MB` : `${(value/1073741824).toFixed(1)} GB`;
const names = { sendreceive: 'Both ways', sendonly: 'PC → phone', receiveonly: 'Phone → PC' };
const node = (tag, text, className) => { const element = document.createElement(tag); if (text !== undefined) element.textContent = text; if (className) element.className = className; return element; };
async function api(route, method = 'GET', body) {
  const response = await fetch(route, { method, headers: { 'X-Bridge-Token': token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? 'The bridge could not complete this request.');
  return value;
}
function notice(message, error = false) { const target = $('#notice'); target.textContent = message; target.classList.toggle('error', error); target.hidden = false; }
function feedback(selector, message, error = false) { const target = $(selector); target.textContent = message; target.classList.toggle('error', error); }
function deviceChoices(container, selected = []) {
  container.replaceChildren(node('legend', 'Share with paired devices'));
  if (!snapshot.peers.length) { container.append(node('p', 'No phone paired yet. You can connect the folder now, then choose its device later.', 'muted')); return; }
  for (const peer of snapshot.peers) {
    const label = node('label', undefined, 'check'); const checkbox = node('input');
    checkbox.type = 'checkbox'; checkbox.name = 'deviceIds'; checkbox.value = peer.id; checkbox.checked = selected.includes(peer.id);
    label.append(checkbox, node('span', `${peer.name || 'Android'} · ${peer.connected ? 'connected' : 'offline'}`)); container.append(label);
  }
}
function folderState(folder) {
  if (folder.paused) return ['Paused', true];
  if (folder.error || folder.errors) return ['Needs attention', true];
  if (!folder.peers.length) return ['Not shared yet', true];
  if (!folder.connectedPeers) return ['Device offline', true];
  if (!folder.completionKnown) return ['Checking…', false];
  if (folder.pendingFiles > 0 || ['syncing','scanning','sync-preparing','scan-waiting'].includes(folder.state)) return ['Working…', false];
  return ['Connected · ready', false];
}
function render() {
  $('#pc-id').value = snapshot.deviceId;
  $('#connection').textContent = snapshot.lanOnly ? 'Local-network bridge ready' : 'Network policy needs attention';
  $('#connection').className = 'status ' + (snapshot.lanOnly ? 'online' : 'error');
  const folders = $('#folders'); folders.replaceChildren();
  if (!snapshot.folders.length) {
    const empty = node('div', undefined, 'empty');
    const symbol = node('img', undefined, 'empty-symbol'); symbol.src = '/symbol.svg'; symbol.alt = '';
    empty.append(symbol, node('h3','A place for the things you keep.'), node('p','Choose your notes, music, videos, or another folder. Your first connection starts here.'), node('p','Nothing crosses until you choose a folder and its device.'));
    folders.append(empty);
  }
  for (const folder of snapshot.folders) {
    const card = node('article', undefined, 'folder'); const top = node('div', undefined, 'folder-top');
    const main = node('div', undefined, 'folder-main'); main.append(node('h3',folder.label), node('div', folder.path, 'path'));
    const [state, warning] = folderState(folder);
    top.append(node('span','↔','folder-sign'), main, node('span',state,'pill' + (warning ? ' warning' : ''))); card.append(top);
    const meta = node('div', undefined, 'folder-meta');
    meta.append(node('span',names[folder.type]),node('span',`${folder.localFiles} ${folder.localFiles===1?'file':'files'} · ${bytes(folder.localBytes)}`),node('span',`${folder.connectedPeers}/${folder.peers.length} devices connected`)); card.append(meta);
    if (folder.error) card.append(node('p',folder.error,'feedback error'));
    const actions = node('div', undefined, 'folder-actions');
    const pause = node('button',folder.paused ? 'Resume' : 'Pause','secondary'); pause.type = 'button';
    pause.addEventListener('click', async () => {
      pause.disabled = true;
      try { await api('/api/folders','PATCH',{ id: folder.id, paused: !folder.paused }); await refresh(); }
      catch(error){ notice(error.message,true); } finally { pause.disabled = false; }
    });
    const share = node('button','Connections','secondary'); share.type='button';
    share.addEventListener('click',() => {
      $('#share-form').elements.id.value = folder.id; $('#share-folder-name').textContent = `${folder.label} · ${folder.id}`;
      deviceChoices($('#share-devices'),folder.peers); feedback('#share-feedback',''); $('#share-dialog').showModal();
    });
    const copy = node('button','Copy folder ID','secondary'); copy.type='button';
    copy.addEventListener('click', () => copyText(folder.id,copy));
    actions.append(pause,share,copy,node('span',folder.id,'folder-id')); card.append(actions); folders.append(card);
  }
  const devices = $('#devices'); devices.replaceChildren();
  for (const peer of snapshot.peers) {
    const item = node('div',undefined,'peer'); item.append(node('strong',peer.name || 'Android'),node('small',peer.connected ? 'Connected on the local network' : 'Offline · check Wi-Fi and phone run conditions')); devices.append(item);
    const remove = node('button','Remove access','secondary remove-device'); remove.type='button';
    remove.addEventListener('click',()=>{
      $('#revoke-form').reset(); $('#revoke-form').elements.id.value = peer.id;
      $('#revoke-name').textContent = peer.name || 'Android'; feedback('#revoke-feedback',''); $('#revoke-dialog').showModal();
    }); item.append(remove);
  }
  if (snapshot.errors.length) notice(snapshot.errors.map(error => error.message).join(' · '),true);
}
async function copyText(text, button) {
  try { await navigator.clipboard.writeText(text); const previous = button.textContent; button.textContent='Copied'; setTimeout(() => {button.textContent=previous;},1800); }
  catch { notice(`Copy this ID manually: ${text}`); }
}
async function refresh() {
  if (refreshing || stopped) return; refreshing=true;
  try { snapshot=await api('/api/status'); if (!stopped) render(); }
  catch(error){ if (!stopped) { $('#connection').textContent='Bridge unavailable'; $('#connection').className='status error'; notice(error.message,true); } }
  finally { refreshing=false; }
}
$('#copy-id').addEventListener('click', () => copyText(snapshot.deviceId,$('#copy-id')));
$('#stop-bridge').addEventListener('click', async () => {
  const button = $('#stop-bridge'); button.disabled = true;
  try {
    await api('/api/shutdown', 'POST', {}); stopped = true;
    $('#connection').textContent = 'Musubi stopped'; $('#connection').className = 'status';
    for (const control of document.querySelectorAll('button')) control.disabled = true;
    notice('Musubi stopped. Existing files are kept. Open Start Musubi.cmd to run it again.');
  } catch (error) { notice(error.message, true); button.disabled = false; }
});
function updateStartupConsent() {
  const needsConsent = $('#start-at-login').checked && !settingsState?.startAtLogin;
  $('#startup-consent-label').hidden = !needsConsent; $('#startup-consent').required = needsConsent;
  if (!needsConsent) $('#startup-consent').checked = false;
}
$('#start-at-login').addEventListener('change', updateStartupConsent);
$('#open-settings').addEventListener('click', async () => {
  const button = $('#open-settings'); button.disabled=true;
  try {
    settingsState=await api('/api/settings'); $('#settings-form').reset();
    $('#start-at-login').checked=settingsState.startAtLogin;
    $('#start-at-login').disabled=!settingsState.startupSupported || settingsState.startupConflict;
    $('#power-mode').value=settingsState.powerMode;
    $('#startup-state').textContent=settingsState.startupConflict ? 'This startup entry was changed outside Musubi. Inspect it before changing it.' : !settingsState.startupSupported ? 'Startup is unavailable on this PC; open Musubi manually.' : settingsState.startAtLogin ? 'Allowed. Musubi starts for your account after Windows sign-in. Closing this page keeps sync running.' : 'Off. Nothing is added to Windows startup until you allow it.';
    updateStartupConsent(); feedback('#settings-feedback',''); $('#settings-dialog').showModal();
  } catch(error) { notice(error.message,true); } finally { button.disabled=false; }
});
$('#settings-form').addEventListener('submit',async event=>{
  event.preventDefault(); const form=event.currentTarget; const button=form.querySelector('[type=submit]'); button.disabled=true;
  try {
    const body={powerMode:$('#power-mode').value,consent:$('#startup-consent').checked};
    if (!$('#start-at-login').disabled) body.startAtLogin=$('#start-at-login').checked;
    settingsState=await api('/api/settings','POST',body); $('#settings-dialog').close();
    notice(settingsState.startAtLogin ? 'Saved. Musubi will start quietly when you sign into Windows. Set phone background options separately in Syncthing-Fork.' : 'Saved. Windows startup is off. Set phone background options separately in Syncthing-Fork.');
  } catch(error) { feedback('#settings-feedback',error.message,true); } finally {button.disabled=false;}
});
$('#revoke-form').addEventListener('submit',async event=>{
  event.preventDefault(); const form=event.currentTarget; const button=form.querySelector('[type=submit]'); button.disabled=true;
  try { const data=new FormData(form); await api('/api/devices/revoke','POST',{id:data.get('id'),acknowledge:data.get('acknowledge')==='on'}); $('#revoke-dialog').close(); notice('Device access removed. Existing copies remain on each device.'); await refresh(); }
  catch(error) {feedback('#revoke-feedback',error.message,true);} finally {button.disabled=false;}
});
$('#pair-device').addEventListener('click', () => { feedback('#device-feedback',''); $('#device-dialog').showModal(); });
$('#add-folder').addEventListener('click', () => { deviceChoices($('#folder-devices')); feedback('#folder-feedback',''); $('#folder-dialog').showModal(); });
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
$('#device-form').addEventListener('submit',async event => {
  event.preventDefault(); const form=event.currentTarget; const button=form.querySelector('[type=submit]'); button.disabled=true;
  try { const data=new FormData(form); await api('/api/devices','POST',{id:data.get('id'),name:data.get('name')}); $('#device-dialog').close(); form.reset(); notice('Device added on the PC. Add the PC Device ID on Android too, then choose which folders to share.'); await refresh(); }
  catch(error){feedback('#device-feedback',error.message,true);} finally {button.disabled=false;}
});
const folderData = () => { const data=new FormData($('#folder-form')); return { path:String(data.get('path')).trim().replace(/^"|"$/gu,''),label:data.get('label'),type:data.get('type'),deviceIds:data.getAll('deviceIds'),acknowledge:data.get('acknowledge')==='on',acknowledgeExistingSync:data.get('acknowledgeExistingSync')==='on' }; };
$('#review-folder').addEventListener('click',async () => {
  try { const review=await api('/api/folders/review','POST',{path:folderData().path}); feedback('#folder-feedback',`${review.files} files · ${bytes(review.bytes)} reviewed. ${review.warning ?? 'Existing paths are preserved. Private app state is excluded.'}`); }
  catch(error){feedback('#folder-feedback',error.message,true);}
});
$('#folder-form').addEventListener('submit',async event => {
  event.preventDefault(); const form=event.currentTarget; const button=form.querySelector('[type=submit]'); button.disabled=true;
  try { const result=await api('/api/folders','POST',folderData()); $('#folder-dialog').close(); form.reset(); notice(`Connected “${result.label}”. Accept folder ID ${result.id} on the Android device and choose its destination.`); await refresh(); }
  catch(error){feedback('#folder-feedback',error.message,true);} finally {button.disabled=false;}
});
$('#share-form').addEventListener('submit',async event => {
  event.preventDefault(); const form=event.currentTarget; const button=form.querySelector('[type=submit]'); button.disabled=true;
  try { const data=new FormData(form); await api('/api/folders','PATCH',{id:data.get('id'),deviceIds:data.getAll('deviceIds')}); $('#share-dialog').close(); await refresh(); }
  catch(error){feedback('#share-feedback',error.message,true);} finally {button.disabled=false;}
});
try { const bootstrap=await fetch('/api/bootstrap').then(response=>response.json()); token=bootstrap.token; await refresh(); }
catch(error){ notice(error.message,true); }
setInterval(() => { if(!document.hidden && !document.querySelector('dialog[open]')) refresh(); },8000);
document.addEventListener('visibilitychange', () => { if(!document.hidden)refresh(); });

if (window.musubiDesktop) {
  const browse = document.querySelector('#choose-folder');
  browse.hidden = false;
  browse.addEventListener('click', async () => {
    browse.disabled = true;
    try {
      const chosen = await window.musubiDesktop.chooseFolder();
      if (chosen) document.querySelector('#folder-path').value = chosen;
    } catch { feedback('#folder-feedback', 'Could not open the folder picker.', true); }
    finally { browse.disabled = false; }
  });
}
