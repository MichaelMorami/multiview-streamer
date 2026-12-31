import type { Page } from '@playwright/test';
import { type App, expect, test, untilDone } from './fixtures';

const isTour = (p: Page) => p.url().endsWith('/tour.html');

/** Starts the tour, and gives the page of its bubble. */
async function start(mv: App, act: () => Promise<void>): Promise<Page> {
  const opened = mv.app.waitForEvent('window', { predicate: isTour });
  await act();
  const page = await opened;
  await expect(page.getByText('Welcome to MultiView Streamer')).toBeVisible();
  return page;
}

const title = (page: Page) => page.locator('#title');
const next = (page: Page) => page.getByRole('button', { name: 'Next' }).click();
const names = (mv: App) => mv.bar.locator('.tab .title').allTextContents();

/** Whether the only thing in view is the video, as large as the tile. */
const FILLED = `(() => { const r = document.querySelector('video').getBoundingClientRect();
  return r.x === 0 && r.y === 0 && r.width === innerWidth && r.height === innerHeight; })()`;

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

test('shows a new user around, and ends with their own stream', async ({ mv, site }) => {
  test.setTimeout(60_000);
  const { ui, bar } = mv;
  const tour = await start(mv, () => ui.getByRole('button', { name: 'Show me around' }).click());
  await expect.poll(() => names(mv)).toEqual(['Football', 'Basketball', 'Tennis', 'Ice hockey']);
  await tour.getByRole('button', { name: 'Start the tour' }).click();

  await expect(title(tour)).toHaveText('Make another match the main one');
  await expect(tour.getByText('Step 1 of 7')).toBeVisible();
  await expect(tour.getByRole('button', { name: 'Next' })).toBeHidden();
  await bar.locator('.tab .name').nth(2).click();
  await expect(title(tour)).toHaveText('They traded places');
  await next(tour);

  const sound = bar.locator('#buttons [data-id="sound"]');
  await expect(sound).toHaveCSS('box-shadow', /inset/);
  await mv.pick(() => sound.click(), 'Main only');
  await expect(title(tour)).toHaveText('You can change this at any time');
  await next(tour);

  // The main match waits for a click, and shows its page until then.
  await expect(title(tour)).toHaveText('This page waits for a click');
  await expect.poll(() => mv.inFrame('tennis?wait', FILLED)).toBe(false);
  await mv.inFrame('tennis?wait', `document.querySelector('#play').click()`);
  await expect(title(tour)).toHaveText('Now only the video is left');
  await expect.poll(() => mv.inFrame('tennis?wait', FILLED)).toBe(true);
  const corner = mv.app.windows().find((p) => p.url().endsWith('/corner.html')) as Page;
  await expect.poll(async () => (await mv.snapshot()).corner).toBe('practice-tennis');
  const dots = corner.getByRole('button', { name: 'More for this stream' });
  await expect(dots).toHaveCSS('box-shadow', /inset/);
  await dots.click();
  const menu = (await mv.streamMenu()).locator('#menu');
  await menu.getByRole('button', { name: 'Show the whole page' }).click();
  await expect(title(tour)).toHaveText('Here is the whole page again');
  await expect.poll(() => mv.inFrame('tennis?wait', FILLED)).toBe(false);
  const above = ui.getByRole('button', { name: 'More for this stream' });
  await expect(above).toHaveCSS('box-shadow', /inset/);
  await above.click();
  await menu.getByRole('button', { name: 'Show only the video' }).click();
  await expect(title(tour)).toHaveText('Only the video again');
  await next(tour);

  const board = await mv.arrange();
  await expect(title(tour)).toHaveText('Drag the highlighted match');
  const example = board.locator('.tile.subject');
  await expect(example).toHaveText('Drag me onto another match');
  const middle = async (what: string): Promise<[number, number]> => {
    const box = await board.locator(what).first().boundingBox({ timeout: 3_000 });
    if (!box) throw new Error(`No ${what}`);
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  await untilDone(async () => {
    if ((await title(tour).textContent()) === 'Drag the highlighted match')
      await drag(board, await middle('.tile.subject'), await middle('.tile:not(.subject)'));
    await expect(title(tour)).toHaveText('Now drag the green edge', { timeout: 3_000 });
  });
  await untilDone(async () => {
    if ((await title(tour).textContent()) === 'Now drag the green edge') {
      // The others are beside the main match or below it, as fits the window. While the matches are still
      // trading places, this can be the wrong one, and the next attempt looks again.
      const beside = (await board.locator('.subject-right').count()) > 0;
      const [x, y] = await middle(
        beside ? '.subject-right .grip.right' : '.subject-bottom .grip.bottom',
      );
      await drag(board, [x, y], beside ? [x - 60, y] : [x, y - 60]);
    }
    await expect(title(tour)).toHaveText('That is your layout', { timeout: 3_000 });
  });
  await next(tour);

  await expect(title(tour)).toHaveText('Scores wait at the right edge');
  expect((await mv.snapshot()).arranging).toBe(false);
  await mv.menu('View', 'Show or Hide Stats');
  await expect(title(tour)).toHaveText('Any page can live here');
  await expect.poll(() => mv.inFrame('scores', 'document.title')).toBe('Live scores');
  await next(tour);

  await bar.locator('#more').click();
  await expect(title(tour)).toHaveText('Look around here later');
  await next(tour);
  await expect(bar.locator('#more-list')).toBeHidden();

  await expect(tour.getByText('Now add your own')).toBeVisible();
  await expect(bar.locator('.tab')).toHaveCount(0);
  await tour.locator('#own-input').fill('nonsense');
  await tour.locator('#own-input').press('Enter');
  await expect(tour.locator('#own-error')).toContainText('not a web link');
  const closed = tour.waitForEvent('close');
  await tour.locator('#own-input').fill(site.match);
  await tour
    .locator('#own-input')
    .press('Enter')
    .catch(() => {});
  await closed;
  await expect(bar.locator('.tab')).toHaveCount(1);
  await expect.poll(() => site.hits('/match')).toBe(1);

  // Nothing of the practice is left, and the tour is not offered again.
  const { state } = await mv.snapshot();
  expect(state).toMatchObject({ welcome: false, sound: 'quiet', sizes: {}, closed: [] });
  await mv.restart();
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
  expect((await mv.snapshot()).tour).toBeNull();
});

test('gives the streams of a user back after the tour', async ({ mv, site }) => {
  await mv.add(site.match);
  await mv.add(site.other);
  await mv.menu('Sound', 'Next Sound Mode');
  const before = (await mv.snapshot()).state;
  const tour = await start(mv, () => mv.menu('Help', 'Take the Tour'));
  await expect(mv.bar.locator('.tab')).toHaveCount(4);
  await tour.getByRole('button', { name: 'Start the tour' }).click();
  await mv.menu('Streams', 'Watch Stream 3');
  await expect(title(tour)).toHaveText('They traded places');
  // A practice match cannot be closed, or the next steps would have nothing to show.
  await mv.inTab(0, 'Close');
  await expect(mv.bar.locator('.tab')).toHaveCount(4);
  // What is meant for good stays.
  await mv.menu('View', 'Tabs at the Top / at the Side');

  const closed = tour.waitForEvent('close');
  await tour
    .getByRole('button', { name: 'Skip the tour' })
    .click()
    .catch(() => {});
  await closed;
  await expect(mv.bar.locator('.tab')).toHaveCount(2);
  const after = (await mv.snapshot()).state;
  expect(after).toEqual({ ...before, bar: { side: 'left', width: 196, hiding: false } });
});

test('keeps the streams of a user when the app is closed during the tour', async ({ mv, site }) => {
  await mv.add(site.match);
  await start(mv, () => mv.menu('Help', 'Take the Tour'));
  await expect(mv.bar.locator('.tab')).toHaveCount(4);
  await mv.restart();
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
  expect((await mv.snapshot()).state.streams.map((s) => s.url)).toEqual([site.match]);
});

test('ends the tour when a stream is added from the toolbar', async ({ mv, site }) => {
  await start(mv, () => mv.ui.getByRole('button', { name: 'Show me around' }).click());
  await expect(mv.bar.locator('.tab')).toHaveCount(4);
  await mv.add(site.match);
  await expect(mv.bar.locator('.tab')).toHaveCount(1);
  expect((await mv.snapshot()).tour).toBeNull();
});

test('keeps practice matches off the internet', async ({ mv, site }) => {
  await start(mv, () => mv.menu('Help', 'Take the Tour'));
  await expect.poll(() => mv.inFrame('football', 'document.title')).toBe('Football');
  const status = await mv.app.evaluate(
    async ({ session }, url) => (await session.fromPartition('practice').fetch(url)).status,
    site.scores,
  );
  expect(status).toBe(404);
  expect(site.hits('/scores')).toBe(0);
});
