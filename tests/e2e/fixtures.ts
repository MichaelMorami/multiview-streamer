import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron,
  test as base,
  type ElectronApplication,
  expect,
  type Page,
} from '@playwright/test';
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

/**
 * An upright video whose site, as YouTube does, sizes and places the player anew whenever the window
 * changes, and moves what is around it.
 */
const UPRIGHT = PLAYER.replace('width="320" height="180"', 'width="180" height="320"').replace(
  '<script>',
  `<script>
  addEventListener('resize', () => {
    Object.assign(v.style, { left: '0px', top: '0px', width: innerHeight * 0.5 + 'px', height: innerHeight * 0.9 + 'px' });
    v.parentNode.style.transform = 'translateX(30px)';
  });
</script><script>`,
);

/**
 * A site that shows a list and a video in one document, as YouTube does. The player stays, hidden, behind the list.
 * Each entry of the list has a video that previews it.
 */
const BROWSE = PLAYER.replace(
  '<script>',
  `<main id="list" hidden><a href="#watch"><video id="teaser" autoplay muted style="width:500px;height:280px"></video></a></main>
<script>
  const player = v.parentNode;
  const show = () => { player.hidden = location.hash === '#list'; list.hidden = !player.hidden; };
  addEventListener('hashchange', show); show();
</script><script>`,
).concat('<script>teaser.srcObject = stream;</script>');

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

/**
 * A page that does everything to its document that could trip the helper in it, at random but always the
 * same for the same seed. After three seconds, or once the app has reloaded it, it is an ordinary player.
 */
const HOSTILE = `<!doctype html><title>Hostile</title><body><canvas id="c" width="320" height="180"></canvas><script>
  let seed = Number(new URLSearchParams(location.search).get('seed')) || 1;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const make = (name) => document.createElement(name);
  const canvas = c, ctx = c.getContext('2d'), stream = c.captureStream(25);
  setInterval(() => { ctx.fillStyle = 'hsl(' + random(360) + ' 80% 50%)'; ctx.fillRect(0, 0, 320, 180); }, 40);
  const video = () => Object.assign(make('video'), { muted: true, autoplay: true, width: 100 + random(900), height: 100 + random(600), srcObject: stream });
  const any = () => { const all = document.querySelectorAll('*'); return all[random(all.length)] ?? document; };
  const put = (what) => { const to = any(); (to.shadowRoot ?? to).append(what); };
  const pranks = [
    () => put(video()), () => put(video()), () => put(video()),
    () => { const frame = make('iframe'); frame.srcdoc = '<video></video><script>setInterval(() => parent.postMessage("multiview:has-video", "*"), 50)<' + '/script>'; frame.width = frame.height = 100 + random(600); put(frame); },
    () => { let at = make('div'); const top = at; for (let i = random(300); i > 0; i--) { const next = make('div'); (random(2) ? at.attachShadow({ mode: random(4) ? 'open' : 'closed' }) : at).append(next); at = next; } at.append(video()); put(top); },
    () => any().remove(),
    () => document.documentElement?.remove(),
    () => { document.documentElement?.remove(); document.append(make('html')); },
    () => document.documentElement?.append(make('body')),
    () => { document.open(); document.write('<body><video></video>'); document.close(); },
    () => any().removeAttribute?.('style'),
    () => document.querySelector('[data-multiview-target]')?.removeAttribute('data-multiview-target'),
    () => { for (const v of document.querySelectorAll('video')) { v.srcObject = null; v.src = 'data:video/mp4,x'; } },
    () => { document.querySelector('video')?.requestFullscreen().catch(() => {}); },
    () => { const s = make('style'); s.textContent = '* { all: unset !important; animation: x 1s infinite !important; } @keyframes x { to { transform: scale(0); } }'; put(s); },
    () => { Element.prototype.getBoundingClientRect = () => { throw 1; }; Document.prototype.querySelectorAll = undefined; Element.prototype.remove = null; },
    () => { const v = document.querySelector('video'); if (v) Object.defineProperty(v, 'currentTime', { get() { throw 1; } }); },
    () => history.pushState({}, '', '#' + random(1000)),
  ];
  const { getBoundingClientRect, remove } = Element.prototype, { querySelectorAll } = Document.prototype;
  const timer = setInterval(() => { for (let i = 0; i < 5; i++) try { pranks[random(pranks.length)](); } catch {} }, 20);
  setTimeout(() => {
    clearInterval(timer);
    Object.assign(Element.prototype, { getBoundingClientRect, remove }); Document.prototype.querySelectorAll = querySelectorAll;
    document.exitFullscreen().catch(() => {});
    const html = make('html'), body = make('body'), last = video();
    last.id = 'last'; last.width = 400; last.height = 225; html.append(body); body.append(last);
    document.documentElement?.remove(); document.append(html);
  }, sessionStorage.length ? 0 : 3000);
  sessionStorage.seen = 1;
</script>`;

