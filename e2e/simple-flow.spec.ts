import type { Locator, Page } from '@playwright/test';
import {
  createWorld,
  emitMoves,
  fits,
  lowContrast,
  open,
  serve,
  shortTargets,
  streaming,
  VIEWER,
  type Read,
  type World,
} from './support/flow-data';
import { expect, test } from './support/test';

const strip = (page: Page, name = 'kit-loop v7') => page.getByRole('region', { name });
const ring = (page: Page, label: string, count?: number) =>
  strip(page).getByRole('button', {
    name: new RegExp(`^${label}, ${count ?? '\\d+'}(,|$)`),
  });
const section = (page: Page, heading: string) =>
  page.locator('.sf-section').filter({ has: page.getByRole('heading', { name: heading }) });
const reasonRows = (page: Page) =>
  section(page, 'Why work is stuck').locator('button[aria-expanded]');
const personRows = (page: Page) => section(page, 'People').locator('button[data-subject]');
const needsRows = (page: Page) => section(page, 'Needs you').locator('li a');

const words = ({ kind, text }: { kind: string; text: string }) =>
  kind === 'human_action'
    ? `Needs someone to ${text}`
    : kind === 'waiting_on'
      ? `Waiting on ${text}`
      : text;

async function load(page: Page, world: World, path = '/flow') {
  const hq = await serve(page, world);
  await open(page, path);
  await expect(page.getByText(/^Data from /)).toBeVisible();
  return hq;
}

/** The page and any opened reason show the answer for the chosen filters. */
async function settled(page: Page) {
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.locator('.sf-opened [role="status"]')).toHaveCount(0);
}

/** The order of each list on the page. */
const order = async (page: Page) => ({
  needs: await needsRows(page).allTextContents(),
  reasons: await reasonRows(page).locator('span:first-child').allTextContents(),
  people: await personRows(page).evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-subject')!),
  ),
});

/** Moves every "Show n more" out of the way, so the whole list is compared. */
async function showAll(page: Page) {
  await page.getByRole('button', { name: /^Show \d+ more$/ }).evaluateAll((buttons) => {
    for (const button of buttons) (button as HTMLButtonElement).click();
  });
  await expect(page.getByRole('button', { name: /^Show \d+ more$/ })).toHaveCount(0);
}

/** Every number on the page matches the world's. */
async function expectTotals(page: Page, world: World) {
  const { totals, reasons, people, workflows } = world.flow();
  const headline = page.locator('.sf-headline');
  await expect(headline).toContainText(`${totals.stuck} tasks are stuck`);
  await showAll(page);
  await expect(headline).toContainText(`${totals.onTrack} tasks are on track`);
  await expect(headline).toContainText(`${totals.unassessed} tasks are unassessed`);
  await expect(headline).toContainText(`${totals.needsSomeone} tasks need someone`);
  for (const reason of reasons)
    await expect(reasonRows(page).filter({ hasText: words(reason) })).toContainText(
      `${reason.count} tasks`,
    );
  for (const person of people)
    await expect(
      section(page, 'People')
        .locator('li')
        .filter({ has: page.locator(`button[data-subject="${person.subject}"]`) }),
    ).toContainText(person.open ? `${person.open} open` : person.subject);
  const v7 = workflows.find((w) => w.version === 7)!;
  for (const name of ['implementing', 'reviewed', 'pr_open', 'ci_green', 'ready'])
    await expect(ring(page, name, v7.states.find((s) => s.name === name)!.open)).toBeVisible();
  await expect(
    ring(
      page,
      'Finished',
      v7.states.reduce((sum, s) => sum + s.finished, 0),
    ),
  ).toBeVisible();
}

