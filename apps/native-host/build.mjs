import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
mkdirSync('dist/extension', { recursive: true });
for (const file of ['manifest.json', 'background.js', 'popup.js', 'popup.html']) {
  copyFileSync('../extension/' + file, 'dist/extension/' + file);
}
await build({
  entryPoints: ['src/index.ts'], bundle: true, platform: 'node', format: 'esm',
  target: 'node22.16', outfile: 'dist/host.mjs',
});
execFileSync(compiler, [
  '/nologo', '/target:exe', '/optimize+', '/reference:System.Web.Extensions.dll',
  '/out:dist/NexusHost.exe', 'Launcher.cs',
], { stdio: 'inherit', windowsHide: true });