/** From the uBlock Origin list. The engine alone reads it as "block every address with de or in". */
const MISREAD =
  '/^https:\\/\\/[0-9a-z]{6,12}\\.(?:com|de|in)(?:\\/[a-z]{2,10}){1,3}$/$script,xhr,3p,from=~edu|~gov,to=com|de|in,ipaddress=/^64\\.120\\.116\\.15[34]$/';

const page = (body: string) => `<!doctype html><title>Match page</title>
<body style="margin:0;background:#fff"><div style="height:900px">Header and ads</div>${body}
<div style="height:2000px">Comments</div>`;

/** Names the icons that are in its address, one after the other. */
const ICONS = `<!doctype html><title>Icons</title><script>
  document.cookie = 'who=me';
  for (const at of new URLSearchParams(location.search).getAll('at'))
    document.head.append(Object.assign(document.createElement('link'), { rel: 'icon', href: at }));
</script>`;

interface Updates {
  key: string;
  /** What the server answers, by address. */
  served: Map<string, string>;
  /** Offers a version signed with the right key. What it holds is not really an app. */
  publish(version: string, news?: string): void;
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
    publish(version, news = '') {
      for (const arch of ['arm64', 'x64']) {
        const name = `MultiView-Streamer-${version}-${arch}.zip`;
        writeFileSync(join(folder, name), 'not an app');
        served.set(`/download/v${version}/${name}`, 'not an app');
      }
      tool('sign', version, '1.0', folder, news);
      const manifest = readFileSync(join(folder, 'update.json'), 'utf8');
      served.set(`/download/v${version}/update.json`, manifest);
      const release = { tag_name: `v${version}`, assets: [{ name: 'update.json' }] };
      served.set('/releases.json', JSON.stringify([release]));
    },
  };
}

declare global {
  /**
   * In the app: does something when nothing else is going on, as real clicks do. What a test evaluates
   * can cut in while the app is in the middle of a function, and then take away what that is using.
   */
  var betweenSteps: (act: () => void) => Promise<void>;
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
  upright: string;
  browse: string;
  adverts: string;
  adLists: string;
  dangerList: string;
  /** On a site from that list. */
  danger: string;
  updates: Updates & { url: string };
  scores: string;
  /** Names an icon for each `at` in the query that a test puts at its end. */
  icons: string;
  /** The cookies that came with the last request for /icon.svg. */
  iconCookies(): string | undefined;
  /** A sign-in page. Its password field is at the top left, and below it one for a name. */
  login: string;
  /** The same, in a frame from another site. */
  framed: string;
  still: string;
  /** The server never answers. */
  silent: string;
  /** The server answers after two seconds. */
  slow: string;
  dark: string;
  refuses: string;
  errors: string;
  /** Needs a seed at its end. */
  hostile: string;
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
  /** Lets `open` bring up a menu of the system, and picks an item from it or from a menu inside it. */
  pick(open: () => Promise<void>, item: string): Promise<void>;
  /** The menu of a stream that is open in one of the windows. */
  streamMenu(): Promise<Page>;
  /** Picks an item from the menu of a tab, and closes it. */
  inTab(index: number, item: string, bar?: Page): Promise<void>;
  restart(): Promise<void>;
}

