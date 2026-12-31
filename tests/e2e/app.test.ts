import type { Page } from '@playwright/test';
import type { Command, Snapshot } from '../../src/shared/ipc';
import type { Rect } from '../../src/shared/layout';
import { type App, barOf, expect, test, untilDone } from './fixtures';

const VIDEO_BOX = `(() => { const r = document.querySelector('video').getBoundingClientRect();
  return [r.x, r.y, r.width - innerWidth, r.height - innerHeight].map(Math.round).join(); })()`;
const FRAME_BOX = VIDEO_BOX.replace("'video'", "'iframe'");

const button = (bar: Page, id: string) => bar.locator(`#buttons [data-id="${id}"]`);

async function closeTab(bar: Page, index: number): Promise<void> {
  await bar.locator('.tab').nth(index).hover();
  await bar.locator('.tab .close').nth(index).click();
}

test('adds streams, tells bad links apart, and remembers everything', async ({ mv, site }) => {
  await expect(mv.ui.getByText('Watch every match at once')).toBeVisible();
  await mv.ui.locator('#home-input').fill('not a link');
  await mv.ui.locator('#home-input').press('Enter');
  await expect(mv.ui.getByRole('alert')).toHaveText('That is not a web link.');
  await mv.bar.locator('#add').click();
  await mv.bar.locator('#add-input').fill('not a link');
  await mv.bar.locator('#add-input').press('Enter');
  await expect(mv.bar.getByRole('alert')).toHaveText('That is not a web link.');
  await mv.bar.locator('#add-input').press('Escape');
  await expect(mv.bar.locator('#add-list')).toBeHidden();

  await mv.add(site.match);
  await mv.add(site.other);
  await expect(mv.bar.locator('.tab')).toHaveCount(2);
  await expect(mv.ui.getByText('Watch every match at once')).toBeHidden();
  await mv.pick(() => button(mv.bar, 'sound').click(), 'Main only');

  await mv.restart();
  await expect(mv.bar.locator('.tab')).toHaveCount(2);
  await expect(button(mv.bar, 'sound')).toHaveAttribute('title', /^Sound: main only/);
});

test('never covers the toolbar or another stream', async ({ mv, site }) => {
  for (let i = 0; i < 5; i++) await mv.add(site.match);
  const tops = async () => Object.values((await mv.snapshot()).tiles).map((t) => t.rect.y);
  await expect.poll(async () => (await tops()).length).toBe(5);
  expect(Math.min(...(await tops()))).toBeGreaterThanOrEqual(30);

  await mv.menu('View', 'Keep Toolbar in View or Hide It');
  await expect.poll(async () => Math.min(...(await tops()))).toBeLessThan(30);
});

test('enlarges a video in a frame from another site, and gives the page back', async ({
  mv,
  site,
}) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');
  await expect.poll(() => mv.inFrame('/match', FRAME_BOX)).toBe('0,0,0,0');
  const ad = `getComputedStyle(document.getElementById('player-ad')).visibility`;
  expect(await mv.inFrame('/player', ad)).toBe('hidden');

  await mv.inTab(0, 'Show the whole page');
  await expect.poll(() => mv.inFrame('/player', ad)).toBe('visible');
  const width = `document.querySelector('iframe').getBoundingClientRect().width`;
  await expect.poll(() => mv.inFrame('/match', width)).toBeLessThan(510);
  expect(await mv.inFrame('/player', `document.querySelector('video').style.cssText`)).toBe(
    'width: 400px; height: 225px;',
  );
});

test('keeps a video in the middle when its site sizes it again', async ({ mv, site }) => {
  await mv.add(site.upright);
  await mv.add(site.other);
  await expect.poll(() => mv.inFrame('/upright', VIDEO_BOX)).toBe('0,0,0,0');
  const width = () => mv.inFrame<number>('/upright', 'innerWidth');
  const shared = await width();

  await closeTab(mv.bar, 1);
  await expect.poll(width).toBeGreaterThan(shared);
  const own = `document.querySelector('video').style.left`;
  await expect.poll(() => mv.inFrame('/upright', own)).toBe('0px');
  await expect.poll(() => mv.inFrame('/upright', VIDEO_BOX)).toBe('0,0,0,0');
});

/** What can be seen in the middle of a tile. Videos have a colour there, and what covers or replaces them is grey or black. */
const middleOf = (mv: App, path: string) =>
  mv.app.evaluate(async ({ webContents }, path) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().endsWith(path));
    const image = await page?.capturePage().catch(() => null);
    if (!image || image.isEmpty()) return 'nothing';
    const { width, height } = image.getSize();
    const [b = 0, g = 0, r = 0] = image
      .crop({ x: width >> 1, y: height >> 1, width: 1, height: 1 })
      .toBitmap();
    return Math.max(r, g, b) - Math.min(r, g, b) > 60 ? 'video' : 'something else';
  }, path);

test('shows the video above adverts that insist on covering it', async ({ mv, site }) => {
  await mv.add(site.stubborn);
  const middle = () => middleOf(mv, '/stubborn');
  await expect.poll(middle).toBe('video');

  await mv.inTab(0, 'Show the whole page');
  await expect.poll(middle).toBe('something else');
});

test('keeps showing a video that its site moves within the page', async ({ mv, site }) => {
  await mv.add(site.upright);
  await expect.poll(() => mv.inFrame('/upright', VIDEO_BOX)).toBe('0,0,0,0');

  // YouTube does this while the video plays, when the tile becomes narrow or wide.
  await mv.inFrame(
    '/upright',
    `document.body.append(document.createElement('main'));
    document.querySelector('main').append(v); v.play(); 1`,
  );
  const marked = (where: string) =>
    mv.inFrame(
      '/upright',
      `document.querySelector('${where}').hasAttribute('data-multiview-path')`,
    );
  await expect.poll(() => marked('main')).toBe(true);
  expect(await marked('div')).toBe(false);
  await expect.poll(() => middleOf(mv, '/upright')).toBe('video');
});

test('shows the list of a site again when its player is hidden behind it', async ({ mv, site }) => {
  await mv.add(site.browse);
  await expect.poll(() => mv.inFrame('/browse', VIDEO_BOX)).toBe('0,0,0,0');
  await mv.inFrame('/browse', `window.sameDocument = true; location.hash = '#list'; 1`);

  const list = `getComputedStyle(document.getElementById('list')).visibility`;
  await expect.poll(() => mv.inFrame('/browse', list)).toBe('visible');
  // Neither the preview in the list nor the missing video may change that. A dead player is reloaded sooner.
  await mv.ui.waitForTimeout(5_000);
  expect(await mv.inFrame('/browse', list)).toBe('visible');
  expect(await mv.inFrame('/browse', `!teaser.paused && window.sameDocument`)).toBe(true);

  await mv.inFrame('/browse', `location.hash = '#watch'; 1`);
  await expect.poll(() => mv.inFrame('/browse', VIDEO_BOX)).toBe('0,0,0,0');
});

test('refuses requests to advert addresses, unless they are allowed', async ({ mv, site }) => {
  await expect.poll(() => site.hits('/list.txt')).toBe(1);
  await mv.add(site.adverts);
  await expect.poll(() => site.hits('/fine.js')).toBe(1);
  // The list also holds a rule that the engine misreads, which used to block this one.
  await expect.poll(() => site.hits('/video/index.js')).toBe(1);
  expect(site.hits('/ad.js')).toBe(0);

  await mv.menu('Streams', 'Block or Allow Adverts in Main');
  await expect.poll(() => site.hits('/ad.js')).toBe(1);
  await mv.inTab(0, 'Adverts allowed');
  await expect.poll(() => site.hits('/fine.js')).toBe(3);
  expect(site.hits('/ad.js')).toBe(1);
});

for (const side of ['top', 'left'] as const) {
  test(`hides the toolbar at the ${side}, and brings it out when the pointer rests there`, async ({
    mv,
    site,
  }) => {
    const at = (depth: number) =>
      side === 'top' ? pointAt(mv, 300, depth) : pointAt(mv, depth, 300);
    const isOut = async () => (await mv.snapshot()).bar.out;
    const places = async () => Object.values((await mv.snapshot()).tiles).map((t) => t.rect);
    if (side === 'left') await mv.menu('View', 'Tabs at the Top / at the Side');
    await mv.add(site.match);
    await at(400);
    await mv.bar.locator('#more').click();
    await mv.bar.getByRole('button', { name: /^Hide the toolbar/ }).click();
    await expect.poll(isOut).toBe(false);
    const whole = await places();
    expect((await mv.snapshot()).stage).toMatchObject({ x: 0, y: 0 });

    const isHint = (p: Page) => p.url().includes('/hint.html?for=toolbar');
    const hint = mv.app.windows().find(isHint) as Page;
    await expect(hint.locator('.near')).toHaveCount(0);
    await at(40);
    await expect(hint.locator('.near')).toHaveCount(1);
    await at(1);
    await expect.poll(isOut).toBe(true);
    await at(25);
    await mv.ui.waitForTimeout(400);
    expect(await isOut()).toBe(true);
    // It lies over the streams, which stay as they are.
    expect(await places()).toEqual(whole);
    await at(400);
    await expect.poll(isOut).toBe(false);

    // The key brings it out to add a stream, and it stays while the list is open.
    await mv.menu('Streams', 'Add Stream…');
    await expect(mv.bar.locator('#add-input')).toBeFocused();
    await mv.ui.waitForTimeout(400);
    expect(await isOut()).toBe(true);
    await mv.bar.locator('#add-input').press('Escape');
    await expect.poll(isOut).toBe(false);

    // Its buttons are needed while arranging, so then it stays.
    await mv.menu('Streams', 'Add Stream…');
    await mv.bar.locator('#add-input').fill(site.other);
    await mv.bar.locator('#add-input').press('Enter');
    await expect.poll(isOut).toBe(false);
    await mv.menu('View', 'Arrange Streams');
    await expect.poll(isOut).toBe(true);
    await mv.bar.getByRole('button', { name: 'Done' }).click();
    await expect.poll(isOut).toBe(false);

    await mv.menu('View', 'Keep Toolbar in View or Hide It');
    await expect.poll(isOut).toBe(true);
    await mv.ui.waitForTimeout(400);
    expect(await isOut()).toBe(true);
    await mv.restart();
    expect((await mv.snapshot()).bar).toMatchObject({ side, hiding: false });
  });
}

test('brings the hidden toolbar out below the menu bar in full screen on a Mac', async ({
  mv,
  site,
}) => {
  await mv.add(site.match);
  // A MacBook with a camera in its screen: the window starts at 33, and the menu bar is above that.
  const point = (y: number) =>
    mv.app.evaluate(({ screen }, y) => {
      screen.getCursorScreenPoint = () => ({ x: 400, y });
    }, y);
  await point(500);
  await mv.app.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows()[0] as Electron.BrowserWindow;
    const [width = 0, height = 0] = window.getContentSize();
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    window.setWindowButtonVisibility = () => {};
    window.isFullScreen = () => true;
    window.getContentBounds = () => ({ x: 0, y: 33, width, height });
    const real = screen.getPrimaryDisplay();
    const bounds = { x: 0, y: 0, width, height: height + 33 };
    const workArea = { ...bounds, y: 32, height: height + 1 };
    screen.getDisplayMatching = () => ({ ...real, bounds, workArea });
  });
  /** Where the toolbar is in the window. */
  const top = () =>
    mv.app.evaluate(({ BrowserWindow }) => {
      const views = BrowserWindow.getAllWindows()[0]?.contentView.children ?? [];
      const bar = views.find((v) =>
        (v as Electron.WebContentsView).webContents?.getURL().endsWith('/toolbar.html'),
      );
      return bar?.getVisible() ? bar.getBounds().y : null;
    });
  await mv.menu('View', 'Keep Toolbar in View or Hide It');
  await expect.poll(top).toBe(null);
  await point(0);
  await expect.poll(top).toBe(32);
  // Still there while the pointer is on the menu bar.
  await point(15);
  await mv.ui.waitForTimeout(400);
  expect(await top()).toBe(32);
  // When the pointer goes on, the menu bar leaves. The toolbar moves up with it, and stays out.
  await point(33 + 32 + 15);
  await expect.poll(top).toBe(0);
  await mv.ui.waitForTimeout(400);
  expect(await top()).toBe(0);
  await point(33 + 15);
  await mv.ui.waitForTimeout(400);
  expect(await top()).toBe(0);
  await point(0);
  await expect.poll(top).toBe(32);
  await point(500);
  await expect.poll(top).toBe(null);
});

