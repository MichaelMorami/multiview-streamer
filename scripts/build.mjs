import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

const common = { bundle: true, target: 'es2024', external: ['electron'], logLevel: 'warning' };

await Promise.all([
  // Sandboxed preloads must each be one CommonJS file.
  build({
    ...common,
    platform: 'node',
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
    entryPoints: {
      main: 'src/main/main.ts',
      'ui-preload': 'src/ui/preload.ts',
      'tile-preload': 'src/tile/preload.ts',
    },
    outdir: 'dist',
    // The release script gives the key that updates have to be signed with. Without one, the app
    // does not look for updates. Only test-update.mjs sets the address.
    define: {
      UPDATE_KEY: JSON.stringify(process.env.MV_UPDATE_KEY ?? ''),
      UPDATE_URL: JSON.stringify(process.env.MV_UPDATE_URL ?? ''),
    },
  }),
  build({
    ...common,
    platform: 'browser',
    entryPoints: ['src/ui/ui.ts', 'src/ui/board.ts', 'src/ui/panel.ts', 'src/ui/hint.ts'],
    outdir: 'dist',
  }),
  cp('src/ui/index.html', 'dist/index.html'),
  cp('src/ui/style.css', 'dist/style.css'),
  cp('src/ui/board.html', 'dist/board.html'),
  cp('src/ui/board.css', 'dist/board.css'),
  cp('src/ui/hint.html', 'dist/hint.html'),
  cp('src/ui/hint.css', 'dist/hint.css'),
  cp('src/ui/panel.html', 'dist/panel.html'),
  cp('src/ui/panel.css', 'dist/panel.css'),
]);
