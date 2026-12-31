import type { Command } from '../../src/shared/ipc';
import { expect, test } from './fixtures';

/** The nightly run sets a new one each time, and tries several that follow from it. */
const seed = Number(process.env.FUZZ_SEED);
const SEEDS = seed ? Array.from({ length: 6 }, (_, i) => seed * 10 + i) : [1];

function randomFrom(seed: number) {
  const random = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  return { random, one: <T>(all: readonly T[]) => all[random(all.length)] as T };
}

const ITEMS = [
  ...['Reopen Closed Stream', 'Reload Main', 'Reload All', 'Video Only / Whole Page'],
  ...['Back in Main', 'Forward in Main'],
  ...['Block or Allow Adverts in Main', 'Watch Stream 1', 'Watch Stream 3', 'Watch Stream 9'],
].map((item) => ['Streams', item] as [string, string]);
ITEMS.push(['Help', 'Take the Tour'], ['Sound', 'Mute Main'], ['Sound', 'Next Sound Mode']);
for (const item of ['One Large / Equal', 'Arrange Streams', 'Show or Hide Stats'])
  ITEMS.push(['View', item]);
for (const item of ['Keep Stats Open or Hide Them', 'Keep Toolbar in View or Hide It'])
  ITEMS.push(['View', item]);
ITEMS.push(['View', 'Move Main to Next Screen'], ['View', 'Tabs at the Top / at the Side']);

for (const seed of SEEDS) {
  test(`copes with anything the user does, in any order (seed ${seed})`, async ({ mv, site }) => {
    test.setTimeout(90_000);
    const { random, one } = randomFrom(seed);
    const links = [site.match, site.other, site.still, site.gone, site.flaky, site.hop, 'nonsense'];
    const send = (command: Command) =>
      mv.ui.evaluate((command) => window.multiview.send(command), command);
    const share = () => random(140) / 100 - 0.2;
    for (let step = 0; step < 150; step++) {
      const { state } = await mv.snapshot();
      const id = one(state.streams)?.id ?? 'gone';
      const other = one(state.streams)?.id ?? 'gone';
      const command: Command[] = [
        { type: one(['remove', 'promote', 'reload', 'toggleFill', 'toggleMute', 'toggleAds']), id },
        { type: one(['back', 'forward']), id },
        { type: 'swap', id, with: other },
        { type: 'column', id, to: one(['left', 'right', null, { over: other, below: true }]) },
        { type: one(['columnWidth', 'columnHeight']), id, to: share() },
        {
          type: 'resize',
          id,
          edges: [{ edge: one(['left', 'right', 'top', 'bottom']), to: share() }],
        },
        { type: 'resetSizes' },
        { type: 'streamMenu', id, x: random(2_000) - 500, y: random(2_000) - 500 },
        { type: 'streamMenu', id, x: random(900), y: 0, address: random(900) },
        { type: 'closeMenu' },
        { type: 'goTo', id, input: one(links) },
        {
          type: 'pin',
          bar: one(['buttons', 'streamButtons']),
          button: one(['sound', 'back', 'address', 'nonsense']),
          on: random(2) > 0,
        },
        {
          type: 'moveButton',
          bar: one(['buttons', 'streamButtons']),
          button: one(['sound', 'star', 'address']),
          before: one(['reload', 'layout', 'sound', null]),
        },
        { type: 'volume', id, volume: share() },
        { type: 'scroll', id, pixels: random(2_000) - 1_000 },
        { type: 'cornerHold', on: random(2) > 0 },
        { type: one(['dragOver', 'drop']), id, x: random(3_000) - 500, y: random(2_000) - 500 },
        { type: 'barWidth', width: random(500), done: random(2) > 0 },
        { type: 'barCover', on: random(2) > 0 },
        { type: 'panelPage', input: one(links) },
        { type: 'panelStart', on: random(2) > 0 },
        { type: one(['togglePage', 'forgetPage']), url: one(links) },
        { type: 'panelWidth', width: random(2_000), done: random(2) > 0 },
        { type: one(['panelShow', 'panelBack', 'panelReload']) },
        { type: one(['toggleFavourite', 'forgetSite']), url: one(links) },
        { type: 'tour', to: one(['start', 'next', 'skip']) },
      ];
      const what = random(10);
      if (state.streams.length < 3 || what < 1) await send({ type: 'add', input: one(links) });
      else if (what < 6) await send(one(command));
      else if (what < 8) await mv.menu(...one(ITEMS));
      else
        await mv.app.evaluate(
          ({ BrowserWindow, webContents }, { what, n }) => {
            return betweenSteps(() => {
              const [window] = BrowserWindow.getAllWindows();
              window?.setContentSize(640 + (n % 1_500), 400 + (n % 900));
              // Now and then a page crashes or closes itself.
              const pages = webContents.getAllWebContents().filter((w) => /^http/.test(w.getURL()));
              const page = pages[n % pages.length];
              if (what === 9 && n % 3 === 0) page?.forcefullyCrashRenderer();
              else if (what === 9 && n % 3 === 1) page?.close();
            });
          },
          { what, n: random(100_000) },
        );
    }
    await send({ type: 'tour', to: 'skip' });
    // Whatever happened, everything is in its place, and all of it is there after a restart.
    const settled = async () => {
      const { state, tiles, stage } = await mv.snapshot();
      const streams = state.streams.map((s) => s.id);
      const inside = Object.values(tiles).every(
        ({ rect: r }) =>
          r.width > 0 &&
          r.height > 0 &&
          r.x >= stage.x &&
          r.y >= stage.y &&
          r.x + r.width <= stage.x + stage.width &&
          r.y + r.height <= stage.y + stage.height,
      );
      return inside && streams.toSorted().join() === Object.keys(tiles).toSorted().join();
    };
    await expect.poll(settled).toBe(true);
    const { streams, mainId } = (await mv.snapshot()).state;
    await mv.restart();
    const again = (await mv.snapshot()).state;
    expect(again.mainId).toBe(mainId);
    expect(again.streams.map((s) => s.id)).toEqual(streams.map((s) => s.id));
    await expect(mv.bar.locator('.tab')).toHaveCount(streams.length);
  });

  test(`finds the video in a page that does its worst (seed ${seed})`, async ({ mv, site }) => {
    for (let i = 0; i < 4; i++) await mv.add(`${site.hostile}${seed * 10 + i}`);
    await mv.add(site.match);
    const boxes = () =>
      mv.app.evaluate(async ({ webContents }) => {
        const pages = webContents.getAllWebContents().filter((w) => /hostile/.test(w.getURL()));
        const box = `(() => { const r = document.querySelector('#last')?.getBoundingClientRect();
          return r ? [r.x, r.y, r.width - innerWidth, r.height - innerHeight].map(Math.round).join() : ''; })()`;
        return Promise.all(pages.map((w) => w.executeJavaScript(box).catch(() => 'failed')));
      });
    await expect
      .poll(boxes, { timeout: 25_000 })
      .toEqual(['0,0,0,0', '0,0,0,0', '0,0,0,0', '0,0,0,0']);
    // The stream beside them never noticed.
    expect(site.hits('/match')).toBe(1);
  });
}
