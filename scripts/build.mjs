import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const pages = ['toolbar', 'corner', 'menu', 'board', 'panel', 'hint', 'tour'];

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
  // The pages that the tour is played on. src/main/practice.ts serves them.
  build({
    ...common,
    platform: 'browser',
    entryPoints: ['src/practice/match.ts'],
    outdir: 'dist/practice',
  }),
  ...['match.html', 'match.css', 'scores.html'].map((name) =>
    cp(`src/practice/${name}`, `dist/practice/${name}`),
  ),
  cp('src/ui/index.html', 'dist/index.html'),
  ...['style', 'list', 'stream-bar'].map((name) => cp(`src/ui/${name}.css`, `dist/${name}.css`)),
  ...pages.flatMap((name) =>
    ['html', 'css'].map((type) => cp(`src/ui/${name}.${type}`, `dist/${name}.${type}`)),
  ),
]);
