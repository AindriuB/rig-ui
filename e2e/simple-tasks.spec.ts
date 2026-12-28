import type { Page } from '@playwright/test';
import { createWorld, fits, lowContrast, open, serve, shortTargets } from './support/flow-data';
import { expect, test } from './support/test';

const FILTERED = '/tasks?view=list&repo=org%2Fproject-0&status=stuck&reason=human_action%3Amerge';
const rows = (page: Page) => page.locator('.sf-tasks > li');

/** The rows and the filter choices, which arrive in separate answers. */
async function loaded(page: Page) {
  await expect(rows(page).first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Waiting on' })).toBeVisible();
}

async function load(page: Page, path = '/tasks?view=list') {
  const hq = await serve(page, createWorld());
  await open(page, path);
  await loaded(page);
  return hq;
}

test('AC3 Tasks at 320px with filters set does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await load(page, FILTERED);
  await expect(page.locator('.sf-chip')).toHaveCount(1);
  expect(await fits(page)).toBe(true);
  // Unfiltered shows every reason, person and the unbroken title.
  await load(page);
  await expect(rows(page).first()).toContainText('unbroken_identifier_');
  expect(await fits(page)).toBe(true);
});

for (const theme of ['dark', 'light'] as const) {
  test(`AC6 Tasks text contrast in the ${theme} theme`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('rig-ui.theme', t), theme);
    const hq = await load(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('checkbox', { name: 'Stuck' }).check();
    await page.getByRole('checkbox', { name: 'Yours' }).check();
    await expect(page.locator('[aria-busy="false"] .sf-tasks > li')).toHaveCount(40);
    hq.down = true;
    await page.getByRole('button', { name: 'Load more' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await page.mouse.move(0, 0);
    const { measured, failures } = await lowContrast(page);
    expect(measured).toBeGreaterThan(100);
    expect(failures).toEqual([]);

    // Every other state colour and status word.
    hq.down = false;
    const states = ['planned', 'implementing', 'changes', 'reviewed', 'verified', 'merged'];
    for (const state of states) {
      await page.goto(`/tasks?view=list&state=${state}`);
      await expect(rows(page).first()).toBeVisible();
      expect((await lowContrast(page)).failures).toEqual([]);
    }
  });
}

test('AC7 Tasks links and buttons are 44px high at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const hq = await load(page);
  expect(await shortTargets(page)).toEqual([]);
  await page.goto(FILTERED);
  await expect(page.locator('.sf-chip')).toHaveCount(1);
  await loaded(page);
  hq.down = true;
  await page.getByRole('checkbox', { name: 'Yours' }).check();
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  expect(await shortTargets(page)).toEqual([]);
});

test('AC8 Tasks says an outage on first load, and Retry recovers', async ({ page }) => {
  const hq = await serve(page, createWorld());
  hq.down = true;
  await open(page, '/tasks?view=list');
  await expect(page.getByRole('alert')).toContainText('Couldn’t load tasks.');
  await expect(page.getByText('No task matches.')).toHaveCount(0);
  hq.down = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(rows(page)).toHaveCount(40);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('AC8 Tasks keeps the old list marked as old through a later outage', async ({ page }) => {
  // The list has no refresh control until its statuses are 90 s old.
  await page.clock.install();
  const hq = await load(page);
  hq.down = true;
  await page.clock.fastForward('01:31');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toContainText('This list is old');
  await expect(rows(page)).toHaveCount(40);
  hq.down = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(40);
});