test('moves the window by an empty part of the toolbar, and not by a tab', async ({ mv, site }) => {
  await mv.add(site.match);
  /** Where the window went, because a window manager could refuse, and a test machine has none. */
  const moves = await mv.app.evaluateHandle(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0] as Electron.BrowserWindow;
    const moves: number[][] = [];
    window.getBounds = () => ({ x: 100, y: 200, width: 1440, height: 850 });
    window.setBounds = ({ x = 0, y = 0, width = 0, height = 0 }) =>
      void moves.push([x, y, width, height]);
    return moves;
  });
  const last = () => moves.evaluate((all) => all.at(-1)?.join());
  const point = (x: number, y: number) =>
    mv.app.evaluate(
      ({ screen }, p) => {
        screen.getCursorScreenPoint = () => p;
      },
      { x, y },
    );
  await point(500, 300);
  const press = (selector: string, type: string) =>
    mv.bar.locator(selector).evaluate((element, type) => {
      const bar = document.getElementById('toolbar') as HTMLElement;
      bar.setPointerCapture = () => {};
      element.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, bubbles: true }));
    }, type);
  await press('.tab .name', 'pointerdown');
  await mv.ui.waitForTimeout(200);
  expect(await last()).toBeUndefined();
  await press('#tools', 'pointerdown');
  await point(540, 290);
  await expect.poll(last).toBe('140,190,1440,850');
  await press('#toolbar', 'lostpointercapture');
  await point(900, 900);
  await mv.ui.waitForTimeout(200);
  expect(await last()).toBe('140,190,1440,850');
});

test('keeps tabs at the side at the width that the user drags', async ({ mv, site }) => {
  await mv.add(site.match);
  await mv.menu('View', 'Tabs at the Top / at the Side');
  const left = async () => (await mv.snapshot()).stage.x;
  await expect.poll(left).toBe(196);
  await expect(mv.bar.locator('.tab .host')).toHaveText('127.0.0.1');
  const drag = (type: string, screenX: number) =>
    mv.bar.locator('#edge').dispatchEvent(type, { button: 0, pointerId: 1, screenX });
  await mv.bar.locator('#edge').evaluate((e) => {
    e.setPointerCapture = () => {};
  });
  await drag('pointerdown', 500);
  await drag('pointermove', 560);
  await expect.poll(left).toBe(256);
  // Too narrow for names, so only the numbers stay.
  await drag('pointermove', 400);
  await expect.poll(left).toBe(72);
  await drag('lostpointercapture', 400);
  await expect(mv.bar.locator('.tab .title')).toBeHidden();
  await expect(mv.bar.locator('.tab .number')).toBeVisible();
  await mv.restart();
  await expect.poll(left).toBe(72);
});

test('lets the user choose and order the buttons of the toolbar', async ({ mv, site }) => {
  for (const url of [site.match, site.other]) await mv.add(url);
  // The page can arrive later than the clicks below, and its visits are counted there.
  await expect.poll(() => site.hits('/match')).toBe(1);
  const ids = () =>
    mv.bar
      .locator('#buttons button')
      .evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.id).join());
  await expect.poll(ids).toBe('layout,sound,screens,arrange');
  await mv.bar.locator('#more').click();
  const row = mv.bar.locator('#controls [data-id="reloadAll"]');
  await row.getByRole('button', { name: 'Put in the toolbar' }).click();
  await expect.poll(ids).toBe('layout,sound,screens,arrange,reloadAll');
  await expect(row.getByRole('button', { name: 'Take out of the toolbar' })).toBeVisible();
  // A button that comes back takes the place that it had.
  const sound = mv.bar.locator('#controls [data-id="sound"]');
  await sound.getByRole('button', { name: 'Take out of the toolbar' }).click();
  await expect.poll(ids).toBe('layout,screens,arrange,reloadAll');
  await sound.getByRole('button', { name: 'Put in the toolbar' }).click();
  await expect.poll(ids).toBe('layout,sound,screens,arrange,reloadAll');
  await mv.bar.keyboard.press('Escape');
  await expect(mv.bar.locator('#more-list')).toBeHidden();

  await untilDone(async () => {
    if ((await ids()).startsWith('reloadAll')) return;
    const [from, to] = [
      await button(mv.bar, 'reloadAll').boundingBox(),
      await button(mv.bar, 'layout').boundingBox(),
    ];
    if (!from || !to) throw new Error('No button');
    await mv.bar.mouse.move(from.x + 10, from.y + 10);
    await mv.bar.mouse.down();
    await mv.bar.mouse.move(to.x + 4, to.y + 10, { steps: 4 });
    // The others make room before it is dropped.
    const moved = await button(mv.bar, 'layout').evaluate(async (b) => {
      await Promise.all(b.getAnimations().map((a) => a.finished));
      return b.getBoundingClientRect().x;
    });
    const during = await ids();
    await mv.bar.mouse.up();
    expect(during).toBe('reloadAll,layout,sound,screens,arrange');
    expect(moved).toBeGreaterThan(to.x + 20);
    await expect.poll(ids, { timeout: 3_000 }).toBe(during);
  });
  // Letting go was not a click.
  expect(site.hits('/match')).toBe(1);
  // A drag that something breaks up leaves everything as it was.
  await untilDone(async () => {
    const box = await button(mv.bar, 'screens').boundingBox();
    if (!box) throw new Error('No button');
    await mv.bar.mouse.move(box.x + 10, box.y + 10);
    await mv.bar.mouse.down();
    await mv.bar.mouse.move(box.x - 100, box.y + 10, { steps: 4 });
    const during = await ids();
    await button(mv.bar, 'screens').dispatchEvent('pointercancel');
    await mv.bar.mouse.up();
    expect(during).not.toBe('reloadAll,layout,sound,screens,arrange');
    expect(await ids()).toBe('reloadAll,layout,sound,screens,arrange');
  });
  await button(mv.bar, 'sound').click({ button: 'right' });
  await expect.poll(ids).toBe('reloadAll,layout,screens,arrange');
  await mv.restart();
  await expect.poll(ids).toBe('reloadAll,layout,screens,arrange');
  await button(mv.bar, 'reloadAll').click();
  await expect.poll(() => site.hits('/match')).toBeGreaterThan(2);
});

test('greys out what cannot be used now, and says why', async ({ mv, site }) => {
  const arrange = button(mv.bar, 'arrange');
  const row = (id: string) => mv.bar.locator(`#controls [data-id="${id}"] button`).first();
  await expect(arrange).toBeDisabled();
  await expect(arrange).toHaveAttribute('title', /Add streams first/);
  await mv.add(site.match);
  await expect(arrange).toHaveAttribute('title', /Add another stream first/);
  await arrange.click({ force: true });
  await mv.bar.locator('#more').click();
  await expect(row('reopen')).toBeDisabled();
  await expect(row('reopen')).toHaveAttribute('title', /No stream was closed yet/);
  await row('arrange').click({ force: true });
  await expect(mv.bar.locator('#more-list')).toBeVisible();
  expect((await mv.snapshot()).arranging).toBe(false);
  await mv.bar.keyboard.press('Escape');

  await mv.add(site.other);
  await expect(arrange).toBeEnabled();
  await closeTab(mv.bar, 1);
  await expect(arrange).toBeDisabled();
  await expect(row('reopen')).not.toHaveAttribute('aria-disabled');
  // It can still be taken out of the toolbar.
  await arrange.click({ button: 'right', force: true });
  await expect(arrange).toHaveCount(0);
});

test('shows buttons on the stream under the pointer, and none on a page shown whole', async ({
  mv,
  site,
}) => {
  for (const url of [site.match, site.other]) await mv.add(url);
  const [first, second] = (await mv.snapshot()).state.streams.map((s) => s.id) as [string, string];
  const onto = async (id: string, moved = 0) => {
    const { x = 0, y = 0, width = 0, height = 0 } = (await mv.snapshot()).tiles[id]?.rect ?? {};
    await pointAt(mv, Math.round(x + width / 2) + moved, Math.round(y + height / 2));
  };
  const shown = async () => (await mv.snapshot()).corner;
  await onto(first);
  await expect.poll(shown).toBe(first);
  await onto(second);
  await expect.poll(shown).toBe(second);
  const corner = mv.app.windows().find((p) => p.url().endsWith('/corner.html')) as Page;
  await corner.getByRole('button', { name: 'Mute' }).click();
  await expect(corner.getByRole('button', { name: 'Unmute' })).toBeVisible();
  // The star is about the site that the stream is on now. The user has to want it there first.
  await mv.ui.evaluate(() =>
    window.multiview.send({ type: 'pin', bar: 'streamButtons', button: 'star', on: true }),
  );
  const favourites = async () => (await mv.snapshot()).state.favourites;
  await corner.getByRole('button', { name: /^Add .* to favourites$/ }).click();
  expect(await favourites()).toEqual([new URL('/', site.other).href]);
  await expect(corner.getByRole('button', { name: /^Remove .* from favourites$/ })).toBeVisible();
  await mv.inTab(1, 'Favourite');
  expect(await favourites()).toEqual([]);
  await expect(mv.bar.getByRole('button', { name: /^Muted/ })).toHaveCount(1);
  // They go when the pointer has been still for a while, and come back with it.
  await expect.poll(shown).toBe(null);
  await onto(second, 5);
  await expect.poll(shown).toBe(second);

  await mv.inTab(0, 'Show the whole page');
  await onto(first);
  await expect.poll(shown).toBe(null);
  await onto(first, 5);
  await mv.ui.waitForTimeout(300);
  expect(await shown()).toBe(null);
});

test('goes back and forward in a stream, and only offers that once there is somewhere to go', async ({
  mv,
  site,
}) => {
  await mv.add(site.other.replace('/elsewhere', '/'));
  await mv.add(site.login);
  const [id = ''] = (await mv.snapshot()).state.streams.map((s) => s.id);
  const now = async () => {
    const { state, tiles } = await mv.snapshot();
    const { status, canGoBack, canGoForward } = tiles[id] ?? {};
    const { pathname } = new URL(state.streams[0]?.url ?? '');
    return [pathname, status, canGoBack && 'back', canGoForward && 'forward']
      .filter(Boolean)
      .join();
  };
  const corner = mv.app.windows().find((p) => p.url().endsWith('/corner.html')) as Page;
  let moved = 0;
  /** The pointer has to move, or the buttons go. */
  const click = (name: string) =>
    untilDone(async () => {
      const { x = 0, y = 0 } = (await mv.snapshot()).tiles[id]?.rect ?? {};
      await pointAt(mv, Math.round(x) + 60 + (moved++ % 9), Math.round(y) + 60);
      await expect.poll(async () => (await mv.snapshot()).corner).toBe(id);
      await corner.getByRole('button', { name, exact: true }).click({ timeout: 1_000 });
    });
  const follow = (path: string) =>
    expect.poll(() => mv.inFrame('localhost', `location.href = '${path}'; 0`)).toBe(0);

  await expect.poll(now).toBe('/,ready');
  await click('Reload');
  const step = (name: RegExp) => corner.getByRole('button', { name });
  await expect(step(/^Back\s+There is no/)).toBeDisabled();
  await expect(step(/^Forward\s+There is no/)).toBeDisabled();
  await expect.poll(now).toBe('/,ready');

  await follow('/scores');
  await expect.poll(now).toBe('/scores,ready,back');
  // Loading a page again is not a step.
  await click('Reload');
  await expect.poll(() => site.hits('/scores')).toBe(2);
  await expect.poll(now).toBe('/scores,ready,back');
  await expect(step(/^Back$/)).toBeEnabled();
  await expect(step(/^Forward/)).toBeDisabled();
  await click('Back');
  await expect.poll(now).toBe('/,ready,forward');
  await click('Reload');
  await expect.poll(now).toBe('/,ready,forward');
  await click('Forward');
  await expect.poll(now).toBe('/scores,ready,back');

  // The other ways to do the same.
  await mv.inTab(0, 'Back');
  await expect.poll(now).toBe('/,ready,forward');
  await mv.menu('Streams', 'Watch Stream 1');
  await mv.menu('Streams', 'Forward in Main');
  await expect.poll(now).toBe('/scores,ready,back');
  await mv.menu('Streams', 'Back in Main');
  await expect.poll(now).toBe('/,ready,forward');
  expect(site.hits('/login')).toBe(1);
});

