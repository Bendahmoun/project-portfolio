const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');const {promisify}=require('node:util');const exec=promisify(execFile);
const root=__dirname;
function buildDirectory(name){const value=process.env[name];if(!value||!path.isAbsolute(value)||path.parse(value).root.toUpperCase()!=='C:\\')throw new Error('Set '+name+' to a separate absolute C: directory.');const target=path.resolve(value);if(target===root||target.startsWith(path.dirname(root)+path.sep))throw new Error(name+' must stay outside the shared source tree.');return target;}
const tools=buildDirectory('MUSUBI_ANDROID_TOOLCHAIN');
const jdk=path.join(tools,'jdk',fs.readdirSync(path.join(tools,'jdk'))[0],'bin');const sdk=path.join(tools,'build-tools/android-15');const platform=path.join(tools,'platform/android-35/android.jar');
const out=buildDirectory('MUSUBI_ANDROID_BUILD_HOME');fs.mkdirSync(out,{recursive:true});
async function run(tool,args,options={}){const result=await exec(tool,args,{windowsHide:true,maxBuffer:4e6,timeout:60000,...options});if(result.stderr.trim())console.log(result.stderr.trim());return result.stdout;}
async function main(){
  const classes=path.join(out,'classes'),dex=path.join(out,'dex'),compiled=path.join(out,'compiled');for(const dir of [classes,dex,compiled])fs.mkdirSync(dir,{recursive:true});
  const sources=fs.readdirSync(path.join(root,'src/app/musubi/companion')).filter(file=>file.endsWith('.java')).map(file=>path.join(root,'src/app/musubi/companion',file));
  await run(path.join(jdk,'javac.exe'),['-encoding','UTF-8','-source','8','-target','8','-bootclasspath',path.join(sdk,'core-lambda-stubs.jar')+path.delimiter+platform,'-classpath',path.join(root,'vendor/core-3.5.3.jar'),'-d',classes,...sources]);
  await run(path.join(sdk,'aapt2.exe'),['compile','--dir',path.join(root,'res'),'-o',compiled]);
  const unsigned=path.join(out,'unsigned.apk');await run(path.join(sdk,'aapt2.exe'),['link','-I',platform,'--manifest',path.join(root,'AndroidManifest.xml'),'-A',path.join(root,'assets'),'-o',unsigned,...fs.readdirSync(compiled).map(file=>path.join(compiled,file))]);
  const classFiles=[];function list(folder){for(const item of fs.readdirSync(folder,{withFileTypes:true})){const full=path.join(folder,item.name);if(item.isDirectory())list(full);else if(item.name.endsWith('.class'))classFiles.push(full);}}list(classes);
  await run(path.join(jdk,'java.exe'),['-cp',path.join(sdk,'lib/d8.jar'),'com.android.tools.r8.D8','--min-api','26','--lib',platform,'--output',dex,...classFiles,path.join(root,'vendor/core-3.5.3.jar')]);
  await run(path.join(jdk,'jar.exe'),['uf',unsigned,'-C',dex,'classes.dex']);
  const aligned=path.join(out,'aligned.apk');await run(path.join(sdk,'zipalign.exe'),['-f','-p','4',unsigned,aligned]);
  const signing=buildDirectory('MUSUBI_ANDROID_SIGNING_HOME');fs.mkdirSync(signing,{recursive:true});const store=path.join(signing,'musubi-release.jks'),passwordFile=path.join(signing,'private-password.txt');
  if(!fs.existsSync(passwordFile))fs.writeFileSync(passwordFile,crypto.randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
  const env={...process.env,MUSUBI_APK_PASSWORD:fs.readFileSync(passwordFile,'utf8')};
  if(!fs.existsSync(store))await run(path.join(jdk,'keytool.exe'),['-genkeypair','-keystore',store,'-storepass:env','MUSUBI_APK_PASSWORD','-keypass:env','MUSUBI_APK_PASSWORD','-alias','musubi','-keyalg','RSA','-keysize','3072','-validity','3650','-dname','CN=Musubi local companion, O=Musubi, C=MA'],{env});
  const apk=path.join(out,'Musubi-Android-v0.4.apk');
  await run(path.join(jdk,'java.exe'),['-jar',path.join(sdk,'lib/apksigner.jar'),'sign','--ks',store,'--ks-key-alias','musubi','--ks-pass','env:MUSUBI_APK_PASSWORD','--key-pass','env:MUSUBI_APK_PASSWORD','--out',apk,aligned],{env});
  const verified=await run(path.join(jdk,'java.exe'),['-jar',path.join(sdk,'lib/apksigner.jar'),'verify','--verbose','--print-certs',apk]);fs.writeFileSync(path.join(out,'Musubi-Android-v0.4-signature.txt'),verified);console.log(verified);
  const badging=await run(path.join(sdk,'aapt.exe'),['dump','badging',apk]);fs.writeFileSync(path.join(out,'Musubi-Android-v0.4-manifest.txt'),badging);console.log(badging.split('\n').slice(0,5).join('\n'));
  console.log('Android companion built: '+fs.statSync(apk).size+' bytes. Signing credentials remain outside the release.');
}
main().catch(error=>{console.error(error.stderr??error.stack);process.exitCode=1;});