test('AC1 AC2 rows and focus hold at 10 moves a second, with bounded reads and dots', async ({
  page,
  emit,
  requests,
}) => {
  test.setTimeout(60_000);
  const world = createWorld();
  const before = world.flow();
  expect(before.totals.open).toBe(600);
  expect(before.people).toHaveLength(14);
  const hq = await load(page, world);
  await showAll(page);
  await streaming(requests);

  const focused = reasonRows(page).filter({ hasText: 'Needs someone to merge' });
  await focused.click();
  await expect(focused).toBeFocused();
  // Its first read is made before the moves, so it is not counted in the gaps below.
  await expect(page.locator('.sf-opened li')).toHaveCount(5);
  const held = await order(page);

  // The most dots ever drawn for one pair of rings and direction, and the largest count on one.
  await page.evaluate(() => {
    const seen = { duplicates: 0, dots: 0, grouped: 0 };
    Object.assign(window, { __dots: seen });
    new MutationObserver(() => {
      for (const strip of document.querySelectorAll('.rs-strip')) {
        const dots = [...strip.querySelectorAll<HTMLElement>('[data-mark="dot"]')];
        const keys = dots.map((d) => `${d.dataset.from} ${d.dataset.to} ${d.dataset.way}`);
        seen.duplicates = Math.max(seen.duplicates, keys.length - new Set(keys).size);
        seen.dots += dots.length;
        for (const d of dots) seen.grouped = Math.max(seen.grouped, Number(d.textContent));
      }
    }).observe(document.body, { subtree: true, childList: true });
  });

  const from = hq.reads.length;
  const moves = world.script();
  const { start, end } = await emitMoves(world, emit, moves);
  expect(moves).toHaveLength(100);
  expect(end - start).toBeGreaterThanOrEqual(9000);
  await expectTotals(page, world);

  // HQ would now list all three in another order; the page has not moved a row.
  const after = world.flow();
  expect(after.reasons.at(-1)!.key).not.toBe(before.reasons.at(-1)!.key);
  expect(after.reasons[0]!.key).not.toBe('human_action:merge');
  expect(after.people[0]!.subject).not.toBe('bo');
  expect(after.yours[0]!.id).not.toBe(before.yours[0]!.id);
  const now = await order(page);
  expect(now.needs).toEqual(held.needs);
  expect(now.reasons.slice(0, held.reasons.length)).toEqual(held.reasons);
  expect(now.reasons.slice(held.reasons.length)).toEqual(['Waiting on dee']);
  expect(now.people).toEqual(held.people);
  await expect(focused).toBeFocused();

  // One read per batch of about 3 s, of the flow and of the opened reason, and no task paging.
  const reads = hq.reads.slice(from);
  const gaps = (own: Read[]) => own.slice(1).map((r, i) => r.at - own[i]!.at);
  // A batch is 3000 ms and its timer does not fire early; only a slower delivery of the earlier
  // request shortens a gap seen here. 100 ms covers that.
  const soonest = 2900;
  const flows = reads.filter((r) => r.path === 'flow');
  expect(flows.length).toBeGreaterThanOrEqual(3);
  for (const gap of gaps(flows)) expect(gap).toBeGreaterThanOrEqual(soonest);
  const lists = reads.filter((r) => r.path === 'tasks');
  expect(lists.length).toBeGreaterThanOrEqual(2);
  for (const gap of gaps(lists)) expect(gap).toBeGreaterThanOrEqual(soonest);
  for (const read of lists) {
    expect(read.query.get('reason')).toBe('human_action:merge');
    expect(read.query.get('limit')).toBe('5');
    expect(read.query.has('cursor')).toBe(false);
  }
  expect((await requests()).filter((r) => r.path === '/v1/tasks')).toEqual([]);

  const dots = await page.evaluate(
    () => (window as unknown as { __dots: Record<string, number> }).__dots,
  );
  expect(dots.dots).toBeGreaterThan(0);
  expect(dots.grouped).toBeGreaterThan(1);
  expect(dots.duplicates).toBe(0);
});

test('AC2 returning to the tab reads an opened reason at most twice', async ({ page }) => {
  const hq = await load(page, createWorld());
  await reasonRows(page).first().click();
  await expect(section(page, 'Why work is stuck').locator('.sf-opened li')).toHaveCount(5);
  const from = hq.reads.length;
  await page.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });
  const reads = (path: string) => hq.reads.slice(from).filter((r) => r.path === path).length;
  await expect.poll(() => reads('tasks')).toBeGreaterThanOrEqual(1);
  await page.waitForLoadState('networkidle');
  expect(reads('tasks')).toBeLessThanOrEqual(2);
  expect(reads('flow')).toBe(1);
});

test('AC3 Flow at 320px has a vertical strip and no sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await load(page, createWorld(), '/flow?repo=org%2Fproject-0&repo=org%2Fproject-1&dev=cy');
  await reasonRows(page).first().click();
  await expect(section(page, 'Why work is stuck').locator('.sf-opened li').first()).toBeVisible();
  for (const track of await page.locator('.rs-track').all())
    await expect(track).toHaveAttribute('data-layout', 'column');
  expect(await fits(page)).toBe(true);
  // The longest name and title: no filter, so every person and repository is shown.
  await page.getByRole('button', { name: 'Show everything' }).click();
  await settled(page);
  await showAll(page);
  await expect(personRows(page)).toHaveCount(14);
  const tracks = (name: string) => strip(page, name).locator('.rs-track');
  await expect(page.locator('.rs-track')).toHaveCount(3);
  await expect(tracks('kit-loop v7')).toHaveAttribute('data-layout', 'column');
  await expect(tracks('kit-loop v6')).toHaveAttribute('data-layout', 'column');
  // Three rings have room for 72px each, so this one stays horizontal.
  await expect(tracks('triage v1')).toHaveAttribute('data-layout', 'row');
  await reasonRows(page).filter({ hasText: 'Needs someone to merge' }).click();
  await settled(page);
  expect(await fits(page)).toBe(true);
});