test('goes back from a question about another site, and from a page that is dead', async ({
  mv,
  site,
}) => {
  await mv.add(site.scores);
  const now = async () => {
    const { state, tiles } = await mv.snapshot();
    const [stream] = state.streams;
    return `${new URL(stream?.url ?? '').pathname} ${tiles[stream?.id ?? '']?.status}`;
  };
  await expect.poll(now).toBe('/scores ready');
  // The user allows another site, which sends them on to a third.
  await expect.poll(() => mv.inFrame('/scores', `location.href = '${site.named}/hop'; 0`)).toBe(0);
  await mv.bar.getByRole('button', { name: /This page tried to go to stream.test/ }).click();
  await expect(mv.ui.getByText(/wants to send you to localhost/)).toBeVisible();
  await mv.ui.getByRole('button', { name: 'Go back' }).click();
  await expect.poll(now).toBe('/scores ready');
  expect(site.hits('/scores')).toBe(1);

  await expect.poll(() => mv.inFrame('/scores', `location.href = '/lineups'; 0`)).toBe(0);
  await expect.poll(now).toBe('/lineups ready');
  await mv.app.evaluate(({ webContents }) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().endsWith('/lineups'));
    if (!page) throw new Error('The page is not open.');
    // Every new try fails too, so that it stays dead for as long as the test needs.
    page.loadURL = () => {
      page.emit('render-process-gone', {}, { reason: 'crashed' });
      return Promise.resolve();
    };
    page.forcefullyCrashRenderer();
  });
  await expect(mv.bar.getByRole('button', { name: /Click to reload/ })).toHaveCount(1);
  await mv.inTab(0, 'Back');
  await expect.poll(now).toBe('/scores ready');
  await expect.poll(() => mv.inFrame('/scores', 'document.body.innerText')).toMatch('Live scores');

  // The app leaves a dead link by itself, and then "back" does not lead to it.
  const dead = [site.gone, 'http://127.0.0.1:1/'];
  for (const link of dead) {
    const steps = async () => {
      const [tile] = Object.values((await mv.snapshot()).tiles);
      return `${await now()} ${tile?.canGoBack} ${tile?.canGoForward}`;
    };
    await expect.poll(() => mv.inFrame('/scores', `location.href = '${link}'; 0`)).toBe(0);
    await expect(mv.ui.getByText(/Reconnecting/)).toHaveCount(1);
    await expect.poll(steps).toBe('/scores ready false true');
  }
});

test('says on the tab that a stream is dead, and reloads it from there', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => site.hits('/match')).toBe(1);
  await expect(mv.bar.getByRole('button', { name: /Click to reload/ })).toHaveCount(0);
  await mv.add(site.gone);
  const sign = mv.bar.getByRole('button', { name: /Click to reload/ });
  await expect(sign).toHaveCount(1);
  await expect.poll(() => site.hits('/gone')).toBeGreaterThan(2);
  const before = site.hits('/gone');
  await sign.click();
  await expect.poll(() => site.hits('/gone')).toBeGreaterThan(before);
  expect(site.hits('/match')).toBe(1);
});

test('blocks pop-ups, hijacks and dialogs, and lets the user follow a link', async ({
  mv,
  site,
}) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  await mv.inFrame('/match', `window.open('${site.other}'); alert('x'); 1`);
  await mv.inFrame('/match', `location.href = '${site.other}'; 1`);
  const follow = mv.bar.getByRole('button', { name: /tried to go to localhost/ });
  await expect(follow).toBeVisible();
  expect(site.hits('/elsewhere')).toBe(0);
  expect(await mv.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(
    1,
  );
  expect(Object.values((await mv.snapshot()).tiles)[0]?.blockedPopups).toBe(1);

  await follow.click();
  await expect.poll(() => site.hits('/elsewhere')).toBe(1);
  await expect(follow).toBeHidden();
});

test('gives stream pages no access to the app or the device', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/player', '1')).toBe(1);
  for (const where of ['/match', '/player']) {
    const found = await mv.inFrame(
      where,
      `[typeof require, typeof process, typeof window.multiview].join()`,
    );
    expect(found).toBe('undefined,undefined,undefined');
  }
  const camera = await mv.inFrame(
    '/player',
    `navigator.permissions.query({ name: 'notifications' }).then((p) => p.state)`,
  );
  expect(camera).not.toBe('granted');
});

test('plays the main stream in full and the others quietly', async ({ mv, site }) => {
  await mv.add(site.match);
  const volume = `document.querySelector('video').volume`;
  const muted = `document.querySelector('video').muted`;
  await expect.poll(() => mv.inFrame('/player', muted)).toBe(false);
  expect(await mv.inFrame('/player', volume)).toBe(1);

  await mv.add(site.other);
  await mv.bar.locator('.tab .name').nth(1).click();
  await expect.poll(() => mv.inFrame<number>('/player', volume)).toBeCloseTo(0.15);
  await mv.bar.locator('.tab .name').nth(1).click();
  await expect.poll(() => mv.inFrame('/player', volume)).toBe(1);

  await mv.inTab(0, 'Mute');
  const silent = () =>
    mv.app.evaluate(({ webContents }) =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL().includes('/match'))
        ?.isAudioMuted(),
    );
  await expect.poll(silent).toBe(true);
});

/** Turns the wheel on whatever is at a place in the stream page whose address contains `where`. Above 0, the page goes up. */
const wheel = (mv: App, where: string, up: number, at = { x: 100, y: 100 }) =>
  mv.app.evaluate(
    ({ webContents }, { where, up, at }) => {
      const page = webContents.getAllWebContents().find((w) => w.getURL().includes(where));
      page?.sendInputEvent({ type: 'mouseWheel', ...at, deltaX: 0, deltaY: up, canScroll: true });
    },
    { where, up, at },
  );

test('changes the volume of one stream with the bar, the wheel and the menu', async ({
  mv,
  site,
}) => {
  await mv.add(site.other);
  await mv.add(site.match);
  // As on a small screen, where the bar has just enough room on the small stream.
  await mv.app.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows())
      window.setContentBounds({ x: 0, y: 0, width: 1008, height: 690 });
  });
  await expect.poll(async () => (await mv.snapshot()).stage.width).toBe(1008);
  const [main = '', id = ''] = (await mv.snapshot()).state.streams.map((s) => s.id);
  const volume = () => mv.inFrame<number>('/player', `document.querySelector('video').volume`);
  const stream = async () => (await mv.snapshot()).state.streams.find((s) => s.id === id);
  let moved = 0;
  const point = async (at = id) => {
    const { x = 0, y = 0 } = (await mv.snapshot()).tiles[at]?.rect ?? {};
    await pointAt(mv, Math.round(x) + 100 + (moved++ % 9), Math.round(y) + 100);
  };
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');
  await expect.poll(volume).toBeCloseTo(0.15);

  // With "natural scrolling", as most Macs have it, fingers that go up move the page down.
  const natural = await mv.app.evaluate(
    ({ systemPreferences }) =>
      process.platform === 'darwin' &&
      systemPreferences.getUserDefault('com.apple.swipescrolldirection', 'string') !== '0',
  );
  const scrollUp = (pixels: number) => wheel(mv, '/match', natural ? -pixels : pixels);

  // Three notches up. The pointer rests, and the wheel alone brings the bar.
  await point();
  await expect.poll(async () => (await mv.snapshot()).corner).toBe(null);
  await scrollUp(360);
  await expect.poll(volume).toBeCloseTo(0.3);
  const corner = mv.app.windows().find((p) => p.url().endsWith('/corner.html')) as Page;
  const bar = corner.getByRole('slider', { name: 'Volume' });
  await expect(bar).toHaveValue('30');
  await expect(bar).toHaveAttribute('title', /^Volume: 30%/);
  await expect(button(mv.bar, 'sound')).toHaveAttribute('title', /^Sound: custom/);
  await expect.poll(async () => (await mv.snapshot()).corner).toBe(id);

  // A page that claims a wheel turn while the pointer is on another stream changes nothing.
  await point(main);
  await scrollUp(360);
  await mv.ui.waitForTimeout(300);
  expect((await stream())?.quiet).toBeCloseTo(0.3);

  // Dragging: the bar stays, even when the pointer is on another stream meanwhile.
  await untilDone(async () => {
    await point();
    // Before that, a press would go nowhere.
    await expect.poll(async () => (await mv.snapshot()).corner, { timeout: 2_000 }).toBe(id);
    const box = await bar.boundingBox({ timeout: 1_000 });
    if (!box) throw new Error('No bar');
    const y = box.y + box.height / 2;
    await corner.mouse.move(box.x + box.width * 0.3, y);
    await corner.mouse.down();
    await corner.mouse.move(box.x + box.width / 2, y, { steps: 4 });
    await point(main);
    await mv.ui.waitForTimeout(300);
    const kept = (await mv.snapshot()).corner;
    await corner.mouse.move(box.x + box.width / 2 + 1, y);
    await corner.mouse.up();
    expect(kept).toBe(id);
    expect((await stream())?.quiet).toBeGreaterThan(0.4);
    expect((await stream())?.quiet).toBeLessThan(0.6);
  });
  await expect.poll(async () => (await mv.snapshot()).corner).not.toBe(id);

  // Down to nothing mutes it, and unmuting brings back the usual volume.
  await point();
  await scrollUp(-5_000);
  await expect.poll(async () => (await stream())?.muted).toBe(true);
  await mv.bar.getByRole('button', { name: /^Muted/ }).click();
  await expect.poll(volume).toBeCloseTo(0.15);

  await mv.pick(() => button(mv.bar, 'sound').click(), '25%');
  await expect.poll(volume).toBeCloseTo(0.25);
  await mv.bar.locator('.tab').nth(1).click({ button: 'right' });
  const menu = await mv.streamMenu();
  await menu.getByRole('slider', { name: 'Volume' }).fill('50');
  await expect(menu.locator('.percent')).toHaveText('50%');
  await menu.keyboard.press('Escape');
  await expect.poll(volume).toBeCloseTo(0.5);
  await mv.restart();
  await expect.poll(volume).toBeCloseTo(0.5);

  await expect(button(mv.bar, 'sound')).toHaveAttribute('title', /^Sound: custom/);
  await mv.pick(() => button(mv.bar, 'sound').click(), 'Main loud, others quiet');
  await expect.poll(volume).toBeCloseTo(0.25);
  await expect(button(mv.bar, 'sound')).toHaveAttribute('title', /^Sound: main loud/);

  await mv.pick(() => button(mv.bar, 'sound').click(), 'Main only');
  const again = mv.app.windows().find((p) => p.url().endsWith('/corner.html')) as Page;
  await untilDone(async () => {
    await point();
    await expect(again.getByRole('slider')).toBeDisabled({ timeout: 1_000 });
  });
});

test('leaves the wheel to a page that is shown whole', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', FRAME_BOX)).toBe('0,0,0,0');
  await mv.inTab(0, 'Show the whole page');
  const width = `document.querySelector('iframe').getBoundingClientRect().width`;
  await expect.poll(() => mv.inFrame('/match', width)).toBeLessThan(510);
  const [id = ''] = (await mv.snapshot()).state.streams.map((s) => s.id);
  const { x = 0, y = 0 } = (await mv.snapshot()).tiles[id]?.rect ?? {};
  await pointAt(mv, Math.round(x) + 100, Math.round(y) + 100);
  await wheel(mv, '/match', -360);
  await expect.poll(() => mv.inFrame<number>('/match', 'scrollY')).toBeGreaterThan(100);
  expect((await mv.snapshot()).state.streams[0]?.volume).toBe(1);
});

const buttonsIn = (page: Page, place: string) =>
  page
    .locator(`${place} [data-id]`)
    .evaluateAll((all) => all.map((b) => (b as HTMLElement).dataset.id).join());

test('goes back, forward and to another address in the strip above a whole page', async ({
  mv,
  site,
}) => {
  await mv.add(site.other.replace('/elsewhere', '/'));
  const [id = ''] = (await mv.snapshot()).state.streams.map((s) => s.id);
  const full = (await mv.snapshot()).tiles[id]?.rect;
  const strip = mv.ui.locator('.strip');
  await expect(strip).toHaveCount(0);
  await mv.inTab(0, 'Show the whole page');
  await expect(strip).toBeVisible();
  // It takes its room from the page, and covers nothing.
  const { rect } = (await mv.snapshot()).tiles[id] ?? {};
  expect(rect).toEqual({ ...full, y: (full?.y ?? 0) + 30, height: (full?.height ?? 0) - 30 });
  const { x, y, width, height } = (await strip.boundingBox()) ?? {};
  expect({ x, y, width, height }).toEqual({ ...full, height: 30 });

  const address = strip.locator('.address');
  await expect(address).toHaveText('http://localhost');
  await expect(strip.getByRole('button', { name: /^Back/ })).toBeDisabled();
  await expect.poll(() => mv.inFrame('localhost', `location.href = '/scores'; 0`)).toBe(0);
  await expect(address).toHaveText('http://localhost/scores');
  await strip.getByRole('button', { name: 'Back' }).click();
  await expect(address).toHaveText('http://localhost');
  await strip.getByRole('button', { name: 'Forward' }).click();
  await expect(address).toHaveText('http://localhost/scores');

  await address.click();
  const menu = await mv.streamMenu();
  const input = menu.getByRole('textbox', { name: 'Address of this stream' });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(/\/scores$/);
  await input.fill('no link');
  await input.press('Enter');
  await expect(menu.getByText('That is not a web link.')).toBeVisible();
  await input.fill(site.match);
  await input.press('Enter');
  await expect(input).toBeHidden();
  await expect.poll(() => site.hits('/match')).toBe(1);
  await expect(address).toHaveText('http://127.0.0.1/match');
  // The same stream, with its settings and its way back.
  expect((await mv.snapshot()).state.streams).toMatchObject([{ id, fill: false }]);
  expect((await mv.snapshot()).state.recent[0]).toBe(new URL('/', site.match).href);
  await strip.getByRole('button', { name: 'Back' }).click();
  await expect(address).toHaveText('http://localhost/scores');

  await strip.getByRole('button', { name: 'Show only the video' }).click();
  await expect(strip).toHaveCount(0);
  await expect.poll(async () => (await mv.snapshot()).tiles[id]?.rect).toEqual(full);
});

