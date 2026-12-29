import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, test as base, type ElectronApplication, type Page } from '@playwright/test';
import type { Snapshot } from '../../src/shared/ipc';

/** A moving picture without a video file: a canvas feeding a <video>. */
const PLAYER = `<!doctype html><title>Player</title><body style="margin:0">
<div style="transform:translateX(20px);overflow:hidden;width:400px;height:240px">
  <video id="v" autoplay muted playsinline style="width:400px;height:225px"></video></div>
<div id="player-ad" style="position:fixed;inset:0;z-index:99999;background:red">Ad</div>
<canvas id="c" width="320" height="180" hidden></canvas>
<script>
  const ctx = c.getContext('2d'); let n = 0;
  const draw = () => { ctx.fillStyle = 'hsl(' + (n++ * 7 % 360) + ' 80% 50%)'; ctx.fillRect(0, 0, 320, 180); };
  draw(); window.timer = setInterval(draw, 40);
  window.stream = c.captureStream(25); v.srcObject = stream;
</script>`;

/** A live stream that stops sending: two seconds of video in a buffer that is never ended. */
const FREEZES = `<!doctype html><title>Freezes</title><body style="margin:0">
<video id="v" muted style="width:400px;height:225px"></video><canvas id="c" width="320" height="180" hidden></canvas>
<script>
  const ctx = c.getContext('2d'); let n = 0;
  const timer = setInterval(() => { ctx.fillStyle = 'hsl(' + (n++ * 7) + ' 80% 50%)'; ctx.fillRect(0, 0, 320, 180); }, 40);
  const type = 'video/webm;codecs=vp8', chunks = [], recorder = new MediaRecorder(c.captureStream(25), { mimeType: type });
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = async () => {
    clearInterval(timer);
    const data = await new Blob(chunks).arrayBuffer(), source = new MediaSource();
    source.onsourceopen = () => { source.addSourceBuffer(type).appendBuffer(data); v.play(); };
    v.src = URL.createObjectURL(source);
  };
  recorder.start(); setTimeout(() => recorder.stop(), 3500);
</script>`;

/** Adverts that try to stay above everything, each in its own way. Grey, which the video never is. */
const STUBBORN = PLAYER.replace(
  '<script>',
  `<div id="pop" popover="manual"></div><div id="host"></div><script>
  const css = 'position:fixed;inset:0;width:100vw;height:100vh;border:0;margin:0;z-index:2147483647;background:#808080;visibility:visible';
  const cover = (parent, el = document.createElement('div')) => {
    el.style.cssText = css.replaceAll(';', '!important;') + '!important'; if (parent) parent.append(el);
  };
  cover(document.body); cover(document.documentElement); cover(null, pop); pop.showPopover();
  cover(host.attachShadow({ mode: 'closed' }));
</script><script>`,
);

/** Time passes, but the picture is always the same, as when only the sound survives. */
const STILL = PLAYER.replace(
  "'hsl(' + (n++ * 7 % 360) + ' 80% 50%)'",
  "n++ % 2 ? '#406080' : '#416080'",
);

/** The picture goes dark while the video plays on. */
const DARK = PLAYER.replace(
  "ctx.fillStyle = 'hsl",
  "ctx.fillStyle = n > 100 ? (n++, '#000') : 'hsl",
);

/** After a few seconds, the player swaps its video for a message. */
const ERRORS = `${PLAYER}<script>
  setTimeout(() => { v.parentNode.textContent = 'Error 232011'; }, 4500);
</script>`;

/** From the uBlock Origin list. The engine alone reads it as "block every address with de or in". */
const MISREAD =
  '/^https:\\/\\/[0-9a-z]{6,12}\\.(?:com|de|in)(?:\\/[a-z]{2,10}){1,3}$/$script,xhr,3p,from=~edu|~gov,to=com|de|in,ipaddress=/^64\\.120\\.116\\.15[34]$/';

const page = (body: string) => `<!doctype html><title>Match page</title>
<body style="margin:0;background:#fff"><div style="height:900px">Header and ads</div>${body}
<div style="height:2000px">Comments</div>`;