/** Tabs until `target` has focus, and checks that the focus can be seen. */
async function tabTo(page: Page, target: Locator, key = 'Tab') {
  for (let i = 0; i < 200; i++) {
    if (await target.evaluateAll((els) => els[0] === document.activeElement)) break;
    await page.keyboard.press(key);
  }
  await expectVisibleFocus(target);
}

async function expectVisibleFocus(target: Locator) {
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  expect(
    await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return el.matches(':focus-visible') && style.outlineStyle !== 'none'
        ? parseFloat(style.outlineWidth)
        : 0;
    }),
  ).toBeGreaterThan(0);
}

test('AC4 the whole path works by keyboard with visible focus', async ({ page }) => {
  test.setTimeout(60_000);
  const world = createWorld();
  await load(page, world);

  const reviewed = ring(page, 'reviewed');
  await tabTo(page, reviewed);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/state=reviewed/);
  await expect(reviewed).toHaveAttribute('aria-pressed', 'true');
  await settled(page);
  await expectVisibleFocus(reviewed);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/flow$/);
  await settled(page);
  await expect(reviewed).toHaveAttribute('aria-pressed', 'false');
  await expectVisibleFocus(reviewed);

  const merge = reasonRows(page).filter({ hasText: 'Needs someone to merge' });
  await tabTo(page, merge);
  await page.keyboard.press('Enter');
  await expect(merge).toHaveAttribute('aria-expanded', 'true');
  const all = page.getByRole('link', { name: 'See all in Tasks' });
  await expect(page.locator('.sf-opened li')).toHaveCount(5);
  await tabTo(page, all);
  await page.keyboard.press('Enter');

  const rows = page.locator('.sf-tasks a');
  await expect(rows).toHaveCount(40);
  await tabTo(page, page.getByRole('button', { name: 'Load more' }));
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(60);
  await expectVisibleFocus(rows.nth(40));
  const title = (await rows.nth(40).textContent())!;
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
});

/** Records the most animations seen running, and travelling or pulsing marks, on any frame. */
const watchMotion = (page: Page) =>
  page.evaluate(() => {
    const seen = { most: 0 };
    Object.assign(window, { __motion: seen });
    const look = () => {
      const running = document.getAnimations().filter((a) => a.playState === 'running').length;
      const marks = document.querySelectorAll('[data-mark]').length;
      seen.most = Math.max(seen.most, running, marks);
      requestAnimationFrame(look);
    };
    look();
  });
const mostMotion = (page: Page) =>
  page.evaluate(() => (window as unknown as { __motion: { most: number } }).__motion.most);

test('AC5 reduced motion: nothing animates while the counts change', async ({
  page,
  emit,
  requests,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const world = createWorld();
  await load(page, world);
  await streaming(requests);
  await watchMotion(page);
  await emitMoves(world, emit, world.script().slice(0, 20));
  await expectTotals(page, world);
  await expect(page.locator('.latest-change')).toContainText('changes');
  expect(await mostMotion(page)).toBe(0);
});

test('AC5 Pause: motion stops and the counts still change', async ({ page, emit, requests }) => {
  const world = createWorld();
  await load(page, world);
  await streaming(requests);
  const moves = world.script();
  await emitMoves(world, emit, moves.slice(0, 10));
  // Motion happens without Pause, so its absence below means something.
  await expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length),
    )
    .toBeGreaterThan(0);
  const pause = page.getByRole('button', { name: 'Pause' });
  await pause.click();
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-mark]')).toHaveCount(0);
  await watchMotion(page);
  await emitMoves(world, emit, moves.slice(10, 30));
  await expectTotals(page, world);
  expect(await mostMotion(page)).toBe(0);
});

