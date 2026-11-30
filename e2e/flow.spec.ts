import { expect, sampleFeedItem, tasksFixture, test, workflowsFixture } from './support/test';

const states = workflowsFixture[0]!.states.map((s) => s.name);
const count = (state: string) => {
  return `[data-testid="flow-count-${state}"]`;
};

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