test('goes back to the page that is still there while another address loads', async ({
  mv,
  site,
}) => {
  await mv.add(site.other.replace('/elsewhere', '/'));
  await mv.inTab(0, 'Show the whole page');
  const strip = mv.ui.locator('.strip');
  const address = strip.locator('.address');
  const back = strip.getByRole('button', { name: /^Back/ });
  const go = async (url: string) => {
    await address.click();
    const input = (await mv.streamMenu()).getByRole('textbox');
    await input.fill(url);
    await input.press('Enter');
  };
  // Also from the first page, where there is no earlier one.
  await expect.poll(() => mv.inFrame('localhost', '1')).toBe(1);
  await go(site.silent);
  await expect(address).toHaveText('http://127.0.0.1/silent');
  await expect.poll(() => site.hits('/silent')).toBe(1);
  await back.click();
  await expect(address).toHaveText('http://localhost');
  await expect(back).toBeDisabled();

  await expect.poll(() => mv.inFrame('localhost', `location.href = '/scores'; 0`)).toBe(0);
  await expect(address).toHaveText('http://localhost/scores');
  await go(site.silent);
  await expect.poll(() => site.hits('/silent')).toBe(2);
  await back.click();
  await expect(address).toHaveText('http://localhost/scores');
  await mv.ui.waitForTimeout(500);
  await expect(address).toHaveText('http://localhost/scores');
  // It never went away, so nothing was loaded again.
  expect(site.hits('/scores')).toBe(1);
  await back.click();
  await expect(address).toHaveText('http://localhost');
});

test('goes back also when it is too late to stop the page that loads', async ({ mv, site }) => {
  await mv.add(site.other.replace('/elsewhere', '/'));
  await mv.inTab(0, 'Show the whole page');
  const strip = mv.ui.locator('.strip');
  const address = strip.locator('.address');
  await expect.poll(() => mv.inFrame('localhost', '1')).toBe(1);
  // A page that is about to show no longer listens to being stopped. This makes sure of that moment.
  await mv.app.evaluate(({ webContents }) => {
    const tile = webContents.getAllWebContents().find((w) => w.getURL().includes('localhost'));
    if (tile) tile.stop = () => {};
  });
  await address.click();
  const input = (await mv.streamMenu()).getByRole('textbox');
  await input.fill(site.slow);
  await input.press('Enter');
  await expect.poll(() => site.hits('/slow')).toBe(1);
  await strip.getByRole('button', { name: /^Back/ }).click();
  await expect(address).toHaveText('http://localhost');
  // The page arrives, and the stream leaves it again.
  await expect(strip.getByRole('button', { name: 'Forward' })).toBeEnabled();
  await expect(address).toHaveText('http://localhost');
});

test('has the same buttons in the corner and in the strip, as the user chose them', async ({
  mv,
  site,
}) => {
  for (const url of [site.match, site.other]) await mv.add(url);
  await mv.inTab(0, 'Show the whole page');
  const strip = () => buttonsIn(mv.ui, '.strip');
  await expect.poll(strip).toBe('back,forward,reload,address,whole,sound');
  await mv.ui.getByRole('button', { name: 'More for this stream' }).click();
  const menu = await mv.streamMenu();
  const pin = (id: string) => menu.locator(`#controls [data-id="${id}"] .icon`).last();
  // A button that comes back takes the place that it had.
  await pin('forward').click();
  await expect.poll(strip).toBe('back,reload,address,whole,sound');
  await pin('forward').click();
  await expect.poll(strip).toBe('back,forward,reload,address,whole,sound');
  await pin('ads').click();
  await pin('star').click();
  await expect.poll(strip).toBe('back,forward,reload,address,whole,star,ads,sound');
  // A click beside the menu only closes it.
  await menu.mouse.click(5, 300);
  await expect(menu.locator('#menu')).toBeHidden();

  await untilDone(async () => {
    if ((await strip()).startsWith('star')) return;
    const star = await mv.ui.locator('.strip [data-id="star"]').boundingBox();
    const back = await mv.ui.locator('.strip [data-id="back"]').boundingBox();
    if (!star || !back) throw new Error('No button');
    await mv.ui.mouse.move(star.x + 10, star.y + 10);
    await mv.ui.mouse.down();
    await mv.ui.mouse.move(back.x + 4, back.y + 10, { steps: 4 });
    await mv.ui.mouse.up();
    await expect
      .poll(strip, { timeout: 3_000 })
      .toBe('star,back,forward,reload,address,whole,ads,sound');
  });
  // Letting go was not a click.
  expect((await mv.snapshot()).state.favourites).toEqual([]);

  await mv.restart();
  const ids = 'star,back,forward,reload,address,whole,ads,sound';
  await expect.poll(strip).toBe(ids);
  const id = (await mv.snapshot()).state.streams[1]?.id ?? '';
  const corner = mv.app.windows().find((p) => p.url().endsWith('/corner.html')) as Page;
  await untilDone(async () => {
    // Its menu keeps the corner in view, wherever the pointer is.
    await mv.bar.locator('.tab').nth(1).click({ button: 'right' });
    await mv.streamMenu();
    await expect.poll(async () => (await mv.snapshot()).corner, { timeout: 3_000 }).toBe(id);
  });
  const shown = await buttonsIn(corner, '#corner');
  expect(ids.replace(',address', '').startsWith(shown)).toBe(true);
  await expect(corner.getByRole('button', { name: 'More for this stream' })).toBeInViewport({
    ratio: 1,
  });
  await (await mv.streamMenu()).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
  expect((await mv.snapshot()).menu).toBe(null);
});

test('reloads a page that the server failed to deliver', async ({ mv, site }) => {
  await mv.add(site.flaky);
  await expect.poll(() => site.hits('/flaky')).toBe(2);
  const status = async () => Object.values((await mv.snapshot()).tiles).map((t) => t.status);
  await expect.poll(status).toEqual(['ready']);
});

test('brings back a page that crashes', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');
  await mv.app.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .find((w) => w.getURL().includes('/match'))
      ?.forcefullyCrashRenderer(),
  );
  await expect.poll(() => site.hits('/match')).toBe(2);
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');
});

test('reloads a stream that freezes', async ({ mv, site }) => {
  await mv.add(site.freezes);
  await expect.poll(() => site.hits('/freezes'), { timeout: 25_000 }).toBeGreaterThan(1);
});

test('reloads a stream whose picture stands still, but not over and over', async ({ mv, site }) => {
  await mv.add(site.still);
  await expect.poll(() => site.hits('/still'), { timeout: 25_000 }).toBe(2);
  await mv.ui.waitForTimeout(9_000);
  expect(site.hits('/still')).toBe(2);
});

test('reloads a player soon after it swaps its video for an error', async ({ mv, site }) => {
  await mv.add(site.errors);
  const failed = `document.body.textContent.includes('Error 232011') && !document.querySelector('video')`;
  await expect.poll(() => mv.inFrame('/errors', failed), { intervals: [100] }).toBe(true);
  await expect.poll(() => site.hits('/errors'), { timeout: 5_000 }).toBe(2);
});

test('reloads a player that shows an error instead of ever starting', async ({ mv, site }) => {
  await mv.add(site.refuses);
  await expect.poll(() => site.hits('/refuses'), { timeout: 12_000 }).toBeGreaterThan(1);
});

test('reloads a stream that goes dark', async ({ mv, site }) => {
  await mv.add(site.dark);
  await expect.poll(() => site.hits('/dark'), { timeout: 20_000 }).toBeGreaterThan(1);
});

test('makes a small tile look like a window of its own to its page', async ({ mv, site }) => {
  for (const url of [site.other, site.match]) await mv.add(url);
  const gap = '[outerWidth - innerWidth, outerHeight - innerHeight].join()';
  await expect.poll(() => mv.inFrame('/match', gap)).toBe('0,0');
  await expect.poll(() => mv.inFrame('/player', gap)).toBe('0,0');
});

test('introduces itself to sites the same way everywhere', async ({ mv, site }) => {
  await mv.add(site.other);
  // A shared worker does not follow the setting of the page's own session.
  const names = `new Promise((done) => {
    const code = 'onconnect = (e) => e.ports[0].postMessage(navigator.userAgent)';
    const worker = new SharedWorker(URL.createObjectURL(new Blob([code])));
    worker.port.onmessage = (e) => done({ page: navigator.userAgent, worker: e.data });
  })`;
  const own = / AppleWebKit\/[\d.]+ \(KHTML, like Gecko\) Chrome\/\d+\.0\.0\.0 Safari\/[\d.]+$/;
  await expect
    .poll(() => mv.inFrame('/elsewhere', names))
    .toEqual({ page: expect.stringMatching(own), worker: expect.stringMatching(own) });
});

test('reopens removed streams from the menu', async ({ mv, site }) => {
  for (const url of [site.match, site.other]) await mv.add(url);
  // Removed any sooner, its page may never have been asked for.
  await expect.poll(() => site.hits('/match')).toBe(1);
  await closeTab(mv.bar, 0);
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
  await mv.menu('Streams', 'Reopen Closed Stream');
  await expect(mv.bar.locator('.tab')).toHaveCount(2);
  await expect(mv.bar.locator('.tab').first()).toHaveClass(/main/);
  await expect.poll(() => site.hits('/match')).toBe(2);
});

test('obeys its keyboard shortcuts while a stream has the focus', async ({ mv, site }) => {
  test.skip(
    process.platform === 'darwin',
    'macOS is expected to pass only real key presses to the menu.',
  );
  for (const url of [site.match, site.other]) await mv.add(url);
  const tabs = mv.bar.locator('.tab');
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');

  /** Presses again if nothing came of it, because a key is lost when the focus moves at that moment. */
  const press = (where: string, key: string, worked: (now: Snapshot) => boolean) =>
    untilDone(async () => {
      const done = async () => worked(await mv.snapshot());
      if (!(await done())) await mv.press(where, key);
      await expect.poll(done, { timeout: 3_000 }).toBe(true);
    });
  // The new main stream takes the first place.
  const second = (await tabs.nth(1).getAttribute('data-id')) ?? '';
  await press('/match', '2', ({ state }) => state.streams[0]?.id === second);
  await press('/match', '2', ({ state }) => state.streams[1]?.id === second);
  await press('/match', 'E', ({ state }) => state.streams.filter((x) => !x.fill).length === 1);
  await press('/match', 'B', ({ bar }) => bar.hiding);
  await press('/match', 'B', ({ bar }) => !bar.hiding);

  const isBoard = (p: Page) => p.url().endsWith('/board.html');
  await press('/match', 'D', ({ arranging }) => arranging);
  await expect.poll(() => mv.app.windows().some(isBoard)).toBe(true);
  await (mv.app.windows().find(isBoard) as Page).locator('.tile').first().waitFor();
  await press('/board.html', 'D', ({ arranging }) => !arranging);

  await closeTab(mv.bar, 1);
  await expect(tabs).toHaveCount(1);
  await mv.press('/match', 'T', 'shift');
  await expect(tabs).toHaveCount(2);
});

test('leaves a playing stream, and a page shown whole, alone', async ({ mv, site }) => {
  await mv.add(site.match);
  await mv.add(site.errors);
  await mv.inTab(1, 'Show the whole page');
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');
  await mv.ui.waitForTimeout(11_000);
  expect(site.hits('/match')).toBe(1);
  expect(site.hits('/errors')).toBe(1);
});

/** What dragging a stream there while arranging does. */
const toColumn = (page: Page, id: string, to: 'left' | 'right' | null) =>
  page.evaluate((c) => window.multiview.send({ type: 'column', ...c }), { id, to });

test('swaps two streams that are dragged onto each other', async ({ mv, site }) => {
  for (const url of [site.match, site.other, site.other]) await mv.add(url);
  const before = await mv.snapshot();
  const [main, second, third] = before.state.streams.map((s) => s.id) as [string, string, string];
  const board = await mv.arrange();
  const drag = async (from: string, to: string) => {
    const [a, b] = [board.locator(`[data-id="${from}"]`), board.locator(`[data-id="${to}"]`)];
    await a.dragTo(b, { force: true });
  };
  const places = async () => {
    const { tiles } = await mv.snapshot();
    return [main, second, third].map((id) => tiles[id]?.rect);
  };
  const [large, upper, lower] = await places();

  await untilDone(async () => {
    await drag(second, third);
    await expect.poll(places, { timeout: 3_000 }).toEqual([large, lower, upper]);
  });
  await untilDone(async () => {
    await drag(third, main);
    await expect.poll(places, { timeout: 3_000 }).toEqual([upper, lower, large]);
  });
  expect((await mv.snapshot()).state.mainId).toBe(third);

  // The page closes while the key is still being pressed.
  await board.keyboard.press('Escape').catch(() => {});
  await expect(mv.bar.getByRole('button', { name: 'Arrange' })).toBeVisible();
  expect((await mv.snapshot()).arranging).toBe(false);
});

