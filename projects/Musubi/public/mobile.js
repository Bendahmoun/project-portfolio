const $ = selector => document.querySelector(selector);
let token = null, state = null, timer = null;
async function api(route, body) {
  if (!token) token = (await fetch('/api/bootstrap').then(response=>response.json())).token;
  const response=await fetch(route,{method:body?'POST':'GET',headers:{'X-Bridge-Token':token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  const value=await response.json();if(!response.ok){if(response.status===401)token=null;throw new Error(value.error??'Phone connection could not be updated.');}return value;
}
function say(message,error=false){$('#mobile-feedback').textContent=message;$('#mobile-feedback').classList.toggle('error',error);}
function clearPair(){clearTimeout(timer);$('#mobile-pair-box').hidden=true;$('#mobile-pair-link').value='';const canvas=$('#mobile-qr');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}
async function refresh(){
  state=await api('/api/mobile');$('#mobile-enabled').checked=state.enabled;$('#mobile-upstream').value=state.upstream;
  $('#mobile-health').textContent=`Phone connection ${state.listening?'enabled':state.enabled?'needs attention':'off'} · Juyodo ${state.juyodo.available?'reachable':'offline on this PC'}`;
  $('#mobile-address').replaceChildren();for(const address of state.addresses){const option=document.createElement('option');option.value=address;option.textContent=address;$('#mobile-address').append(option);}
  if(!state.addresses.length){const option=document.createElement('option');option.value='';option.textContent='No private-network address found';$('#mobile-address').append(option);}
  $('#mobile-fingerprint').textContent=state.fingerprint??'Created when phone access is enabled.';
  $('#mobile-create-pair').disabled=!state.listening||!state.addresses.length;
  const devices=$('#mobile-devices');devices.replaceChildren();
  if(!state.devices.length){const note=document.createElement('p');note.className='muted';note.textContent='No phone has AI access yet.';devices.append(note);}
  for(const phone of state.devices){const row=document.createElement('div');row.className='peer';const name=document.createElement('strong');name.textContent=phone.name;row.append(name);const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Remove AI access';remove.addEventListener('click',async()=>{if(!window.confirm(`Remove ${phone.name}’s Juyodo access? File-sync pairing stays in place.`))return;remove.disabled=true;try{await api('/api/mobile/revoke',{id:phone.id,acknowledge:true});await refresh();say('Phone AI access removed.');}catch(error){say(error.message,true);}finally{remove.disabled=false;}});row.append(remove);devices.append(row);}
}
$('#open-mobile').addEventListener('click',async()=>{clearPair();$('#mobile-consent').checked=false;$('#mobile-pair-consent').checked=false;say('');$('#mobile-dialog').showModal();try{await refresh();}catch(error){say(error.message,true);}});
$('#close-mobile').addEventListener('click',()=>$('#mobile-dialog').close());$('#mobile-dialog').addEventListener('close',clearPair);
$('#mobile-config').addEventListener('submit',async event=>{event.preventDefault();const button=event.submitter;button.disabled=true;try{await api('/api/mobile',{enabled:$('#mobile-enabled').checked,acknowledge:$('#mobile-consent').checked,upstream:$('#mobile-upstream').value.trim()});clearPair();await refresh();say('Phone permission saved.');}catch(error){say(error.message,true);}finally{button.disabled=false;}});
$('#mobile-create-pair').addEventListener('click',async()=>{const button=$('#mobile-create-pair');button.disabled=true;try{const result=await api('/api/mobile/pair',{address:$('#mobile-address').value,acknowledge:$('#mobile-pair-consent').checked});clearPair();$('#mobile-pair-link').value=result.link;const qr=window.qrcode(0,'M');qr.addData(result.link);qr.make();const modules=qr.getModuleCount(),scale=6,canvas=$('#mobile-qr');canvas.width=canvas.height=(modules+8)*scale;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.fillStyle='#332c3f';for(let y=0;y<modules;y++)for(let x=0;x<modules;x++)if(qr.isDark(y,x))context.fillRect((x+4)*scale,(y+4)*scale,scale,scale);$('#mobile-pair-box').hidden=false;say('Scan with your Musubi Android app.');timer=setTimeout(()=>{clearPair();say('Pairing link expired. Create another when your phone is ready.');},Math.max(0,Date.parse(result.expiresAt)-Date.now()));}catch(error){say(error.message,true);}finally{button.disabled=false;}});
$('#mobile-copy-pair').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#mobile-pair-link').value);say('Pairing link copied. Keep it private.');}catch{say('Select and copy the pairing link above.',true);}});