async function serve(): Promise<{ server: Server; site: Site }> {
  const counts = new Map<string, number>();
  const updates = createUpdates();
  let iconCookies: string | undefined;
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
      '/upright': UPRIGHT,
      '/browse': BROWSE,
      '/still': STILL,
      '/dark': DARK,
      '/refuses': page('')
        .replace('Header and ads', '')
        .replace('Comments', 'Player failed to load. (Error Code: 101102)'),
      '/errors': ERRORS,
      '/hostile': HOSTILE,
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
      '/icons': ICONS,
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
    if (path === '/icon.svg') {
      iconCookies = req.headers.cookie ?? '';
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path fill="#f00" d="M0 0h9v9H0z"/></svg>',
      );
      return;
    }
    if (path === '/icon.png') return void res.end(readFileSync('build/icons/64x64.png'));
    if (path === '/huge.png') return void res.end(Buffer.alloc(2_000_000));
    if (path === '/gone') {
      res.writeHead(503).end();
      return;
    }
    if (path === '/hop') {
      res.writeHead(302, { location: `${other}/elsewhere` }).end();
      return;
    }
    if (path === '/silent') return;
    if (path === '/slow') {
      setTimeout(() => res.end('slow'), 2000);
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
      upright: `${own}/upright`,
      browse: `${own}/browse`,
      refuses: `${own}/refuses`,
      dark: `${own}/dark`,
      still: `${own}/still`,
      silent: `${own}/silent`,
      slow: `${own}/slow`,
      errors: `${own}/errors`,
      hostile: `${own}/hostile?seed=`,
      adverts: `${own}/adverts`,
      scores: `${own}/scores`,
      icons: `${own}/icons`,
      iconCookies: () => iconCookies,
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

/**
 * Notes every error that nothing caught: in the app itself, in its pages, and in the helper inside of
 * stream pages. What the scripts of those pages do wrong is their own business.
 */
async function watchErrors(app: ElectronApplication): Promise<() => Promise<string[]>> {
  const noted = await app.evaluateHandle(({ app, webContents }) => {
    const noted: string[] = [];
    process.on('uncaughtException', (error) => noted.push(`App: ${error.stack}`));
    process.on('unhandledRejection', (error) => noted.push(`App, promise: ${error}`));
    const watch = (contents: Electron.WebContents) =>
      contents.on('console-message', ({ level, message, sourceId, lineNumber }) => {
        const ours = /^file:|tile-preload|ui-preload|sandbox_bundle/.test(sourceId);
        if (level === 'error' && ours) noted.push(`${sourceId}:${lineNumber}: ${message}`);
      });
    webContents.getAllWebContents().forEach(watch);
    app.on('web-contents-created', (_event, contents) => watch(contents));
    return noted;
  });
  return () => noted.evaluate((all) => all);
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
    let errors: () => Promise<string[]> = async () => [];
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
      errors = await watchErrors(app);
      await app.evaluate(() => {
        globalThis.betweenSteps = (act) =>
          new Promise((done, fail) => {
            setImmediate(() => {
              try {
                act();
                done();
              } catch (error) {
                fail(error);
              }
            });
          });
      });
      // Streams restored at start count as windows too, and one of them can be the first.
      const isUi = (p: Page) => p.url().endsWith('/index.html');
      const ui =
        app.windows().find(isUi) ?? (await app.waitForEvent('window', { predicate: isUi }));
      const bar = await barOf(app, 0);
      await ui.evaluate(() => {
        const w = window as unknown as { last: unknown };
        // The first one takes a moment, and a test may ask for it at once.
        return new Promise<void>((done) =>
          window.multiview.onSnapshot((s) => {
            w.last = s;
            done();
          }),
        );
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
          const all = items.flatMap((i) => [i, ...(i.submenu?.items ?? [])]);
          const labels = all.map((i) => i.label);
          return betweenSteps(() => {
            all.find((i) => i.label === item)?.click();
            closed?.();
          }).then(() => labels);
        }, item);
        if (!labels.includes(item)) throw new Error(`No ${item} among ${labels}`);
      },
      async streamMenu() {
        const pages = mv.app.windows().filter((p) => p.url().endsWith('/menu.html'));
        const isOpen = (page: Page) =>
          page
            .locator('.list:visible')
            .count()
            .catch(() => 0);
        let open: Page | undefined;
        await expect
          .poll(async () => {
            for (const page of pages) if (await isOpen(page)) open = page;
            return open !== undefined;
          })
          .toBe(true);
        return open as Page;
      },
      async inTab(index, item, bar = mv.bar) {
        await bar.locator('.tab').nth(index).click({ button: 'right' });
        const page = await mv.streamMenu();
        await page.locator('#menu').getByRole('button', { name: item, exact: true }).click();
        if (await page.locator('#menu').isVisible()) await page.keyboard.press('Escape');
        await expect(page.locator('#menu')).toBeHidden();
      },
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
            // A page that is replaced at this moment never answers. That counts as nothing to ask, too.
            const ask = (code: string, byUser = false) =>
              Promise.race([
                frame.executeJavaScript(code, byUser),
                new Promise((done) => setTimeout(done, 3_000, null)),
              ]);
            const phase = await ask('document.readyState');
            return phase === null || phase === 'loading' ? null : ask(args.code, true);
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
            return betweenSteps(() => found.click());
          },
          [menu, item] as const,
        ),
      press: (where, key, ...modifiers) =>
        mv.app.evaluate(
          async ({ webContents }, { where, keyCode, modifiers }) => {
            const page = webContents.getAllWebContents().find((w) => w.getURL().includes(where));
            if (!page) throw new Error(`No page with ${where}`);
            // The focus arrives a little later, and other tests on the same screen can take it away. A key
            // that is pressed without it is lost.
            for (let tries = 0; tries < 50; tries++) {
              page.focus();
              if (await page.executeJavaScript('document.hasFocus()')) break;
              await new Promise((done) => setTimeout(done, 100));
            }
            page.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['control', ...modifiers] });
            page.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['control', ...modifiers] });
          },
          { where, keyCode: key, modifiers },
        ),
      async restart() {
        expect(await errors()).toEqual([]);
        await mv.app.close();
        Object.assign(mv, await launch());
      },
    };
    await use(mv);
    expect(await errors()).toEqual([]);
    await mv.app.close();
    rmSync(profile, { recursive: true, force: true });
  },
});

/** The real pointer of the test machine rests on the window, and now and then it breaks up a drag. */
export const untilDone = (attempt: () => Promise<void>) =>
  expect(attempt).toPass({ timeout: 20_000 });

export { expect };
