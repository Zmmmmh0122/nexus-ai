import { build } from 'esbuild';
import { isBuiltin } from 'node:module';

const output = await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22.16',
  outfile: 'dist/service.mjs',
  // ws is CommonJS and its optional native accelerators are unnecessary on loopback.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  define: { 'process.env.WS_NO_BUFFER_UTIL': 'true', 'process.env.WS_NO_UTF_8_VALIDATE': 'true' },
  metafile: true,
  logLevel: 'info',
});
for (const file of Object.values(output.metafile.outputs)) {
  for (const dependency of file.imports) {
    if (!isBuiltin(dependency.path)) throw new Error('Unexpected service dependency: ' + dependency.path);
  }
}
