import { chromium, type Page } from '@playwright/test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, taskDetailFixture as base } from './support/test';

async function walkthrough(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const start = Date.now();
  const iso = (offset: number) => new Date(start + offset).toISOString();
  const sha = 'a'.repeat(40);
  const tasks = Array.from({ length: 600 }, (_, i) => ({
    ...base,
    repo: 'org/project-' + (i % 5),
    workflow: { name: 'delivery', version: (i % 2) + 1 },
    developers: [i % 3 === 0 ? 'Sam' : 'Ada'],
    id: 'T' + i,
    short: 't-' + i,
    title: 'Change ' + i,
    openBlocking: 0,
    openFindings: 0,
    state: 'review',
  }));
  const request = {
    v: 1,
    state: 'review',
    status: 'waiting',
    waitingOn: 'Sam',
    waitingOnViewer: false,
    reason: 'Review requested',
    waitingSince: iso(-7200000),
    reviewRevision: sha,
    checks: [{ stage: 'Tests', status: 'pass', evalId: 'result' }],
    freshness: 'stale',
    head: 'b'.repeat(40),
    headObservedAt: iso(-500),
    headExpiresAt: iso(89500),
  };
  const check = {
    state: 'review',
    who: 'agent',
    action: 'review',
    expiresAt: iso(90000),
    partial: false,
    blockers: [{ to: 'approved', reason: 'Missing code review', next: 'Run code-review' }],
  };
  const target = {
    ...tasks[1]!,
    title: 'Verify new checkout',
    attention: request,
    guidance: check,
  };
  const tasksInOrder = [
    target,
    ...tasks.filter((t) => t.id !== target.id).map((t) => ({ ...t, guidance: check })),
  ];
  const groups = [1, 2].map((version) => ({
    name: 'delivery',
    version,
    all: 300,
    attention: 300,
    mine: 0,
    blocked: 300,
    blocking: 0,
    unknown: 0,
    oldest: version === 2 ? request.waitingSince : null,
  }));
  let resolved = false;
  const reads: string[] = [];
  await page.route('**/api/v1/overview?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get('cursor') || 0);
    const limit = Number(params.get('limit'));
    reads.push('page ' + offset);
    const items = resolved ? tasksInOrder.slice(1) : tasksInOrder;
    return route.fulfill({
      json: {
        asOf: iso(0),
        revision: resolved ? '2' : '1',
        groups: resolved
          ? [groups[0], { ...groups[1], attention: 299, blocked: 299, oldest: null }]
          : groups,
        items: items.slice(offset, offset + limit),
        next: offset + limit < items.length ? String(offset + limit) : null,
      },
    });
  });
  await page.route('**/api/v1/tasks/T1?*', (route) =>
    route.fulfill({
      json: resolved
        ? { ...target, attention: undefined, guidance: { ...check, blockers: [] } }
        : target,
    }),
  );
  await page.route('**/api/v1/tasks/T1/events?*', (route) => {
    reads.push('history');
    return route.fulfill({
      json: {
        next: null,
        items: [
          {
            v: 1,
            id: 'event',
            kind: 'eval',
            time: iso(-7600000),
            seq: 1,
            actor: 'tester',
            data: {
              id: 'result',
              stage: 'Tests',
              sha,
              verdict: 'pass',
              evidence: ['reports/checkout.txt'],
            },
          },
          {
            v: 1,
            id: 'note',
            kind: 'note',
            time: iso(-1000),
            seq: 2,
            actor: 'Sam',
            data: { text: 'Any news?' },
          },
        ],
      },
    });
  });
  await page.goto('/overview?team=pilot');
  const rows = page.locator('.queue-list a');
  await expect(rows).toHaveCount(40);
  expect(reads).toEqual(['page 0']);
  await expect(page.getByText('40 of 600 tasks')).toBeVisible();
  await expect(page.getByText('Waiting on Sam', { exact: true })).toHaveCount(1);
  const fits = () =>
    page
      .locator('main')
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      );
  expect(await fits()).toBe(true);
  const tabTo = async (locator: ReturnType<Page['locator']>) => {
    for (let i = 0; i < 30; i++) {
      if (await locator.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    await expect(locator).toBeFocused();
  };
  await tabTo(rows.first());
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: target.title })).toBeFocused();
  await expect(page.locator('.queue-summary').getByText(/Waiting for 2h/)).toBeVisible();
  await expect(
    page.locator('.queue-summary').getByText('Run code-review', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.queue-summary').getByText(/Branch changed/)).toBeVisible();
  const evidence = page.getByRole('button', { name: 'View Tests result' });
  await expect(evidence).toBeVisible();
  await tabTo(evidence);
  await page.keyboard.press('Enter');
  await expect(
    page.locator('.queue-findings li').filter({ hasText: 'reports/checkout.txt' }),
  ).toBeFocused();
  expect(await fits()).toBe(true);
  expect(
    await page.evaluate(
      () => document.getAnimations().filter((a) => a.playState === 'running').length,
    ),
  ).toBe(0);
  resolved = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText(/No longer needs attention/)).toBeVisible();
  await expect(page.getByRole('heading', { name: target.title })).toBeVisible();
  await page.goBack();
  await expect(rows.first()).toBeFocused();
  const show = page.getByRole('button', { name: 'Show updates' });
  await expect(show).toBeVisible();
  for (let i = 0; i < 20 && !(await show.evaluate((el) => el === document.activeElement)); i++)
    await page.keyboard.press('Shift+Tab');
  await expect(show).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(rows.first()).toContainText('Change 0');
  await expect(rows.first()).toBeFocused();
  await expect(page).toHaveURL(/team=pilot/);
}
test('keyboard and reduced motion across 600 tasks at 320px', async ({ signedIn: page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await walkthrough(page);
});

test('400% desktop page zoom from 1280px', async ({ baseURL }) => {
  const executablePath = process.env.E2E_ZOOM_CHROME;
  test.skip(
    !executablePath,
    'Supply a full Chrome for Testing executable to exercise browser zoom',
  );
  const dir = await mkdtemp(join(tmpdir(), 'rig-zoom-test-'));
  try {
    await mkdir(join(dir, 'Default'));
    await writeFile(
      join(dir, 'Default', 'Preferences'),
      JSON.stringify({ partition: { default_zoom_level: { x: Math.log(4) / Math.log(1.2) } } }),
    );
    const context = await chromium.launchPersistentContext(dir, {
      baseURL,
      executablePath,
      viewport: null,
      headless: true,
      args: ['--window-size=1280,900', '--force-device-scale-factor=1'],
    });
    try {
      const page = context.pages()[0]!;
      await page.goto('/auth/login?returnTo=/');
      await page.waitForURL((u) => u.pathname === '/');
      expect(await page.evaluate(() => [outerWidth, innerWidth, devicePixelRatio])).toEqual([
        1280, 320, 4,
      ]);
      await walkthrough(page);
    } finally {
      await context.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('zero confirmed matches keeps missing coverage and active filters visible', async ({
  signedIn: page,
}) => {
  const group = {
    name: 'kit',
    version: 6,
    all: 1,
    unknown: 1,
    attention: 0,
    mine: 0,
    blocked: 0,
    blocking: 0,
    oldest: null,
  };
  await page.route('**/api/v1/overview?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    return r.fulfill({
      json: {
        asOf: new Date().toISOString(),
        revision: 'one',
        groups: q.get('repo') === 'missing' ? [] : [group],
        items: q.get('queue') === 'unknown' ? [base] : [],
        next: null,
      },
    });
  });
  await page.goto('/overview?repo=pilot');
  await expect(page.getByText(/No confirmed matches/)).toBeVisible();
  await page.getByRole('link', { name: 'Review 1 unassessed task' }).click();
  await expect(page).toHaveURL(/repo=pilot&queue=unknown/);
  await expect(page.locator('.queue-list a')).toHaveCount(1);
  await page.goto('/overview?repo=missing');
  await expect(page.getByText('No visible tasks in this scope.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Clear filters' })).toHaveAttribute(
    'href',
    '/overview',
  );
});