test('lets go of a stream when the system interrupts the drag', async ({ mv, site }) => {
  for (const url of [site.match, site.other, site.other]) await mv.add(url);
  const board = await mv.arrange();
  const box = board.locator('.tile').nth(1);
  const state = await box.evaluate((el) => {
    const send = (type: string, x: number) =>
      el.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 300 }));
    el.setPointerCapture = () => {};
    send('pointerdown', 300);
    send('pointermove', 400);
    const during = el.classList.contains('held');
    send('lostpointercapture', 400);
    return [during, el.classList.contains('held'), (el as HTMLElement).style.translate];
  });
  expect(state).toEqual([true, false, '']);
  await expect(board.locator('#landing')).toBeHidden();
});

test('moves only the held stream when another one hears of the drag', async ({ mv, site }) => {
  for (const url of [site.match, site.other]) await mv.add(url);
  const board = await mv.arrange();
  // All at once, because the test machine's own pointer can break up a drag.
  const places = await board.locator('.tile').evaluateAll((tiles) => {
    const [held, other] = tiles as [HTMLElement, HTMLElement];
    const send = (to: HTMLElement, type: string, x: number) =>
      to.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: 300 }));
    held.setPointerCapture = () => {};
    send(held, 'pointerdown', 300);
    send(other, 'pointermove', 303);
    const during = [held.style.translate, other.style.translate];
    send(other, 'pointerup', 303);
    return [...during, held.style.translate, other.style.translate];
  });
  expect(places).toEqual(['3px', '', '', '']);
});

test('resizes streams by dragging their edges, remembers it and resets it', async ({
  mv,
  site,
}) => {
  for (const url of [site.match, site.other, site.other]) await mv.add(url);
  const main = (await mv.snapshot()).state.mainId as string;
  const width = async () => (await mv.snapshot()).tiles[main]?.rect.width ?? 0;
  const before = await width();
  const board = await mv.arrange();
  const grip = board.locator(`[data-id="${main}"] .grip.right:not(.top, .bottom)`);
  const from = await grip.boundingBox();
  if (!from) throw new Error('No grip');
  await untilDone(async () => {
    const now = await grip.boundingBox();
    await board.mouse.move((now?.x ?? 0) + 6, from.y + 300);
    await board.mouse.down();
    await board.mouse.move(from.x - 194, from.y + 300, { steps: 6 });
    await board.mouse.up();
    await expect.poll(width, { timeout: 3_000 }).toBeLessThan(before - 180);
  });
  const after = await width();

  await mv.restart();
  await expect.poll(width).toBe(after);
  await mv.arrange();
  await mv.bar.getByRole('button', { name: 'Reset sizes' }).click();
  await expect.poll(width).toBe(before);
});

test('gives pages the full height in columns, and stacks and resizes them there', async ({
  mv,
  site,
}) => {
  for (const url of [site.match, site.other, site.other, site.other]) await mv.add(url);
  const [main, second, third, last] = (await mv.snapshot()).state.streams.map((s) => s.id) as [
    string,
    string,
    string,
    string,
  ];
  const rect = async (id: string) => {
    const tile = (await mv.snapshot()).tiles[id];
    if (!tile) throw new Error('No tile');
    const { x, y, width, height }: Rect = tile.rect;
    return { x, y, width, height, right: x + width, bottom: y + height };
  };
  // The window can settle at another height, also after a restart, so compare shares of it.
  const shares = async (...ids: string[]) => {
    const { stage, tiles } = await mv.snapshot();
    return ids.map((id) => {
      const r = tiles[id]?.rect ?? { x: 0, y: 0, width: 0, height: 0 };
      const [y, height] = [(r.y - stage.y) / stage.height, r.height / stage.height];
      return [r.x / stage.width, y, r.width / stage.width, height].map((n) => Math.round(n * 50));
    });
  };
  const { width } = (await mv.snapshot()).stage;
  const before = await shares(last);

  await toColumn(mv.bar, last, 'right');
  await expect.poll(() => rect(last)).toMatchObject({ y: 30, right: width });
  await expect.poll(async () => (await shares(last))[0]?.[3]).toBe(50);
  expect((await rect(main)).right).toBeLessThanOrEqual((await rect(last)).x);

  const board = await mv.arrange();
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await board.mouse.move(from.x, from.y - 30);
    await board.mouse.down();
    // In few steps, which leaves the real pointer little time to get in the way.
    await board.mouse.move(to.x, to.y - 30, { steps: 3 });
    await board.mouse.up();
  };
  const middle = async (id: string) => {
    const r = await rect(id);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  };

  // Onto the lower part of the column, which it then shares.
  await untilDone(async () => {
    const column = await rect(last);
    await drag(await middle(third), { x: column.x + 60, y: column.bottom - 30 });
    // The column can get wider, because the videos beside it need less room.
    const together = async () => (await rect(third)).x === (await rect(last)).x;
    await expect.poll(together, { timeout: 3_000 }).toBe(true);
  });
  expect((await rect(third)).y).toBe((await rect(last)).bottom);

  const line = await rect(third);
  await untilDone(async () => {
    const { x, y } = await rect(third);
    await drag({ x: x + 100, y }, { x: x + 100, y: line.y - 120 });
    await expect.poll(async () => (await rect(third)).y, { timeout: 3_000 }).toBe(line.y - 120);
  });
  await untilDone(async () => {
    await drag({ x: (await rect(last)).x, y: 90 }, { x: width - 400, y: 90 });
    await expect.poll(async () => (await rect(third)).width, { timeout: 3_000 }).toBe(400);
  });

  // To the left side of the window, where it gets the full height for itself.
  await untilDone(async () => {
    await drag(await middle(second), { x: 20, y: 400 });
    const tall = async () => (await shares(second))[0]?.filter((_, i) => i !== 2);
    await expect.poll(tall, { timeout: 3_000 }).toEqual([0, 0, 50]);
  });

  const places = () => shares(main, second, third, last);
  const kept = await places();
  await mv.restart();
  await expect.poll(places).toEqual(kept);
  for (const id of [second, third, last]) {
    await toColumn(mv.bar, id, null);
  }
  await expect.poll(() => shares(last)).toEqual(before);
});

test('keeps favourite sites, and follows their links to a match', async ({ mv, site }) => {
  await mv.add(site.match);
  await mv.bar.locator('#add').click();
  await mv.bar.getByRole('button', { name: 'Add 127.0.0.1 to favourites' }).click();
  await mv.bar.keyboard.press('Escape');
  await closeTab(mv.bar, 0);

  await mv.restart();
  await expect(mv.ui.getByText('What are you watching?')).toBeVisible();
  await mv.ui.locator('#empty').getByRole('button', { name: '127.0.0.1', exact: true }).click();
  await expect.poll(() => site.hits('/')).toBe(1);
  await expect
    .poll(() => mv.inFrame('127.0.0.1', `document.querySelector('a')?.click(); location.pathname`))
    .toBe('/match');
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');

  // Once the video plays, new windows are pop-ups again.
  await mv.ui.waitForTimeout(11_000);
  await mv.inFrame('/match', `window.open('/flaky'); 1`);
  await expect
    .poll(async () => Object.values((await mv.snapshot()).tiles)[0]?.blockedPopups)
    .toBe(1);

  await mv.bar.locator('#add').click();
  await mv.bar.getByRole('button', { name: 'Remove 127.0.0.1 from favourites' }).click();
  await expect.poll(async () => (await mv.snapshot()).state.favourites).toEqual([]);
  // Sites used lately stay in the list, and open with a click too.
  await mv.bar.locator('#sites').getByText('127.0.0.1').click();
  await expect(mv.bar.locator('.tab')).toHaveCount(2);
});

test('finds a site by a part of its name, and keeps its icon for the start page', async ({
  mv,
  site,
}) => {
  await mv.ui.locator('#home-input').fill(`${site.icons}?at=/icon.svg`);
  await mv.ui.locator('#home-input').press('Enter');
  await expect(mv.bar.locator('.tab img.site')).toBeVisible();
  for (const name of ['first', 'second', 'third']) {
    await mv.add(`http://${name}.test:1/`);
    await closeTab(mv.bar, 1);
  }
  await closeTab(mv.bar, 0);
  await mv.restart();

  const faces = mv.ui.locator('#home-sites .face');
  await expect(faces.locator('.title')).toHaveText([
    'third.test',
    'second.test',
    'first.test',
    '127.0.0.1',
  ]);
  await expect(faces.last().locator('img')).toBeVisible();
  await expect(faces.first().locator('.letter')).toHaveText('T');

  const third = mv.ui.locator('.tile').first();
  await third.hover();
  await third.getByRole('button', { name: 'Take third.test off this list' }).click();
  await expect(faces).toHaveCount(3);

  const before = await mv.ui.locator('#home-input').boundingBox();
  await mv.ui.locator('#home-input').fill('sec');
  await expect(mv.ui.locator('#home-sites .row .title')).toHaveText(['second.test']);
  expect(await mv.ui.locator('#home-input').boundingBox()).toEqual(before);
  await mv.ui.locator('#home-input').press('Escape');
  await expect(faces).toHaveCount(3);
  await mv.ui.locator('#home-input').fill('127');
  await mv.ui.locator('#home-input').press('Enter');
  await expect.poll(() => site.hits('/')).toBe(1);
});

test('shows as many sites as fit, and all of them on request', async ({ mv }) => {
  const send = (command: Command) => mv.ui.evaluate((c) => window.multiview.send(c), command);
  for (let i = 1; i <= 25; i++)
    await send({ type: 'toggleFavourite', url: `http://site-${i}.test/` });
  // The start page has room for 18 at most, and the box under the plus sign for 8.
  await expect(mv.ui.getByRole('button', { name: 'Show all 25' })).toBeVisible();
  await mv.bar.locator('#add').click();
  await expect(mv.bar.locator('#sites .face')).toHaveCount(8);
  await mv.bar.getByRole('button', { name: 'Show all 25' }).click();
  await expect(mv.bar.locator('#sites .row')).toHaveCount(25);
  await mv.bar.getByRole('button', { name: 'Visited last (0)' }).click();
  await expect(mv.bar.locator('#sites .row')).toHaveCount(0);
  await mv.bar.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(mv.bar.locator('#sites .face')).toHaveCount(8);
});

const isPanel = (p: Page) => p.url().endsWith('/panel.html');

/** Puts the pointer somewhere in a window, counted from its right edge if `x` is negative. */
const pointAt = (mv: App, x: number, y: number, screenAt = 0) =>
  mv.app.evaluate(
    ({ screen, BrowserWindow }, p) => {
      const windows = BrowserWindow.getAllWindows().map((w) => w.getContentBounds());
      const area = windows.sort((a, b) => a.x - b.x)[p.screenAt];
      if (!area) throw new Error('No such window');
      const left = p.x < 0 ? area.x + area.width : area.x;
      screen.getCursorScreenPoint = () => ({ x: left + p.x, y: area.y + p.y });
    },
    { x, y, screenAt },
  );

test('slides the stats out at the edge, like the Dock, and keeps their place', async ({
  mv,
  site,
}) => {
  await mv.add(site.match);
  await mv.add(site.still);
  const places = async () => Object.values((await mv.snapshot()).tiles).map((t) => t.rect);
  const isOut = async () => (await mv.snapshot()).panel.out;
  const before = await places();

  await pointAt(mv, 300, 300);
  const opened = mv.app.waitForEvent('window', { predicate: isPanel });
  await mv.menu('View', 'Show or Hide Stats');
  const panel = await opened;
  const input = panel.locator('#page-input');
  await input.fill('not a link');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.fill(site.scores);
  await input.press('Enter');
  await expect.poll(() => mv.inFrame('/scores', 'innerWidth')).toBe(414);

  // Links within the site open in the panel, and those to other sites need a click.
  await mv.inFrame('/scores', `location.href = '/lineups'; 1`);
  await expect.poll(() => mv.inFrame('/lineups', 'scrollTo(0, 700); scrollY')).toBe(700);
  await mv.inFrame('/lineups', `location.href = '${site.other}'; 1`);
  await expect(panel.getByRole('button', { name: /tried to go to/ })).toBeVisible();
  expect(site.hits('/elsewhere')).toBe(0);

  // Opened with a key, it waits for the pointer, and goes in after that has come and gone.
  await mv.ui.waitForTimeout(700);
  expect(await isOut()).toBe(true);
  await pointAt(mv, -100, 300);
  await mv.ui.waitForTimeout(700);
  expect(await isOut()).toBe(true);
  await pointAt(mv, 300, 300);
  await expect.poll(isOut).toBe(false);
  expect(await places()).toEqual(before);

  // A mark at the edge shows where it is, and stands out when the pointer comes near.
  const hint = mv.app.windows().find((p) => p.url().endsWith('/hint.html')) as Page;
  await expect(hint.locator('.near')).toHaveCount(0);
  await pointAt(mv, -40, 300);
  await expect(hint.locator('.near')).toHaveCount(1);
  await hint.locator('#show').click();
  await expect.poll(isOut).toBe(true);
  await pointAt(mv, 300, 300);
  await expect.poll(isOut).toBe(false);

  // The edge brings it back where it was.
  await pointAt(mv, -1, 300);
  await expect.poll(isOut).toBe(true);
  expect(await mv.inFrame('/lineups', 'scrollY')).toBe(700);
  expect(site.hits('/lineups')).toBe(1);
  if (process.platform !== 'darwin') await mv.press('/lineups', 'i');
  else await mv.menu('View', 'Show or Hide Stats');
  await expect.poll(isOut).toBe(false);
  // Not again before the pointer has left the edge.
  await mv.ui.waitForTimeout(500);
  expect(await isOut()).toBe(false);
  await pointAt(mv, 300, 300);

  await mv.menu('View', 'Show or Hide Stats');
  await panel.getByRole('button', { name: 'All your pages' }).click();
  await panel.locator('#own-pages .face').click();
  await expect.poll(() => site.hits('/scores')).toBe(2);
});