interface Updates {
  key: string;
  /** What the server answers, by address. */
  served: Map<string, string>;
  /** Offers a version signed with the right key. What it holds is not really an app. */
  publish(version: string): void;
}

function createUpdates(): Updates {
  const folder = mkdtempSync(join(tmpdir(), 'multiview-key-'));
  const tool = (...args: string[]) =>
    execFileSync('node', ['scripts/update-key.mjs', ...args], {
      encoding: 'utf8',
      env: { ...process.env, MV_UPDATE_KEY_FILE: join(folder, 'key.pem') },
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  const served = new Map<string, string>();
  return {
    key: tool('public', '--new'),
    served,
    publish(version) {
      for (const arch of ['arm64', 'x64']) {
        const name = `MultiView-Streamer-${version}-${arch}.zip`;
        writeFileSync(join(folder, name), 'not an app');
        served.set(`/download/v${version}/${name}`, 'not an app');
      }
      tool('sign', version, '1.0', folder);
      const manifest = readFileSync(join(folder, 'update.json'), 'utf8');
      served.set(`/download/v${version}/update.json`, manifest);
      const release = { tag_name: `v${version}`, assets: [{ name: 'update.json' }] };
      served.set('/releases.json', JSON.stringify([release]));
    },
  };
}

export interface Site {
  /** A page on 127.0.0.1 whose player is in a frame from localhost, which is another site. */
  match: string;
  other: string;
  /** On the site of `match`, but its server sends the visitor to `other`. */
  hop: string;
  /** The same pages at a name that tests can pretend is on the internet. */
  named: string;
  flaky: string;
  /** Never there, so it stays dead. */
  gone: string;
  freezes: string;
  stubborn: string;
  adverts: string;
  adLists: string;
  dangerList: string;
  /** On a site from that list. */
  danger: string;
  updates: Updates & { url: string };
  scores: string;
  /** A sign-in page. Its password field is at the top left, and below it one for a name. */
  login: string;
  /** The same, in a frame from another site. */
  framed: string;
  still: string;
  dark: string;
  refuses: string;
  errors: string;
  hits(path: string): number;
}

export interface App {
  app: ElectronApplication;
  ui: Page;
  /** The toolbar of the app's window. */
  bar: Page;
  add(url: string): Promise<void>;
  snapshot(): Promise<Snapshot>;
  /** Runs code in the first frame, of any stream page, whose address contains `where`. */
  inFrame<T>(where: string, code: string): Promise<T>;
  /** Opens the layer for dragging streams, and gives its page. */
  arrange(): Promise<Page>;
  /** Picks an item from the application menu. */
  menu(...path: [string, string]): Promise<void>;
  /** Presses a menu shortcut while the page whose address contains `where` has the focus. */
  press(where: string, key: string, ...modifiers: 'shift'[]): Promise<void>;
  /** Lets `open` bring up a menu of the system, and picks an item from it. */
  pick(open: () => Promise<void>, item: string): Promise<void>;
  /** Picks an item from the menu of a tab. */
  inTab(index: number, item: string, bar?: Page): Promise<void>;
  restart(): Promise<void>;
}

async function serve(): Promise<{ server: Server; site: Site }> {
  const counts = new Map<string, number>();
  const updates = createUpdates();
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const hit = (counts.get(path) ?? 0) + 1;
    counts.set(path, hit);
    const update = updates.served.get(path);
    if (update !== undefined) return void res.end(update);
    const { port } = server.address() as AddressInfo;
    const other = `http://localhost:${port}`;
    const pages: Record<string, string> = {
      '/match': page(
        `<div style="filter:blur(0);width:500px"><iframe src="${other}/player" width="500" height="300"></iframe></div>`,
      ),
      '/player': PLAYER,
      '/freezes': FREEZES,
      '/stubborn': STUBBORN,
      '/still': STILL,
      '/dark': DARK,
      '/refuses': page('')
        .replace('Header and ads', '')
        .replace('Comments', 'Player failed to load. (Error Code: 101102)'),
      '/errors': ERRORS,
      '/adverts': page(
        `<script src="${other}/ad.js"></script><script src="${other}/fine.js"></script>
        <script src="${other}/video/index.js"></script>`,
      ),
      '/ad.js': '',
      '/fine.js': '',
      '/video/index.js': '',
      '/list.txt': `/ad.js$script\n${MISREAD}\n`,
      '/dangerous.txt': '! A list\n||danger.test^\n',
      '/elsewhere': page('Elsewhere'),
      '/scores': page('Live scores'),
      '/lineups': page('Lineups'),
      '/login': `<!doctype html><title>Your Bank</title><body style="margin:0">
        <input id="p" type="password" autofocus style="display:block;width:300px;height:40px">
        <input id="user" style="display:block;width:300px;height:40px">
        <script>window.keys = []; addEventListener('keydown', (e) => keys.push(e.key), true);</script>`,
      '/framed': `<!doctype html><title>Framed</title><body style="margin:0">
        <iframe src="${other}/login" style="border:0;width:400px;height:200px"></iframe>`,
      '/': page('<a href="/match" target="_blank" style="position:fixed;inset:0">Tonight</a>'),
      '/flaky': page('Recovered'),
    };
    if (path === '/gone') {
      res.writeHead(503).end();
      return;
    }
    if (path === '/hop') {
      res.writeHead(302, { location: `${other}/elsewhere` }).end();
      return;
    }
    const html = pages[path];
    const status = html === undefined ? 404 : path === '/flaky' && hit === 1 ? 503 : 200;
    res.writeHead(status, { 'content-type': 'text/html' });
    // Deliver the page in two parts, because on a slow network a frame exists before its content.
    if (html?.startsWith('<')) res.write('<!doctype html><title>Loading</title>'.padEnd(2048));
    setTimeout(() => res.end(html ?? 'none'), 300);
  });
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;
  const own = `http://127.0.0.1:${port}`;
  return {
    server,
    site: {
      match: `${own}/match`,
      other: `http://localhost:${port}/elsewhere`,
      hop: `${own}/hop`,
      named: `http://stream.test:${port}`,
      flaky: `${own}/flaky`,
      gone: `${own}/gone`,
      freezes: `${own}/freezes`,
      stubborn: `${own}/stubborn`,
      refuses: `${own}/refuses`,
      dark: `${own}/dark`,
      still: `${own}/still`,
      errors: `${own}/errors`,
      adverts: `${own}/adverts`,
      scores: `${own}/scores`,
      login: `${own}/login`,
      framed: `${own}/framed`,
      adLists: `${own}/list.txt`,
      dangerList: `${own}/dangerous.txt`,
      danger: `http://www.danger.test:${port}/scores`,
      updates: { ...updates, url: own },
      hits: (path) => counts.get(path) ?? 0,
    },
  };
}

