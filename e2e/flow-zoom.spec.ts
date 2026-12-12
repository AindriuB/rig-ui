/// <reference lib="dom" />
import { openMap } from './support/open-map';
import type { Page } from '@playwright/test';
import { kitLoopWorkflow, routeWorkflows } from './support/kit-loop';
import { expect, sampleFeedItem, tasksFixture, test } from './support/test';

const canvas = (page: Page) => page.getByTestId('flow-canvas');
const attr = async (page: Page, a: string) => Number(await canvas(page).getAttribute(a));
const kitLoop = async (page: Page, width = 1280, height = 800) => {
  await page.setViewportSize({ width, height });
  await routeWorkflows(page, [kitLoopWorkflow]);
  await openMap(page);
  await expect(page.getByTestId('flow-node-intake')).toBeVisible();
};
const zoomTo = async (page: Page, scale: number) => {
  const level = page.getByTestId('flow-zoom-level');
  for (let i = 0; i < 12 && (await attr(page, 'data-scale')) !== scale; i++) {
    await page
      .getByTestId((await attr(page, 'data-scale')) < scale ? 'flow-zoom-in' : 'flow-zoom-out')
      .click();
  }
  await expect(level).toHaveText(`${Math.round(scale * 100)}%`);
};
const scrolls = (page: Page) =>
  canvas(page).evaluate((el) => {
    const out: number[] = [el.scrollLeft, el.scrollTop, window.scrollY];
    for (let n = el.parentElement; n; n = n.parentElement) out.push(n.scrollTop);
    return out;
  });