test('goes back, reloads and leaves the site with the buttons of the stats panel', async ({
  mv,
  site,
}) => {
  await pointAt(mv, 300, 300);
  const opened = mv.app.waitForEvent('window', { predicate: isPanel });
  await mv.menu('View', 'Show or Hide Stats');
  const panel = await opened;
  await panel.locator('#page-input').fill(site.scores);
  await panel.locator('#page-input').press('Enter');
  await expect.poll(() => mv.inFrame('/scores', '1')).toBe(1);
  await expect(panel.locator('#back')).toBeDisabled();

  await mv.inFrame('/scores', `document.body.click(); location.href = '/lineups'; 1`);
  await expect.poll(() => mv.inFrame('/lineups', '1')).toBe(1);
  await panel.locator('#back').click();
  await expect.poll(() => mv.inFrame('/scores', '1')).toBe(1);

  const visits = site.hits('/scores');
  expect(await mv.inFrame('/scores', 'window.old = 1')).toBe(1);
  await panel.locator('#reload').click();
  await expect.poll(() => site.hits('/scores')).toBe(visits + 1);
  // The old page stays until the new one arrives, and what it is told then can get lost.
  await expect.poll(() => mv.inFrame('/scores', 'window.old ?? 0')).toBe(0);

  await mv.inFrame('/scores', `location.href = '${site.other}'; 1`);
  await panel.getByRole('button', { name: /tried to go to/ }).click();
  await expect.poll(() => mv.inFrame('/elsewhere', '1')).toBe(1);
});

test('keeps pages for the stats panel apart from the sites of the streams', async ({
  mv,
  site,
}) => {
  await pointAt(mv, 300, 300);
  const open = async () => {
    const opened = mv.app.waitForEvent('window', { predicate: isPanel });
    await mv.menu('View', 'Show or Hide Stats');
    return opened;
  };
  let panel = await open();
  await panel.locator('#page-input').fill(site.scores);
  await panel.locator('#page-input').press('Enter');
  await expect.poll(() => mv.inFrame('/scores', '1')).toBe(1);

  // The star keeps the page itself, and not the front page of its site.
  await mv.inFrame('/scores', `location.href = '/icons?at=/icon.svg'; 1`);
  await expect(panel.locator('#star')).toBeEnabled();
  await expect.poll(async () => (await mv.snapshot()).panel.page?.url).toContain('/icons');
  await panel.getByRole('button', { name: 'Add this page to favourites' }).click();
  await expect(panel.locator('#quick .go[aria-current]')).toHaveCount(1);
  await expect(panel.locator('#quick img.site')).toBeVisible();
  await expect(mv.ui.locator('#home-sites .face')).toHaveCount(0);

  // The start page lies over the open page, which stays as it is.
  expect(await mv.inFrame('/icons', 'window.old = 1')).toBe(1);
  await panel.getByRole('button', { name: 'All your pages' }).click();
  // The page that was opened first is apart from the favourite.
  await expect(panel.locator('#own-pages .face')).toHaveCount(2);
  await expect(panel.locator('#own-pages .small .face')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Back to the page' }).click();
  await expect(panel.locator('#start')).toBeHidden();
  expect(await mv.inFrame('/icons', 'window.old')).toBe(1);

  // Its name shows the link.
  await panel.locator('#page-name').click();
  await expect(panel.locator('#page-input')).toHaveValue(/icons/);
  await panel.locator('#page-input').press('Escape');
  await expect(panel.locator('#start')).toBeHidden();

  await mv.restart();
  panel = await open();
  await expect(panel.locator('#quick img.site')).toBeVisible();
  await panel.getByRole('button', { name: 'All your pages' }).click();
  await panel.locator('#own-pages .tile').first().hover();
  await panel.locator('#own-pages .tile .forget').first().click();
  await expect(panel.locator('#own-pages .face')).toHaveCount(1);
  await expect(panel.locator('#quick .go')).toHaveCount(0);
  await expect(panel.locator('#own-pages .small')).toHaveCount(0);
});

test('keeps working while the page of a stream is down', async ({ mv, site }) => {
  for (const url of [site.match, site.scores]) await mv.add(url);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  // In one go, because the page is back within a second.
  await mv.app.evaluate(async ({ Menu, webContents }) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().includes('/match'));
    const gone = new Promise((done) => page?.once('render-process-gone', done));
    page?.forcefullyCrashRenderer();
    await gone;
    const sound = Menu.getApplicationMenu()?.items.find((i) => i.label === 'Sound');
    sound?.submenu?.items.find((i) => i.label === 'Mute Main')?.click();
  });
  await expect.poll(async () => (await mv.snapshot()).state.streams[0]?.muted).toBe(true);
  await expect.poll(() => site.hits('/match')).toBe(2);
});

test('forgets the planned reload of a page that closes itself', async ({ mv, site }) => {
  await mv.add(site.gone);
  await expect.poll(() => site.hits('/gone')).toBeGreaterThan(1);
  await mv.app.evaluate(({ webContents }) =>
    betweenSteps(() =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL().includes('/gone'))
        ?.close(),
    ),
  );
  // Longer than the wait for the next reload. Errors in that time fail the test.
  await mv.ui.waitForTimeout(3_000);
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
});

test('makes the window large and small again with a double click on the toolbar', async ({
  mv,
}) => {
  const calls = await mv.app.evaluateHandle(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0] as Electron.BrowserWindow;
    const calls: string[] = [];
    window.isMaximized = () => calls.at(-1) === 'large';
    window.maximize = () => void calls.push('large');
    window.unmaximize = () => void calls.push('small');
    return calls;
  });
  for (const expected of ['large', 'large,small']) {
    await mv.bar.locator('#tools').dispatchEvent('dblclick');
    await expect.poll(() => calls.evaluate((all) => all.join())).toBe(expected);
  }
  await mv.bar.locator('#add').dispatchEvent('dblclick');
  await mv.ui.waitForTimeout(200);
  expect(await calls.evaluate((all) => all.length)).toBe(2);
});

test('keeps the stats open beside the streams, at the width the user drags', async ({
  mv,
  site,
}) => {
  await mv.add(site.match);
  await mv.add(site.still);
  await pointAt(mv, 300, 300);
  const opened = mv.app.waitForEvent('window', { predicate: isPanel });
  await mv.menu('View', 'Show or Hide Stats');
  const panel = await opened;
  await panel.locator('#page-input').fill(site.scores);
  await panel.locator('#page-input').press('Enter');
  await panel.locator('#pin').click();
  const full = await mv.ui.evaluate(() => innerWidth);
  const stage = async () => (await mv.snapshot()).stage.width;
  await expect.poll(stage).toBe(full - 420);
  const rights = Object.values((await mv.snapshot()).tiles).map((t) => t.rect.x + t.rect.width);
  expect(Math.max(...rights)).toBeLessThanOrEqual(full - 420);
  await mv.ui.waitForTimeout(700);
  expect((await mv.snapshot()).panel.out).toBe(true);

  // Arranging works beside it.
  await mv.arrange();
  expect((await mv.snapshot()).panel.out).toBe(true);
  await mv.bar.getByRole('button', { name: 'Done' }).click();

  const drag = (type: string, screenX: number) =>
    panel.locator('#handle').dispatchEvent(type, { button: 0, pointerId: 1, screenX });
  await panel.locator('#handle').evaluate((e) => {
    e.setPointerCapture = () => {};
  });
  await drag('pointerdown', 1000);
  await drag('pointermove', 950);
  await expect.poll(stage).toBe(full - 470);
  await drag('pointerup', 900);
  await expect.poll(stage).toBe(full - 520);

  // A full-height column stands beside it.
  const { id = '' } = (await mv.snapshot()).state.streams[1] ?? {};
  await toColumn(mv.bar, id, 'right');
  const columnEnd = async () => {
    const { x = 0, width = 0 } = (await mv.snapshot()).tiles[id]?.rect ?? {};
    return x + width;
  };
  await expect.poll(columnEnd).toBe(full - 520);

  // It is there again after a restart, with its page.
  const hits = site.hits('/scores');
  await mv.restart();
  await expect.poll(() => site.hits('/scores')).toBe(hits + 1);
  await expect.poll(stage).toBe(full - 520);
  await mv.menu('View', 'Show or Hide Stats');
  await expect.poll(stage).toBe(full);
  expect((await mv.snapshot()).panel.out).toBe(false);
});