/** The toolbar of a screen, which is a page of its own. */
export async function barOf(app: ElectronApplication, screen: number): Promise<Page> {
  const found = async () => {
    for (const page of app.windows().filter((p) => p.url().endsWith('/toolbar.html'))) {
      const own = await page
        .evaluate(
          () => new Promise<number>((done) => window.multiview.onSnapshot((s) => done(s.screen))),
        )
        .catch(() => -1);
      if (own === screen) return page;
    }
    return undefined;
  };
  for (let tries = 0; tries < 50; tries++) {
    const page = await found();
    if (page) return page;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`No toolbar on screen ${screen}`);
}

export const test = base.extend<{ site: Site; mv: App }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured argument.
  site: async ({}, use) => {
    const { server, site } = await serve();
    await use(site);
    server.closeAllConnections();
    server.close();
  },
  mv: async ({ site }, use) => {
    const profile = mkdtempSync(join(tmpdir(), 'multiview-'));
    const launch = async () => {
      const root = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
      const app = await _electron.launch({
        args: [
          '.',
          `--user-data-dir=${profile}`,
          '--host-resolver-rules=MAP *.test 127.0.0.1',
          ...root,
        ],
        env: {
          ...(process.env as Record<string, string>),
          MV_STALL_MS: '3000',
          MV_STILL_MS: '5000',
          MV_AD_LISTS: site.adLists,
          MV_DANGER_LIST: site.dangerList,
          MV_UPDATE_URL: site.updates.url,
          MV_UPDATE_KEY: site.updates.key,
        },
      });
      // Electron shows a window about an error in the main process and waits, which looks like a freeze.
      app.process().stderr?.on('data', (text) => {
        if (`${text}`.includes('Uncaught in the app')) console.error(`${text}`);
      });
      await app.evaluate(() => {
        process.on('uncaughtException', (error) => {
          console.error('Uncaught in the app:', error);
          process.exit(70);
        });
      });
      // Streams restored at start count as windows too, and one of them can be the first.
      const isUi = (p: Page) => p.url().endsWith('/index.html');
      const ui =
        app.windows().find(isUi) ?? (await app.waitForEvent('window', { predicate: isUi }));
      const bar = await barOf(app, 0);
      await ui.evaluate(() => {
        const w = window as unknown as { last: unknown };
        window.multiview.onSnapshot((s) => {
          w.last = s;
        });
      });
      return { app, ui, bar };
    };
    const mv: App = {
      ...(await launch()),
      async add(url) {
        await mv.bar.locator('#add').click();
        await mv.bar.locator('#add-input').fill(url);
        await mv.bar.locator('#add-input').press('Enter');
        await mv.bar.locator('#add-list').waitFor({ state: 'hidden' });
      },
      async pick(open, item) {
        await mv.app.evaluate(({ Menu }) => {
          Menu.prototype.popup = function (options) {
            Object.assign(globalThis, { opened: { items: this.items, closed: options?.callback } });
          };
        });
        await open();
        const labels = await mv.app.evaluate((_, item) => {
          type Opened = { items: Electron.MenuItem[]; closed?: () => void };
          const { items, closed } = (globalThis as unknown as { opened: Opened }).opened;
          items.find((i) => i.label === item)?.click();
          closed?.();
          return items.map((i) => i.label);
        }, item);
        if (!labels.includes(item)) throw new Error(`No ${item} among ${labels}`);
      },
      inTab: (index, item, bar = mv.bar) =>
        mv.pick(() => bar.locator('.tab').nth(index).click({ button: 'right' }), item),
      snapshot: () => mv.ui.evaluate(() => (window as unknown as { last: Snapshot }).last),
      inFrame: (where, code) =>
        mv.app.evaluate(
          async ({ webContents }, args) => {
            const frame = webContents
              .getAllWebContents()
              .flatMap((wc) => wc.mainFrame.framesInSubtree)
              .find((f) => f.url.includes(args.where));
            // Until the page has been read in, there is nothing to ask it. Callers poll.
            if (!frame) return null;
            const phase = await frame.executeJavaScript('document.readyState');
            return phase === 'loading' ? null : frame.executeJavaScript(args.code, true);
          },
          { where, code },
        ) as Promise<never>,
      async arrange() {
        const isBoard = (p: Page) => p.url().endsWith('/board.html');
        const opened = mv.app.waitForEvent('window', { predicate: isBoard });
        await mv.bar.getByRole('button', { name: 'Arrange' }).click();
        const board = await opened;
        await board.locator('.tile').first().waitFor();
        return board;
      },
      menu: (menu, item) =>
        mv.app.evaluate(
          ({ Menu }, [menu, item]) => {
            const top = Menu.getApplicationMenu()?.items.find((i) => i.label === menu);
            const found = top?.submenu?.items.find((i) => i.label === item);
            if (!found) throw new Error(`No menu item ${menu} > ${item}`);
            found.click();
          },
          [menu, item] as const,
        ),
      press: (where, key, ...modifiers) =>
        mv.app.evaluate(
          ({ webContents }, { where, keyCode, modifiers }) => {
            const page = webContents.getAllWebContents().find((w) => w.getURL().includes(where));
            if (!page) throw new Error(`No page with ${where}`);
            page.focus();
            page.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['control', ...modifiers] });
            page.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['control', ...modifiers] });
          },
          { where, keyCode: key, modifiers },
        ),
      async restart() {
        await mv.app.close();
        Object.assign(mv, await launch());
      },
    };
    await use(mv);
    await mv.app.close();
    rmSync(profile, { recursive: true, force: true });
  },
});

export { expect } from '@playwright/test';
