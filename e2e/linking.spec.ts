import { openMap } from './support/open-map';
import { expect, sampleFeedItem, tasksFixture, test } from './support/test';

const lit = 'lit';
const attr = 'data-focus';

test.beforeEach(async ({ signedIn: page }) => {
  await openMap(page);
});

test('hovering a graph row lights its linked rows in every panel', async ({ signedIn: page }) => {
  const flow = page.getByTestId('panel-flow');
  const explorer = page.getByTestId('panel-explorer');
  const inspector = page.getByTestId('panel-inspector');
  // Another state selected, so the Inspector lists tasks that are not implementing.
  await flow.getByTestId('flow-node-reviewed').click();
  await expect(inspector.locator('.insp-row').first()).toBeVisible();
  await page.mouse.move(0, 0);

  const implementing = tasksFixture.filter((t) => t.state === 'implementing');
  await flow.getByTestId('flow-node-implementing').hover();
  await expect(flow.getByTestId('flow-node-implementing')).toHaveAttribute(attr, lit);
  // merged has no edge to or from implementing.
  await expect(flow.getByTestId('flow-node-merged')).toHaveAttribute(attr, 'dim');

  const here = new Map<string, number>();
  for (const t of implementing) for (const d of t.developers) here.set(d, (here.get(d) ?? 0) + 1);
  expect(here.size).toBeGreaterThan(0);
  for (const [dev, n] of here) {
    const row = explorer
      .locator('button.explorer-row')
      .filter({ has: page.locator('.explorer-label', { hasText: new RegExp(`^${dev}$`) }) });
    await expect(row).toHaveAttribute(attr, lit);
    await expect(row).toContainText(`${n} here`);
  }
  const rows = inspector.locator('.insp-row');
  const total = await rows.count();
  expect(total).toBeGreaterThan(0);
  for (let i = 0; i < total; i++) await expect(rows.nth(i)).toHaveAttribute(attr, 'dim');
});

test('hovering an Explorer developer shows N of M in the graph and dims other rows', async ({
  signedIn: page,
}) => {
  const flow = page.getByTestId('panel-flow');
  const explorer = page.getByTestId('panel-explorer');
  const allStates = [...new Set(tasksFixture.map((t) => t.state))];
  // A developer who holds no task in at least one state, so something must dim.
  const dev = ['ada', 'ben', 'cyd', 'dee'].find((d) =>
    allStates.some((s) => !tasksFixture.some((t) => t.state === s && t.developers.includes(d))),
  )!;
  expect(dev).toBeDefined();
  const mine = tasksFixture.filter((t) => t.developers.includes(dev));
  await explorer
    .locator('button.explorer-row')
    .filter({ has: page.locator('.explorer-label', { hasText: new RegExp(`^${dev}$`) }) })
    .hover();
  const states = [...new Set(tasksFixture.map((t) => t.state))];
  for (const state of states) {
    const n = mine.filter((t) => t.state === state).length;
    const m = tasksFixture.filter((t) => t.state === state).length;
    const node = flow.getByTestId(`flow-node-${state}`);
    if (n === 0) {
      await expect(node).toHaveAttribute(attr, 'dim');
    } else {
      await expect(node).toHaveAttribute(attr, lit);
      await expect(flow.getByTestId(`flow-count-${state}`)).toHaveText(
        new RegExp(`^\\s*${n}\\s+of\\s+${m}\\s*$`),
      );
    }
  }
  expect(states.some((s) => !mine.some((t) => t.state === s))).toBe(true);
});

