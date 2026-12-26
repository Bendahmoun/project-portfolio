import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { BridgeError } from './paths.js';

// A Windows mutex serializes claim recovery across simultaneous logon launches.
// The filesystem record remains human-readable; this never touches other projects.
const claimScript = String.raw`
$ErrorActionPreference='Stop'
$request=$env:MUSUBI_CONTROLLER_REQUEST | ConvertFrom-Json
$mutex=[Threading.Mutex]::new($false,$request.mutex)
$held=$false
try {
  try { $held=$mutex.WaitOne(10000) } catch [Threading.AbandonedMutexException] { $held=$true }
  if(!$held) { throw 'Controller claim is busy.' }
  if([IO.File]::Exists($request.path)) {
    $oldText=[IO.File]::ReadAllText($request.path)
    $old=$oldText | ConvertFrom-Json
    if(!$old.id -or !$old.startedAt -or $old.pid -lt 1) { throw 'Unrecognized controller record. Inspect it before restarting.' }
    $owner=Get-Process -Id $old.pid -ErrorAction SilentlyContinue
    if($owner) {
      $recordTime=[DateTimeOffset]::Parse($old.startedAt).UtcDateTime
      if($owner.StartTime.ToUniversalTime() -le $recordTime.AddSeconds(1)) { throw 'This Musubi instance already has a running controller.' }
    }
    if([IO.File]::ReadAllText($request.path) -cne $oldText) { throw 'Controller record changed during inspection.' }
    [IO.File]::Delete($request.path)
  }
  $stream=[IO.File]::Open($request.path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
  try { $bytes=[Text.UTF8Encoding]::new($false).GetBytes($request.record); $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
} finally { if($held) { $mutex.ReleaseMutex() }; $mutex.Dispose() }
`;
export async function claimController(lockPath, lockRecord) {
  if (process.platform !== 'win32') {
    try { fs.writeFileSync(lockPath, lockRecord, { flag: 'wx' }); return; }
    catch (error) { if (error.code !== 'EEXIST') throw error; throw new BridgeError('This engine already has a controller claim.', 409); }
  }
  const mutex = 'Local\\MusubiBridge-' + createHash('sha256').update(lockPath.toLowerCase()).digest('hex').slice(0,24);
  try {
    await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', claimScript], {
      windowsHide: true, timeout: 15000,
      env: { ...process.env, MUSUBI_CONTROLLER_REQUEST: JSON.stringify({ path: lockPath, record: lockRecord, mutex }) },
    });
  } catch { throw new BridgeError('This Musubi instance already has a controller claim, or its record needs inspection. Close its running instance before restarting. Juyodo’s claim is separate.', 409); }
}
