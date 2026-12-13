import { openMap } from './support/open-map';
import { expect, sampleFeedItem, tasksFixture, test, workflowsFixture } from './support/test';

const states = workflowsFixture[0]!.states.map((s) => s.name);
const count = (state: string) => {
  return `[data-testid="flow-count-${state}"]`;
};

test.beforeEach(async ({ signedIn: page }) => {
  await openMap(page);
});

test('the flow panel shows every fixture state', async ({ signedIn: page }) => {
  const panel = page.getByTestId('panel-flow');
  for (const state of states) {
    await expect(panel.getByTestId(`flow-node-${state}`)).toBeVisible();
    const expected = tasksFixture.filter((t) => t.state === state).length;
    await expect(panel.locator(count(state))).toHaveText(String(expected));
  }
});

test('a planned to implementing transition moves the counts within 2 seconds', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  const task = tasksFixture.find((t) => t.state === 'planned')!;
  const planned = tasksFixture.filter((t) => t.state === 'planned').length;
  const implementing = tasksFixture.filter((t) => t.state === 'implementing').length;
  await expect(panel.locator(count('planned'))).toHaveText(String(planned));
  await expect(panel.locator(count('implementing'))).toHaveText(String(implementing));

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

  await expect(panel.locator(count('implementing'))).toHaveText(String(implementing + 1), {
    timeout: 2000,
  });
  await expect(panel.locator(count('planned'))).toHaveText(String(planned - 1), { timeout: 2000 });
});

test('a token emitted after the first seconds still travels its edge', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  await expect(panel.getByTestId('flow-node-planned')).toBeVisible();
  // Past the svg timeline's first 1.2 s: a begin-less animateMotion would never move.
  await page.waitForTimeout(2500);
  const task = tasksFixture.find((t) => t.state === 'planned')!;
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
  const token = panel.getByTestId('flow-token').last();
  await expect(token).toBeAttached();
  // Sample inside the page so Playwright round-trips do not eat the 1200 ms token life.
  const dist = await token.locator('circle').evaluate(async (c) => {
    const at = () => {
      const r = c.getBoundingClientRect();
      return [r.x, r.y] as const;
    };
    const first = at();
    await new Promise((r) => setTimeout(r, 250));
    const second = at();
    return Math.hypot(second[0] - first[0], second[1] - first[1]);
  });
  expect(dist).toBeGreaterThan(1);
});

test('hovering a row dims the rest of the graph and leaving restores it', async ({
  signedIn: page,
}) => {
  const panel = page.getByTestId('panel-flow');
  const reviewed = panel.getByTestId('flow-node-reviewed');
  const merged = panel.getByTestId('flow-node-merged');
  await expect(merged).not.toHaveAttribute('data-focus', /.+/);
  await reviewed.hover();
  await expect(reviewed).toHaveAttribute('data-focus', 'lit');
  await expect(merged).toHaveAttribute('data-focus', 'dim');
  await expect(merged).toHaveCSS('opacity', /^0\.1\d*$/);
  await expect(reviewed).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await expect(merged).not.toHaveAttribute('data-focus', /.+/);
});

test('the selected row has a ring in the foreground colour', async ({ signedIn: page }) => {
  const panel = page.getByTestId('panel-flow');
  await panel.getByTestId('flow-node-verified').click();
  const ring = panel.getByTestId('flow-ring-verified');
  await expect(ring).toHaveCSS('opacity', '1');
  const [stroke, fg] = (await page.evaluate(`(() => {
    const el = document.querySelector('[data-testid="flow-ring-verified"]');
    const probe = document.createElement('div');
    probe.style.color = 'var(--fg)';
    document.body.appendChild(probe);
    const fg = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(el).stroke, fg];
  })()`)) as string[];
  expect(stroke).toBe(fg);
  await expect(panel.getByTestId('flow-ring-planned')).toHaveCSS('opacity', '0');
});