test('AC2 AC3 steps, limits, 100% and Fit', async ({ signedIn: page }) => {
  await kitLoop(page);
  const fitted = [await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')];
  await expect(canvas(page)).toHaveAttribute('data-zoom', 'auto');
  await page.getByTestId('flow-zoom-in').click();
  await expect(canvas(page)).toHaveAttribute('data-zoom', 'manual');
  expect(await attr(page, 'data-scale')).toBeCloseTo(fitted[0]! * 1.25, 5);
  expect(await attr(page, 'data-row-pitch')).toBe(fitted[1]);
  await page.getByTestId('flow-zoom-reset').click();
  expect(await attr(page, 'data-scale')).toBe(1);
  await zoomTo(page, 2);
  await expect(page.getByTestId('flow-zoom-in')).toBeDisabled();
  await zoomTo(page, 0.5);
  await expect(page.getByTestId('flow-zoom-out')).toBeDisabled();
  await page.getByTestId('flow-zoom-fit').click();
  await expect(canvas(page)).toHaveAttribute('data-zoom', 'auto');
  expect(await attr(page, 'data-scale')).toBe(fitted[0]);
  expect(await attr(page, 'data-row-pitch')).toBe(fitted[1]);
});

test('AC3 AC4 a resize re-fits in auto and leaves a manual zoom alone', async ({
  signedIn: page,
}) => {
  await kitLoop(page, 1600, 1400);
  const before = [await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')].join();
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect
    .poll(async () => [await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')].join())
    .not.toBe(before);
  await page.getByTestId('flow-zoom-reset').click();
  const manual = [await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')].join();
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForTimeout(300);
  expect([await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')].join()).toBe(manual);
  await page.getByTestId('flow-zoom-fit').click();
  const refit = [await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')].join();
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect
    .poll(async () => [await attr(page, 'data-scale'), await attr(page, 'data-row-pitch')].join())
    .not.toBe(refit);
});

test('AC5 ctrl+wheel zooms about the cursor and not the page', async ({ signedIn: page }) => {
  await kitLoop(page);
  await page.getByTestId('flow-zoom-reset').click();
  const row = page.getByTestId('flow-node-planned');
  const b = (await row.boundingBox())!;
  const x = b.x + 220;
  const y = b.y + b.height / 2;
  const probe = () =>
    page.evaluate(
      ([px, py]) => {
        const svg = document.querySelector('.flow-svg') as unknown as SVGSVGElement;
        const m = svg.getScreenCTM()!.inverse();
        const pt = new DOMPoint(px, py).matrixTransform(m);
        return { x: pt.x, y: pt.y };
      },
      [x, y] as const,
    );
  const before = await probe();
  const s0 = await attr(page, 'data-scale');
  await page.mouse.move(x, y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(() => attr(page, 'data-scale')).toBeGreaterThan(s0);
  const after = await page.evaluate(
    ([gx, gy]) => {
      const svg = document.querySelector('.flow-svg') as unknown as SVGSVGElement;
      const p = new DOMPoint(gx, gy).matrixTransform(svg.getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    [before.x, before.y] as const,
  );
  expect(Math.abs(after.x - x)).toBeLessThanOrEqual(4);
  expect(Math.abs(after.y - y)).toBeLessThanOrEqual(4);
  expect(await page.evaluate(() => [window.visualViewport!.scale, window.scrollY])).toEqual([1, 0]);
});

test('AC6 a plain wheel over the zoomed canvas scrolls only the canvas', async ({
  signedIn: page,
}) => {
  await kitLoop(page);
  await zoomTo(page, 2);
  const before = await scrolls(page);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await scrolls(page))[1]).toBeGreaterThan(before[1]!);
  const after = await scrolls(page);
  expect(after.slice(2)).toEqual(before.slice(2));
  expect(after[2]).toBe(0);
});

test('AC1 the zoom cluster stays put while the zoomed canvas scrolls on both axes', async ({
  signedIn: page,
}) => {
  await kitLoop(page);
  await zoomTo(page, 2);
  const zoom = page.getByTestId('flow-zoom');
  const box = () => zoom.boundingBox();
  const before = (await box())!;
  const range = await canvas(page).evaluate((el) => [
    el.scrollWidth - el.clientWidth,
    el.scrollHeight - el.clientHeight,
  ]);
  expect(range[0]!).toBeGreaterThan(50);
  expect(range[1]!).toBeGreaterThan(50);
  await canvas(page).evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight));
  await expect.poll(async () => (await scrolls(page)).slice(0, 2)).toEqual(range);
  expect(await box()).toEqual(before);
});

test('AC7 a click still selects when zoomed, and a fitting graph is not grabbable', async ({
  signedIn: page,
}) => {
  await kitLoop(page, 1600, 1400);
  await expect(canvas(page)).not.toHaveAttribute('data-pan', /.*/);
  expect(await canvas(page).evaluate((el) => getComputedStyle(el).cursor)).not.toBe('grab');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByTestId('flow-zoom-reset').click();
  await expect(canvas(page)).toHaveAttribute('data-pan', 'ready');
  expect(await canvas(page).evaluate((el) => getComputedStyle(el).cursor)).toBe('grab');
  const row = page.getByTestId('flow-node-intake');
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  await page.mouse.click(b.x + 100, b.y + b.height / 2);
  await expect(row).toHaveAttribute('data-selected', 'true');
});

test('AC7 a 200px drag moves the scroll by about 200px and selects nothing', async ({
  signedIn: page,
}) => {
  await kitLoop(page);
  await zoomTo(page, 2);
  const range = await canvas(page).evaluate((el) => {
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    return [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight];
  });
  expect(range[1]!).toBeGreaterThan(450);
  const [sl, st] = await canvas(page).evaluate((el) => [el.scrollLeft, el.scrollTop]);
  const box = (await canvas(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + 5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y + 100, { steps: 5 });
  await page.mouse.move(x - 200, y + 200, { steps: 5 });
  await page.mouse.up();
  const [sl2, st2] = await canvas(page).evaluate((el) => [el.scrollLeft, el.scrollTop]);
  expect(Math.abs(st! - st2! - 200)).toBeLessThanOrEqual(10);
  if (range[0]! > 450) expect(Math.abs(sl2! - sl! - 200)).toBeLessThanOrEqual(10);
  await expect(page.locator('[data-selected="true"]')).toHaveCount(0);
});

test('AC8 controls take Tab, Enter and Space; the canvas takes + - 0', async ({
  signedIn: page,
}) => {
  await kitLoop(page);
  await page.getByTestId('flow-zoom-fit').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('flow-zoom-out')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(canvas(page)).toHaveAttribute('data-zoom', 'manual');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('flow-zoom-in')).toBeFocused();
  const s = await attr(page, 'data-scale');
  await page.keyboard.press('Space');
  expect(await attr(page, 'data-scale')).toBeCloseTo(s * 1.25, 5);
  await canvas(page).focus();
  await page.keyboard.press('0');
  expect(await attr(page, 'data-scale')).toBe(1);
  await page.keyboard.press('-');
  expect(await attr(page, 'data-scale')).toBeCloseTo(0.8, 5);
  await page.keyboard.press('=');
  expect(await attr(page, 'data-scale')).toBeCloseTo(1, 5);
  const top = (await scrolls(page))[1]!;
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await scrolls(page))[1]).toBeGreaterThan(top);
});

for (const scale of [2, 0.5]) {
  test(`AC9 at scale ${scale} tokens, counts, tooltip and legend hold`, async ({
    signedIn: page,
    emit,
  }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await openMap(page);
    await expect(page.getByTestId('flow-node-planned')).toBeVisible();
    await zoomTo(page, scale);
    const task = tasksFixture.find((t) => t.state === 'planned')!;
    const implementing = tasksFixture.filter((t) => t.state === 'implementing').length;
    const base = sampleFeedItem();
    await emit({
      ...base,
      repo: task.repo,
      task: task.id,
      developer: 'ada',
      event: {
        ...base.event,
        kind: 'transition',
        data: { from: 'planned', to: 'implementing' },
      } as typeof base.event,
    });
    const token = page.getByTestId('flow-token').first();
    await expect(token).toBeAttached();
    const path = await token.locator('animateMotion').getAttribute('path');
    expect(path).toBeTruthy();
    const edge = await page.getByTestId('flow-edge-planned-implementing').getAttribute('d');
    expect(path).toBe(edge);
    await expect(page.getByTestId('flow-count-implementing')).toHaveText(String(implementing + 1), {
      timeout: 2000,
    });
    await expect(token).toHaveCount(0, { timeout: 4000 });
    const row = page.getByTestId('flow-node-implementing');
    await row.scrollIntoViewIfNeeded();
    const b = (await row.boundingBox())!;
    const left = (await canvas(page).boundingBox())!.x;
    const x = Math.max(b.x, left) + 120;
    const y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    const tip = page.getByTestId('flow-tip');
    await expect(tip).toBeVisible();
    const t = (await tip.boundingBox())!;
    expect(Math.abs(t.x - x)).toBeLessThanOrEqual(40);
    expect(Math.abs(t.y - y)).toBeLessThanOrEqual(40);
    expect(await tip.evaluate((el) => getComputedStyle(el).fontSize)).toBe('12.5px');
    expect(
      await page.getByTestId('flow-legend').evaluate((el) => getComputedStyle(el).fontSize),
    ).toBe('12px');
  });
}
