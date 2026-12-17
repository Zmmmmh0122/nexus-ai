import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Keep Vite and Rollup on the same drive when the checkout is a Windows junction.
  root: realpathSync(fileURLToPath(new URL('.', import.meta.url))),
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'nexus-startup-budget',
      generateBundle(_, bundle) {
        // Include static imports in the budget, even if Rollup splits vendors.
        const visited = new Set<string>();
        const size = (name: string): number => {
          const file = bundle[name];
          if (visited.has(name) || file?.type !== 'chunk') return 0;
          visited.add(name);
          return Buffer.byteLength(file.code) + file.imports.reduce((sum, dep) => sum + size(dep), 0);
        };
        const bytes = Object.values(bundle)
          .filter((file) => file.type === 'chunk' && file.isEntry)
          .reduce((sum, file) => sum + size(file.fileName), 0);
        if (bytes > 250_000) this.error('Startup JavaScript exceeds 250 kB: ' + bytes + ' bytes');
      },
    },
  ],
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