test('fills a second screen, trades streams with it, and copes without it', async ({
  mv,
  site,
}) => {
  /**
   * Pretends that the computer has one screen, or a second one to its right, however many it really
   * has. A real window cannot go to a screen that is not there, and macOS would put it elsewhere, so
   * the window for the second screen only says that it is there and in full screen.
   */
  const plug = (connected: boolean) =>
    mv.app.evaluate(({ app, screen, BrowserWindow }, connected) => {
      const [own] = BrowserWindow.getAllWindows().sort((a, b) => a.id - b.id);
      if (!own) throw new Error('No window');
      const real = screen.getDisplayMatching(own.getBounds());
      const { x, y, width, height } = real.bounds;
      const second = { ...real, id: 4242, label: 'Second' };
      second.bounds = second.workArea = { x: x + width, y, width: 900, height };
      screen.getAllDisplays = () => (connected ? [real, second] : [real]);
      app.removeAllListeners('browser-window-created');
      app.on('browser-window-created', (_event, window) => {
        let full = false;
        window.isFullScreen = () => full;
        window.setFullScreen = (on) => {
          full = on;
          window.setContentSize(second.bounds.width, second.bounds.height);
          (window as unknown as NodeJS.EventEmitter).emit(
            on ? 'enter-full-screen' : 'leave-full-screen',
          );
        };
        window.getContentBounds = () => {
          const [width = 0, height = 0] = window.getContentSize();
          return { ...second.bounds, width, height };
        };
      });
      (screen as unknown as NodeJS.EventEmitter).emit(
        connected ? 'display-added' : 'display-removed',
      );
    }, connected);
  const pick = (label: string) => mv.pick(() => button(mv.bar, 'screens').click(), label);
  const windows = () =>
    mv.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const where = async () => {
    const { state, tiles } = await mv.snapshot();
    return state.streams.map(({ id }) => tiles[id]?.screen).join('');
  };
  const isBoard = (p: Page) => p.url().endsWith('/board.html');
  for (const url of [site.match, site.other, site.other]) await mv.add(url);
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');
  const screens = button(mv.bar, 'screens');
  await plug(false);
  await expect(screens).toBeDisabled();
  await plug(true);
  await expect(screens).toBeEnabled();
  await expect(screens).toHaveAttribute('title', /^Screens: 1 of 2/);
  await pick('Second');
  await expect(screens).toHaveAttribute('title', /^Screens: 2 of 2/);
  await expect.poll(windows).toBe(2);
  await expect.poll(where).toBe('011');

  // Every screen has its own stats panel.
  const opened = mv.app.waitForEvent('window', { predicate: isPanel });
  await pointAt(mv, -1, 300, 1);
  const panel = await opened;
  await expect(panel.locator('#page-input')).toBeVisible();
  expect((await mv.snapshot()).panel.out).toBe(false);
  await pointAt(mv, 100, 300);

  // The page that plays goes to the other window and back without loading again.
  const [main, second] = (await mv.snapshot()).state.streams.map((s) => s.id) as [string, string];
  const there = await barOf(mv.app, 1);
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
  await expect(there.locator('.tab')).toHaveCount(2);
  await there.locator(`.tab[data-id="${second}"] .name`).click();
  await expect.poll(async () => (await mv.snapshot()).tiles[main]?.screen).toBe(1);
  await expect.poll(() => mv.inFrame('/player', VIDEO_BOX)).toBe('0,0,0,0');

  // Drag the stream in the app's window onto the one it traded places with.
  await mv.bar.getByRole('button', { name: 'Arrange' }).click();
  await expect.poll(() => mv.app.windows().filter(isBoard).length).toBe(2);
  const boards = mv.app.windows().filter(isBoard);
  const ofApp = async () => {
    for (const board of boards)
      if ((await board.locator(`[data-id="${second}"]`).count()) > 0) return board;
    throw new Error('No board');
  };
  await Promise.all(boards.map((b) => b.locator('.tile').first().waitFor()));
  const board = await ofApp();
  const point = await mv.app.evaluate(({ BrowserWindow }) => {
    const [a, b] = BrowserWindow.getAllWindows()
      .map((w) => w.getContentBounds())
      .sort((x, y) => x.x - y.x) as [Electron.Rectangle, Electron.Rectangle];
    return { left: b.x - a.x, top: b.y - a.y - 30, width: b.width, height: b.height };
  });
  const rect = (await mv.snapshot()).tiles[main]?.rect;
  if (!rect) throw new Error('No tile');
  const box = board.locator(`[data-id="${second}"]`);
  const drag = async (x: number, y: number, goal: string | null) => {
    const from = await box.boundingBox();
    if (!from) throw new Error('No box');
    const at = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    // The test's own pointer cannot leave a window, so send what a real one causes.
    const pointer = { pointerId: 1, button: 0, bubbles: true };
    await box.evaluate((el) => {
      el.setPointerCapture = () => {};
    });
    await box.dispatchEvent('pointerdown', { ...pointer, clientX: at.x, clientY: at.y });
    await box.dispatchEvent('pointermove', { ...pointer, clientX: x, clientY: y });
    await expect.poll(async () => (await mv.snapshot()).goal?.id).toBe(goal);
    await box.dispatchEvent('pointerup', { ...pointer, clientX: x, clientY: y });
  };
  const thereTab = there.locator(`.tab[data-id="${second}"]`);
  // At the side of the other screen it becomes a column there.
  await drag(point.left + 20, point.top + 200, null);
  await expect
    .poll(async () => (await mv.snapshot()).tiles[second])
    .toMatchObject({ screen: 1, rect: { x: 0, y: 30, height: point.height - 30 } });
  await toColumn(there, second, null);
  await thereTab.locator('.name').click();
  await expect.poll(async () => (await mv.snapshot()).state.mainId).toBe(second);
  await mv.menu('View', 'Move Main to Next Screen');
  await box.waitFor();
  // On the edge of a stream it joins that screen, although streams fill all of it.
  await drag(point.left + rect.x + 100, point.top + rect.y + 20, null);
  await expect.poll(where).toBe('111');
  await mv.menu('View', 'Move Main to Next Screen');
  await expect.poll(async () => (await mv.snapshot()).tiles[second]?.screen).toBe(0);
  const now = (await mv.snapshot()).tiles[main]?.rect ?? rect;
  await drag(point.left + now.x + now.width / 2, point.top + now.y + now.height / 2, main);
  await expect.poll(async () => (await mv.snapshot()).tiles[main]?.screen).toBe(0);
  expect((await mv.snapshot()).state.mainId).toBe(main);
  expect(site.hits('/match')).toBe(1);

  // What a toolbar does counts for its own screen, except for the sound.
  await there.getByRole('button', { name: 'Done' }).click();
  await there.getByRole('button', { name: 'Layout: all equal' }).click();
  await expect(button(there, 'layout')).toHaveAttribute('title', /^Layout: one large/);
  expect((await mv.snapshot()).state.layout).toBe('focus');
  await mv.pick(() => button(there, 'sound').click(), 'Main only');
  await expect(button(mv.bar, 'sound')).toHaveAttribute('title', /^Sound: main only/);
  await there.locator('#add').click();
  await there.locator('#add-input').fill(site.other);
  await there.locator('#add-input').press('Enter');
  await expect(there.locator('.tab')).toHaveCount(3);
  await closeTab(there, 2);
  await expect(there.locator('.tab')).toHaveCount(2);
  await there.locator('#more').click();
  await there.getByRole('button', { name: 'Tabs at the side' }).click();
  await expect(there.locator('body')).toHaveClass(/left/);
  await expect(mv.bar.locator('body')).toHaveClass(/top/);

  const settled = await where();
  // The tour needs one window, and gives the others back.
  await mv.menu('Help', 'Take the Tour');
  await expect.poll(windows).toBe(1);
  await expect.poll(where).toBe('0000');
  await mv.ui.evaluate(() => window.multiview.send({ type: 'tour', to: 'skip' }));
  await expect.poll(windows).toBe(2);
  await expect.poll(where).toBe(settled);
  // Without the screen everything is in one window, and with it everything returns.
  await plug(false);
  await expect.poll(windows).toBe(1);
  await expect.poll(where).toBe('000');
  await plug(true);
  await expect.poll(where).toBe(settled);

  await mv.restart();
  await expect.poll(where).toBe('000');
  await plug(true);
  await expect.poll(where).toBe(settled);
  await pick('Second');
  await expect.poll(windows).toBe(1);
  await expect.poll(where).toBe('000');

  // Closing the window of a screen does the same as taking it out of the menu.
  await pick('Second');
  await expect.poll(where).toBe(settled);
  await mv.app.evaluate(({ BrowserWindow }) =>
    betweenSteps(() =>
      BrowserWindow.getAllWindows()
        .sort((a, b) => a.id - b.id)
        .at(-1)
        ?.close(),
    ),
  );
  await expect.poll(windows).toBe(1);
  await expect.poll(where).toBe('000');
  expect((await mv.snapshot()).state.chosen).toEqual([]);
});

test('offers a newer version in the toolbar, and says when it could not be installed', async ({
  site,
  mv,
}) => {
  const button = mv.bar.locator('#update');
  await expect(button).toBeHidden();
  site.updates.publish('99.0.0');
  await mv.restart();
  await expect(mv.bar.locator('#update')).toHaveText('Update');
  await expect(mv.bar.locator('#update')).toHaveAttribute('title', /99\.0\.0/);
  // It has the right signature and checksum, but it is not an app.
  await mv.bar.locator('#update').click();
  await expect(mv.bar.locator('#update')).toHaveText('Update failed');
  expect(site.hits(`/download/v99.0.0/MultiView-Streamer-99.0.0-${process.arch}.zip`)).toBe(1);
});

test('says what is new when the pointer rests on the sign beside Update, and marks a hidden toolbar', async ({
  site,
  mv,
}) => {
  await mv.add(site.scores);
  const more = Array.from({ length: 39 }, (_, i) => `Better: Thing ${i}`).join('\n');
  site.updates.publish('99.0.0', `Fixed: Quieter adverts\n${more}`);
  await mv.restart();
  const [info, news] = [mv.bar.locator('#info'), mv.bar.locator('#news')];
  await expect(info).toBeVisible();
  await expect(news).toBeHidden();

  await untilDone(async () => {
    await mv.bar.mouse.move(100, 5);
    await info.hover({ timeout: 2_000 });
    await expect(news).toBeVisible({ timeout: 1_000 });
    // When the list opens, Windows may report the test machine's own pointer, which is beside the list, and that
    // closes it. So this one keeps moving, as a hand does. It does not use hover(), which would wait for a list
    // that has closed instead of letting this start over.
    for (const x of [20, 24, 20, 24, 20]) {
      const box = await news.boundingBox({ timeout: 1_000 });
      if (!box) throw new Error('The list has closed');
      await mv.bar.mouse.move(box.x + x, box.y + 20);
      await mv.ui.waitForTimeout(100);
    }
    await expect(news).toBeVisible({ timeout: 100 });
  });
  await expect(news.getByRole('heading')).toHaveText(['New in 99.0.0', 'Better', 'Fixed']);
  // It is long, so it scrolls inside of the window.
  await expect
    .poll(() => news.evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight))
    .toBe(true);
  await mv.bar.mouse.move(100, 400);
  await expect(news).toBeHidden();

  // A click keeps it, until one elsewhere.
  await info.click();
  await expect(news).toBeVisible();
  await mv.bar.mouse.move(100, 400);
  await mv.ui.waitForTimeout(500);
  await expect(news).toBeVisible();
  await mv.bar.mouse.click(100, 400);
  await expect(news).toBeHidden();

  // A list that the user is typing in stays.
  await mv.bar.locator('#add').click();
  await info.hover();
  await mv.ui.waitForTimeout(400);
  await expect(mv.bar.locator('#add-list')).toBeVisible();
  await expect(news).toBeHidden();
  await mv.bar.keyboard.press('Escape');

  await mv.bar.locator('#more').click();
  await mv.bar.getByRole('button', { name: /^Hide the toolbar/ }).click();
  const isMark = (p: Page) => p.url().includes('/hint.html?for=toolbar');
  const mark = mv.app.windows().find(isMark) as Page;
  await expect(mark.locator('.waiting')).toHaveAttribute('title', /Version 99\.0\.0 is out/);
});

test('offers a beta or an alpha only to those who chose it', async ({ site, mv }) => {
  /** The choices in the menu, with a mark at the current one. Chooses one first, if it is given. */
  const versions = (choose = '') =>
    mv.app.evaluate(async ({ Menu }, choose) => {
      const items = () =>
        Menu.getApplicationMenu()
          ?.items.flatMap((top) => top.submenu?.items ?? [])
          .find((item) => item.label === 'Versions to Get')?.submenu?.items ?? [];
      if (choose)
        await betweenSteps(() =>
          items()
            .find((i) => i.label.startsWith(choose))
            ?.click(),
        );
      return items().map((i) => `${i.checked ? '*' : ''}${i.label.split(' ')[0]}`);
    }, choose);
  const button = mv.bar.locator('#update');
  site.updates.publish('99.0.0-beta.1');
  // The version under test can itself be an alpha or a beta, so start from a choice.
  expect((await versions('Stable'))[0]).toBe('*Stable');
  await expect(button).toBeHidden();
  expect((await versions('Beta'))[1]).toBe('*Beta');
  await expect(button).toHaveAttribute('title', /99\.0\.0-beta\.1/);
  await versions('Stable');
  await expect(button).toBeHidden();

  site.updates.publish('99.0.0-alpha.1');
  const asked = site.hits('/releases.json');
  await versions('Beta');
  await expect.poll(() => site.hits('/releases.json')).toBeGreaterThan(asked);
  await expect(button).toBeHidden();
  // The choice is kept, also when what runs is an alpha.
  await mv.restart();
  expect((await versions())[1]).toBe('*Beta');
});

test('does not offer a version whose signature is wrong', async ({ site, mv }) => {
  site.updates.publish('99.0.0');
  const path = '/download/v99.0.0/update.json';
  const manifest = JSON.parse(site.updates.served.get(path) as string);
  manifest.signed = manifest.signed.replace('"1.0"', '"1.1"');
  site.updates.served.set(path, JSON.stringify(manifest));
  await mv.restart();
  await expect.poll(() => site.hits(path)).toBe(1);
  await mv.add(site.scores);
  await expect(mv.bar.locator('#update')).toBeHidden();
});

test('asks before a site forwards the tile to another one', async ({ mv, site }) => {
  await mv.add(site.match);
  let visits = 1;
  for (const code of [
    `location.href = '/hop'`,
    `window.open('/hop')`,
    `document.body.insertAdjacentHTML('beforeend', '<form method="post" action="/hop">'), document.forms[0].submit()`,
  ]) {
    await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
    const before = site.hits('/hop');
    await mv.inFrame('/match', `${code}; 1`);
    await expect.poll(() => site.hits('/hop')).toBe(before + 1);
    await expect(mv.bar.getByRole('button', { name: /tried to go to localhost/ })).toBeVisible();
    await mv.ui.waitForTimeout(500);
    expect(site.hits('/elsewhere')).toBe(0);
    expect((await mv.snapshot()).state.streams[0]?.url).toBe(site.match);
    await mv.inTab(0, 'Reload');
    // The old page is on its way out, and never answers once it has gone.
    await expect.poll(() => site.hits('/match')).toBe(++visits);
    await mv.ui.waitForTimeout(700);
    await expect(mv.bar.getByRole('button', { name: /tried to go/ })).toBeHidden();
  }
});

test('follows a short link that the user typed, but asks when it changes later', async ({
  mv,
  site,
}) => {
  await mv.add(site.hop);
  await expect.poll(async () => (await mv.snapshot()).state.streams[0]?.url).toBe(site.other);
  await closeTab(mv.bar, 0);

  // A site that used to be fine and forwards its visitors now, when the app opens it again.
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  await mv.inFrame('/match', `history.replaceState(0, '', '/hop'); 1`);
  await expect.poll(async () => (await mv.snapshot()).state.streams[0]?.url).toBe(site.hop);
  const seen = site.hits('/elsewhere');
  await mv.inTab(0, 'Reload');
  const go = mv.ui.getByRole('button', { name: 'Go to localhost', exact: true });
  await expect(go).toBeVisible();
  expect(site.hits('/elsewhere')).toBe(seen);
  await go.click();
  await expect.poll(() => site.hits('/elsewhere')).toBe(seen + 1);
});