test('hovering an Events row lights its edge and rows; its control selects the state', async ({
  signedIn: page,
  emit,
}) => {
  const flow = page.getByTestId('panel-flow');
  await expect(flow.getByTestId('flow-node-reviewed')).toBeVisible();
  const task = tasksFixture.find((t) => t.state === 'reviewed')!;
  const base = sampleFeedItem();
  await emit({
    ...base,
    repo: task.repo,
    task: task.id,
    developer: 'ada',
    event: {
      ...base.event,
      kind: 'transition',
      data: { from: 'reviewed', to: 'implementing' },
    } as typeof base.event,
  });
  const control = page.getByTestId(`ev-to-${base.event.id}`);
  await expect(control).toBeVisible();
  const row = control.locator('xpath=ancestor::li');
  await row.hover();
  await expect(flow.getByTestId('flow-edge-reviewed-implementing')).toHaveAttribute(attr, lit);
  await expect(flow.getByTestId('flow-node-reviewed')).toHaveAttribute(attr, lit);
  await expect(flow.getByTestId('flow-node-implementing')).toHaveAttribute(attr, lit);
  await expect(flow.getByTestId('flow-node-merged')).toHaveAttribute(attr, 'dim');

  await control.click();
  await expect(flow.getByTestId('flow-node-implementing')).toHaveAttribute('data-selected', 'true');
  await expect(
    page.getByTestId('panel-inspector').getByRole('heading', { level: 3 }),
  ).toContainText('implementing');
});

test('hovering the fix-loop KPI lights every rework edge and dims the rest', async ({
  signedIn: page,
}) => {
  const flow = page.getByTestId('panel-flow');
  await flow.getByTestId('flow-kpi-fix-loop').hover();
  const rework = flow.locator('[data-testid^="flow-edge-"][data-fix-loop="true"]');
  const normal = flow.locator('[data-testid^="flow-edge-"][data-fix-loop="false"]');
  expect(await rework.count()).toBeGreaterThan(0);
  expect(await normal.count()).toBeGreaterThan(0);
  for (const loc of [rework, normal]) {
    const n = await loc.count();
    const want = loc === rework ? lit : 'dim';
    for (let i = 0; i < n; i++) {
      const el = loc.nth(i);
      if ((await el.getAttribute('data-testid'))!.startsWith('flow-edge-count-')) continue;
      await expect(el).toHaveAttribute(attr, want);
    }
  }
  // The bus edge verified -> implementing is a rework edge too.
  await expect(flow.getByTestId('flow-link-verified-implementing')).toHaveAttribute(attr, lit);
  await expect(flow.getByTestId('flow-link-reviewed-verified')).toHaveCount(0);
  await expect(flow.getByTestId('flow-edge-planned-implementing')).toHaveAttribute(attr, 'dim');
});

test('hovering an Inspector route lights that edge in the graph', async ({ signedIn: page }) => {
  const flow = page.getByTestId('panel-flow');
  await flow.getByTestId('flow-node-implementing').click();
  const route = page.getByTestId('insp-route-planned-implementing');
  await expect(route).toBeVisible();
  await route.hover();
  await expect(flow.getByTestId('flow-edge-planned-implementing')).toHaveAttribute(attr, lit);
  await expect(flow.getByTestId('flow-edge-implementing-reviewed')).toHaveAttribute(attr, 'dim');
});

test('clicking a graph row shows a ring that is neither accent nor the state colour', async ({
  signedIn: page,
}) => {
  const flow = page.getByTestId('panel-flow');
  await flow.getByTestId('flow-node-verified').click();
  const ring = flow.getByTestId('flow-ring-verified');
  await expect(ring).toHaveCSS('opacity', '1');
  const colours = (await page.evaluate(`(() => {
    const resolve = (v) => {
      const p = document.createElement('div');
      p.style.color = v;
      document.body.appendChild(p);
      const c = getComputedStyle(p).color;
      p.remove();
      return c;
    };
    const ring = document.querySelector('[data-testid="flow-ring-verified"]');
    const dot = document.querySelector('[data-testid="flow-node-verified"] .flow-dot');
    return [getComputedStyle(ring).stroke, resolve('var(--accent)'), getComputedStyle(dot).fill];
  })()`)) as string[];
  const [stroke, accent, state] = colours as [string, string, string];
  expect(stroke).not.toBe(accent);
  expect(stroke).not.toBe(state);
  await expect(
    page.getByTestId('panel-inspector').getByRole('heading', { level: 3 }),
  ).toContainText('verified');
});
