import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!url || !key || !key.startsWith('sb_publishable_')) {
  throw new Error('Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (publishable key only) in Render before building.');
}
new URL(url);
const env = {...process.env, VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key, VITE_API_URL: ''};
function run(folder, args) {
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args,
    {cwd: path.join(root, folder), env, stdio: 'inherit', shell: process.platform === 'win32'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
run('backend', ['ci', '--include=dev']);
run('app', ['ci', '--include=dev']);
run('app', ['run', 'typecheck']);
run('backend', ['run', 'build']);
run('app', ['run', 'build']);
