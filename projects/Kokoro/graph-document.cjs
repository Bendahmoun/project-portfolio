// Present the authenticated, read-only snapshot with Kokoro's solar assets.
// Backend source, canonical records and client permissions are never changed.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const graphPolicy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self'";
function readSolarAssets(root){
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'ASSET_MANIFEST.json'),'utf8'));
 if(Object.keys(manifest.files).sort().join(',')!=='graph.css,graph.js')throw Error('Solar assets are unavailable.');
 const assets={};for(const name of ['graph.js','graph.css']){const bytes=fs.readFileSync(path.join(root,name));if(crypto.createHash('sha256').update(bytes).digest('hex')!==manifest.files[name])throw Error('Solar assets changed.');assets[name]=bytes.toString('utf8');}return assets;
}
function graphPayload(original){
 if(typeof original!=='string'||Buffer.byteLength(original,'utf8')>3*1024*1024)throw Error('Graph snapshot is too large.');
 const match=original.match(/<script id="graph-data" type="application\/json">([\s\S]*?)<\/script>/);
 if(!match)throw Error('Graph snapshot is unavailable.');
 const payload=JSON.parse(match[1]),s=payload.snapshot;
 if(!s||s.format!=='canonical-graph-v1'||!Array.isArray(s.nodes)||s.nodes.length>100||!Array.isArray(s.edges)||s.edges.length>300||!Array.isArray(s.projects))throw Error('Graph snapshot is unsupported.');
 return payload;
}
function solarDocument(original){
 const data=JSON.stringify(graphPayload(original)).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kokoro · Your moon garden</title><link rel="stylesheet" href="/kokoro/solar/graph.css"></head><body><div id="root"></div><script id="graph-data" type="application/json">'+data+'</script><script src="/kokoro/solar/graph.js"></script></body></html>';
}
module.exports={graphPolicy,readSolarAssets,graphPayload,solarDocument};
