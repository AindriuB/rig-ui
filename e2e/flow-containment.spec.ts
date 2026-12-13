import { openMap } from './support/open-map';
import type { Page } from '@playwright/test';
import { chainWorkflow, kitLoopWorkflow, routeWorkflows } from './support/kit-loop';
import { expect, test } from './support/test';

const cases = [
  { label: 'kit-loop 1600x1400', size: { width: 1600, height: 1400 }, flow: kitLoopWorkflow },
  { label: 'kit-loop 1280x600', size: { width: 1280, height: 600 }, flow: kitLoopWorkflow },
  { label: 'chain(40) 1280x600', size: { width: 1280, height: 600 }, flow: chainWorkflow(40) },
];

async function open(page: Page, c: (typeof cases)[number]) {
  await page.setViewportSize(c.size);
  await routeWorkflows(page, [c.flow]);
  await openMap(page);
  await expect(
    page.getByTestId('panel-flow').getByTestId(`flow-node-${c.flow.states[0]!.name}`),
  ).toBeVisible();
}

type Box = { top: number; bottom: number; left: number; right: number };
const rectOf = (target: string) => `(() => {
  const r = ${target}.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
})()`;
const box = (page: Page, sel: string) =>
  page.evaluate<Box>(rectOf(`document.querySelector('${sel}')`));

for (const c of cases) {
  test(`flow is contained: ${c.label}`, async ({ signedIn: page }) => {
    await open(page, c);
    const doc = await page.evaluate<{ scroll: number; inner: number }>(
      `({ scroll: document.scrollingElement.scrollHeight, inner: innerHeight })`,
    );
    expect(doc.scroll).toBeLessThanOrEqual(doc.inner);

    const canvas = await box(page, '[data-testid="flow-canvas"]');
    const panel = await box(page, '[data-testid="panel-flow"]');
    const dock = await page.evaluate<Box>(
      rectOf(`document.querySelector('[data-testid="panel-flow"]').closest('.dock-panel')`),
    );
    const inside = (a: Box, b: Box) =>
      a.top >= b.top - 0.5 &&
      a.bottom <= b.bottom + 0.5 &&
      a.left >= b.left - 0.5 &&
      a.right <= b.right + 0.5;
    expect(inside(canvas, panel), 'canvas inside panel').toBe(true);
    expect(inside(panel, dock), 'panel inside dock panel').toBe(true);

    const overscroll = await page.evaluate<string>(
      `getComputedStyle(document.querySelector('[data-testid="flow-canvas"]')).overscrollBehaviorY`,
    );
    expect(['contain', 'none']).toContain(overscroll);
  });
}

for (const c of cases.slice(1)) {
  test(`wheel does not chain out of the canvas: ${c.label}`, async ({ signedIn: page }) => {
    await open(page, c);
    const canvas = page.getByTestId('flow-canvas');
    type Probe = { tops: number[]; y: number; own: number; sh: number; ch: number };
    const probe = `(() => {
  const el = document.querySelector('[data-testid="flow-canvas"]');
  const tops = [];
  for (let p = el.parentElement; p; p = p.parentElement) tops.push(p.scrollTop);
  return { tops, y: window.scrollY, own: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight };
})()`;
    const before = await page.evaluate<Probe>(probe);
    expect(before.sh, 'graph taller than canvas').toBeGreaterThan(before.ch);
    const b = (await canvas.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    for (let d = 0; d < before.sh + 2000; d += 400) await page.mouse.wheel(0, 400);
    await page.waitForTimeout(200);
    const after = await page.evaluate<Probe>(probe);
    expect(after.own, 'the canvas scrolled').toBeGreaterThan(0);
    expect(after.y).toBe(0);
    expect(after.tops).toEqual(before.tops);
  });
}