test('goes only where the user agreed to go', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  await mv.inFrame('/match', `location.href = '${site.other}'; 1`);
  await expect(mv.bar.getByRole('button', { name: /tried to go/ })).toBeVisible();
  const id = (await mv.snapshot()).state.streams[0]?.id ?? '';
  await mv.ui.evaluate(
    (id) => window.multiview.send({ type: 'followBlocked', id, url: 'http://nice.test/' }),
    id,
  );
  await mv.ui.waitForTimeout(500);
  expect(site.hits('/elsewhere')).toBe(0);
});

test('keeps clicks in a stream from reaching the clipboard, dialogs and other windows', async ({
  mv,
  site,
}) => {
  await mv.add(site.match);
  // Running code here counts as a click, which is all that pages need for these.
  await expect.poll(() => mv.inFrame('/player', '1')).toBe(1);
  // On a Mac, this is the clipboard of whoever runs the tests, so it is put back at the end.
  const before = await mv.app.evaluate(({ clipboard }) => clipboard.readText());
  await mv.app.evaluate(({ clipboard }) => clipboard.writeText('mine'));
  for (const where of ['/match', '/player']) {
    const found = await mv.inFrame(
      where,
      `(() => {
        const text = document.body.appendChild(document.createElement('textarea'));
        text.value = 'planted'; text.select();
        const copied = document.execCommand('copy');
        text.remove(); print();
        const floats = document.createElement('video').requestPictureInPicture();
        return floats.catch((e) => e.message).then((floating) =>
          [copied, typeof showSaveFilePicker, typeof showDirectoryPicker, floating].join());
      })()`,
    );
    expect(found).toBe('false,undefined,undefined,Not allowed');
  }
  expect(await mv.app.evaluate(({ clipboard }) => clipboard.readText())).toBe('mine');
  // The user's own copying goes past the page.
  await mv.inTab(0, 'Show the whole page');
  await mv.ui.waitForTimeout(500);
  await mv.inFrame(
    '/match',
    `window.focus(); document.body.innerHTML = 'chosen text'; getSelection().selectAllChildren(document.body); 1`,
  );
  await mv.app.evaluate(({ webContents }) => {
    const page = webContents.getAllWebContents().find((w) => w.getURL().includes('/match'));
    page?.focus();
    page?.copy();
  });
  await expect
    .poll(() => mv.app.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe('chosen text');
  await mv.app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before);
});

test('gives a stream whose page closes itself a new view', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  await mv.app.evaluate(({ webContents }) =>
    betweenSteps(() =>
      webContents
        .getAllWebContents()
        .find((w) => w.getURL().includes('/match'))
        ?.close(),
    ),
  );
  await expect.poll(() => site.hits('/match'), { timeout: 10_000 }).toBe(2);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
});

test('stays quick when a page keeps changing its address', async ({ mv, site }) => {
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  await mv.inFrame(
    '/match',
    `{ let n = 0; const long = 'x'.repeat(100000);
       setInterval(() => { try { history.replaceState(0, '', '/match?' + n++ + long); } catch {} }, 20); } 1`,
  );
  await mv.ui.waitForTimeout(2_000);
  expect((await mv.snapshot()).state.streams[0]?.url).toBe(site.match);
  await mv.add(site.scores);
  await expect.poll(() => mv.inFrame('/scores', '1')).toBe(1);
});

/** Every address in these tests is on this computer, so this pretends that one of them is not. */
const pretendInternet = (mv: App) =>
  mv.app.evaluate(({ session }) => {
    const streams = session.fromPartition('persist:streams');
    const real = streams.resolveHost.bind(streams);
    streams.resolveHost = async (host, options) =>
      host === 'stream.test'
        ? { endpoints: [{ address: '203.0.113.5', family: 'ipv4' }] }
        : real(host, options);
  });

test('keeps pages from the internet away from servers at home', async ({ mv, site }) => {
  await pretendInternet(mv);
  await mv.add(`${site.named}/scores`);
  await expect.poll(() => mv.inFrame('stream.test', '1')).toBe(1);
  const reach = (url: string) =>
    mv.inFrame(
      'stream.test',
      `fetch('${url}', { mode: 'no-cors' }).then(() => 'sent', () => 'refused')`,
    );
  expect(await reach(`${site.named}/lineups`)).toBe('sent');
  expect(await reach(site.other)).toBe('refused');
  expect(await reach(site.match)).toBe('refused');
  expect(site.hits('/elsewhere') + site.hits('/match')).toBe(0);
});

/** The colour in the middle of the icon on a tab, or null while it shows none. */
const iconColour = (mv: App, index: number) =>
  mv.bar
    .locator('.tab')
    .nth(index)
    .evaluate(async (tab) => {
      const image = tab.querySelector('img');
      if (!image) return null;
      await image.decode();
      const context = new OffscreenCanvas(32, 32).getContext('2d');
      context?.drawImage(image, 0, 0);
      return [...(context?.getImageData(16, 16, 1, 1).data ?? [])];
    });

test('shows the icon of the site on its tab, or its letter', async ({ mv, site }) => {
  await mv.add(`${site.icons}?at=/icon.svg`);
  await expect.poll(() => iconColour(mv, 0)).toEqual([255, 0, 0, 255]);
  // The app asks for it without telling the site who is there.
  expect(site.iconCookies()).toBe('');

  // The first one that works counts. None of the others is a picture of a sensible size.
  const bad = ['/huge.png', '/scores', 'file:///etc/hostname', 'data:image/png,x'];
  await mv.add(`${site.icons}?at=${[...bad, '/icon.png'].map(encodeURIComponent).join('&at=')}`);
  await expect.poll(() => iconColour(mv, 1)).not.toBeNull();

  await mv.add(`${site.named}/scores`);
  await expect.poll(() => mv.inFrame('stream.test', '1')).toBe(1);
  const letter = mv.bar.locator('.tab').nth(2).locator('.letter');
  await expect(letter).toHaveText('S');

  // Another site has another icon, and the narrow bar shows them too.
  await mv.inFrame('/icons?at=/icon.svg', `location.href = '${site.other}'`);
  await expect(mv.bar.locator('.tab').first().locator('.leave, [aria-label*="go to"]')).toHaveCount(
    1,
  );
  await mv.bar.locator('.tab').first().getByRole('button', { name: 'tried to go to' }).click();
  await expect(mv.bar.locator('.tab').first().locator('.letter')).toHaveText('L');
  await mv.bar.evaluate(() => window.multiview.send({ type: 'barSide', side: 'left' }));
  await mv.bar.evaluate(() => window.multiview.send({ type: 'barWidth', width: 10, done: true }));
  await expect(mv.bar.locator('.tab').nth(1).locator('img')).toBeInViewport({ ratio: 1 });
});

test('does not fetch icons from servers at home for a page from the internet', async ({
  mv,
  site,
}) => {
  await pretendInternet(mv);
  const local = site.icons.replace('/icons', '/icon.svg');
  // The second one is on the page's own site, but its server sends the app on to one at home.
  await mv.add(`${site.named}/icons?at=${encodeURIComponent(local)}&at=/hop&at=/icon.png`);
  await expect.poll(() => iconColour(mv, 0)).not.toBeNull();
  expect(site.hits('/icon.svg')).toBe(0);
  expect(site.hits('/hop')).toBe(1);
  expect(site.hits('/elsewhere')).toBe(0);
  expect(site.hits('/icon.png')).toBe(1);
});

/** Answers the question about passwords with the button at `answer`, and keeps what was asked. */
async function answerWith(mv: App, answer: number): Promise<() => Promise<string[]>> {
  await mv.app.evaluate(({ dialog }, answer) => {
    const asked: string[] = [];
    Object.assign(globalThis, { asked });
    dialog.showMessageBox = (async (_window: unknown, options: Electron.MessageBoxOptions) => {
      asked.push(`${options.message} ${options.detail}`);
      await new Promise((done) => setTimeout(done, 200));
      return { response: answer, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  }, answer);
  return () => mv.app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked);
}

/** Real input, which a page cannot tell from the user's. Goes to frames from other sites as well. */
async function input(mv: App, where: string, text: string, click?: { y: number }): Promise<void> {
  const page = mv.app.windows().find((w) => w.url().includes(where));
  if (!page) throw new Error(`No page with ${where}`);
  if (click) {
    await page.mouse.click(50, click.y);
    await mv.ui.waitForTimeout(400);
  }
  await page.keyboard.type(text);
  await mv.ui.waitForTimeout(400);
}

test('takes no password until the user trusts the site', async ({ mv, site }) => {
  const read = (code: string) => mv.inFrame('/login', code);
  await mv.add(site.login);
  await expect.poll(() => read('1')).toBe(1);
  let asked = await answerWith(mv, 0);

  // The page puts the user in the field by itself. That asks nothing, but typing does.
  await read(`document.querySelector('#p').focus(); 1`);
  await mv.ui.waitForTimeout(300);
  expect(await asked()).toEqual([]);
  await input(mv, '/login', 'abc');
  expect(await read(`document.querySelector('#p').value + keys.join('')`)).toBe('');
  expect((await asked())[0]).toMatch(/^Do you trust 127\.0\.0\.1 .*not encrypted/s);
  await input(mv, '/login', 'abc', { y: 20 });
  expect((await asked()).length).toBeGreaterThan(1);
  expect(await read(`document.querySelector('#p').value`)).toBe('');

  // Showing the password makes it an ordinary field, which is no way around the question.
  await read(`document.querySelector('#p').type = 'text'; 1`);
  await input(mv, '/login', 'abc', { y: 20 });
  expect(await read(`document.querySelector('#p').value`)).toBe('');

  // Neither is an ordinary field that only looks like one for passwords.
  const before = (await asked()).length;
  await read(`document.querySelector('#user').style.webkitTextSecurity = 'disc'; 1`);
  await input(mv, '/login', 'me', { y: 60 });
  expect((await asked()).length).toBeGreaterThan(before);
  await mv.inTab(0, 'Reload');
  await mv.ui.waitForTimeout(1_000);

  // A name is no secret.
  await input(mv, '/login', 'me', { y: 60 });
  expect(await read(`document.querySelector('#user').value`)).toBe('me');

  asked = await answerWith(mv, 1);
  await input(mv, '/login', 'abc', { y: 20 });
  expect(await asked()).toHaveLength(1);
  expect(await read(`document.querySelector('#p').value`)).toBe('abc');

  // Allowed this time covers a second try on the same site, and not the next start.
  await mv.inTab(0, 'Reload');
  await mv.ui.waitForTimeout(1_000);
  await input(mv, '/login', 'abc', { y: 20 });
  expect(await asked()).toHaveLength(1);
  await mv.restart();
  await expect.poll(() => read('1')).toBe(1);
  asked = await answerWith(mv, 2);
  await input(mv, '/login', 'abc', { y: 20 });
  expect(await asked()).toHaveLength(1);

  await mv.restart();
  await expect.poll(() => read('1')).toBe(1);
  asked = await answerWith(mv, 0);
  await input(mv, '/login', 'abc', { y: 20 });
  expect(await asked()).toHaveLength(0);
  expect(await read(`document.querySelector('#p').value`)).toBe('abc');

  await mv.menu('Streams', 'Ask About Passwords Again');
  await mv.inTab(0, 'Reload');
  await mv.ui.waitForTimeout(1_000);
  await input(mv, '/login', 'abc', { y: 20 });
  expect(await asked()).toHaveLength(1);
});

test('names the site of a sign-in form in a frame, not only the page around it', async ({
  mv,
  site,
}) => {
  await mv.add(site.framed);
  await expect.poll(() => mv.inFrame('/login', '1')).toBe(1);
  const asked = await answerWith(mv, 0);
  await input(mv, '/framed', '', { y: 20 });
  expect((await asked())[0]).toMatch(/trust localhost .*inside a page of 127\.0\.0\.1/s);
});

test('refuses sites that are known to be dangerous, unless the user insists', async ({
  mv,
  site,
}) => {
  await expect.poll(() => site.hits('/dangerous.txt')).toBe(1);
  await mv.add(site.match);
  await expect.poll(() => mv.inFrame('/match', '1')).toBe(1);
  // Pieces of such a site inside a page are refused as well.
  const reached = `fetch('${site.danger}', { mode: 'no-cors' }).then(() => 'yes', () => 'no')`;
  expect(await mv.inFrame('/match', reached)).toBe('no');

  await mv.add(site.danger);
  const anyway = mv.ui.getByRole('button', { name: 'Open anyway' });
  await expect(anyway).toBeVisible();
  // It is not a failure that goes away by trying again.
  await mv.ui.waitForTimeout(3_000);
  await expect(anyway).toBeVisible();
  expect(site.hits('/scores')).toBe(0);
  await anyway.click();
  await expect.poll(() => mv.inFrame('danger.test', 'location.pathname')).toBe('/scores');
  await expect(anyway).toBeHidden();
});

test('fetches no spelling dictionaries', async ({ mv }) => {
  test.skip(process.platform === 'darwin', 'macOS has its own checker, which fetches nothing.');
  const languages = await mv.app.evaluate(({ session }) =>
    [session.defaultSession, session.fromPartition('persist:streams')].flatMap((s) =>
      s.getSpellCheckerLanguages(),
    ),
  );
  expect(languages).toEqual([]);
});