for (const theme of ['dark', 'light'] as const) {
  test(`AC6 Flow text contrast in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('rig-ui.theme', t), theme);
    const hq = await load(page, createWorld());
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    // Pressed, opened and filtered states, then the old-numbers notice.
    await ring(page, 'reviewed').click();
    await expect(ring(page, 'reviewed')).toHaveAttribute('aria-pressed', 'true');
    await settled(page);
    await reasonRows(page).first().click();
    await expect(page.locator('.sf-opened li').first()).toBeVisible();
    await page.getByRole('button', { name: 'Pause' }).click();
    hq.down = true;
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByRole('alert').first()).toBeVisible();
    await page.mouse.move(0, 0);
    const { measured, failures } = await lowContrast(page);
    expect(measured).toBeGreaterThan(40);
    expect(failures).toEqual([]);
  });
}

test('AC6 the contrast measure fails on a planted poor pair', async ({ page }) => {
  await load(page, createWorld());
  await page.evaluate(() => {
    const planted = document.createElement('p');
    planted.textContent = 'planted pair';
    planted.style.cssText = 'color: #777; background: #888';
    document.querySelector('.sf-wrap')!.append(planted);
  });
  const { failures } = await lowContrast(page);
  expect(failures).toEqual([expect.stringContaining('planted pair')]);
});

test('AC7 Flow links and buttons are 44px high at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const hq = await load(page, createWorld(), `/flow?dev=${VIEWER}`);
  await reasonRows(page).first().click();
  await expect(page.locator('.sf-opened li').first()).toBeVisible();
  expect(await shortTargets(page)).toEqual([]);
  await page.getByRole('button', { name: 'Show everything' }).click();
  await settled(page);
  await expect(page.getByRole('button', { name: /^Show \d+ more$/ }).first()).toBeVisible();
  hq.down = true;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Retry', exact: true }).first()).toBeVisible();
  expect(await shortTargets(page)).toEqual([]);
});

test('AC8 Flow says an outage on first load, and Retry recovers', async ({ page }) => {
  const world = createWorld();
  const hq = await serve(page, world);
  hq.down = true;
  await open(page, '/flow');
  await expect(page.getByRole('alert')).toContainText('Couldn’t load Flow.');
  await expect(page.locator('.sf-headline')).toHaveCount(0);
  hq.down = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expectTotals(page, world);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('AC8 Flow keeps old numbers marked as old through a later outage', async ({ page }) => {
  const world = createWorld();
  const hq = await load(page, world);
  const stuck = world.flow().totals.stuck;
  hq.down = true;
  world.apply(world.script()[0]!);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toContainText('These numbers are old');
  await expect(page.locator('.sf-headline')).toContainText(`${stuck} tasks are stuck`);
  hq.down = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.sf-headline')).toContainText(`${stuck - 1} tasks are stuck`);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

for (const [name, path] of [
  ['all work', '/flow'],
  ['a person and a repository', '/flow?dev=cy&repo=org%2Fproject-2'],
  ['a workflow', '/flow?workflow=kit-loop+v7'],
] as const) {
  test(`AC9 each reason count for ${name} equals the list its link opens`, async ({ page }) => {
    test.setTimeout(60_000);
    const world = createWorld();
    await load(page, world, path);
    const count = await reasonRows(page).count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await page.goto(path);
      const row = reasonRows(page).nth(i);
      const [, shown] = (await row.textContent())!.match(/ (\d+) tasks? /)!;
      await row.click();
      await page.getByRole('link', { name: 'See all in Tasks' }).click();
      const rows = page.locator('.sf-tasks > li');
      await expect(rows.first()).toBeVisible();
      const more = page.getByRole('button', { name: 'Load more' });
      for (let loaded = await rows.count(); await more.count(); loaded = await rows.count()) {
        await more.click();
        await expect.poll(() => rows.count()).toBeGreaterThan(loaded);
      }
      await expect(rows).toHaveCount(Number(shown));
    }
  });
}

test('AC10 Back undoes a person, then a ring, with the same numbers', async ({ page }) => {
  await load(page, createWorld());
  const numbers = async () => ({
    headline: await page.locator('.sf-headline').textContent(),
    rings: await page
      .locator('.rs-ring')
      .evaluateAll((els) => els.map((el) => el.getAttribute('aria-label'))),
    people: await section(page, 'People').locator('li').allTextContents(),
  });
  const unfiltered = await numbers();

  await ring(page, 'reviewed').click();
  await expect(page).toHaveURL(/state=reviewed/);
  await settled(page);
  const ringed = await numbers();
  expect(ringed.headline).not.toBe(unfiltered.headline);
  await personRows(page).first().click();
  await expect(page).toHaveURL(/dev=/);
  await settled(page);
  expect((await numbers()).headline).not.toBe(ringed.headline);

  await page.goBack();
  await expect(page).not.toHaveURL(/dev=/);
  await expect.poll(numbers).toEqual(ringed);
  await page.goBack();
  await expect(page).toHaveURL(/\/flow$/);
  await expect.poll(numbers).toEqual(unfiltered);
});
