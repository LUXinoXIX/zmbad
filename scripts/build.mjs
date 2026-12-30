import { build as esbuild } from 'esbuild';
import { build as vite } from 'vite';
import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { helpPlugin } from './help.mjs';
import { thirdParty } from './licenses.mjs';

rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', external: ['electron', 'cpu-features', '*.node'], logLevel: 'warning' };
await esbuild({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.cjs' });
await esbuild({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/main/preload.cjs' });
await vite({
  configFile: false, root: 'src/renderer', base: './', logLevel: 'warn', plugins: [helpPlugin(), react()],
  build: { outDir: '../../dist/renderer', emptyOutDir: true, assetsInlineLimit: 0, rollupOptions: { input: ['src/renderer/index.html', 'src/renderer/pomocnik.html', 'src/renderer/pomocnik-en.html'] } },
});
thirdParty('dist/THIRD-PARTY-LICENSES.txt');
