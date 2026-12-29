import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const pages = ['toolbar', 'corner', 'board', 'panel', 'hint'];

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
      worker: 'src/main/worker.ts',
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
    entryPoints: ['ui', ...pages].map((name) => `src/ui/${name}.ts`),
    outdir: 'dist',
  }),
  cp('src/ui/index.html', 'dist/index.html'),
  cp('src/ui/style.css', 'dist/style.css'),
  ...pages.flatMap((name) =>
    ['html', 'css'].map((type) => cp(`src/ui/${name}.${type}`, `dist/${name}.${type}`)),
  ),
]);
