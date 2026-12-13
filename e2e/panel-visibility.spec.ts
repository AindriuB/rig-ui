import { openMap } from './support/open-map';
import type { Page } from '@playwright/test';
import { expect, sampleFeedItem, tasksFixture, test, workflowsFixture } from './support/test';

const states = workflowsFixture[0]!.states.map((s) => s.name);

const nodes = (page: Page) => page.locator('[data-testid^="flow-node-"]');

const openTab = async (page: Page, title: string) => {
  await page.locator('.dv-tab', { hasText: new RegExp(`^${title}`) }).click();
};

const expectFlowHidden = async (page: Page) => {
  for (const state of states) await expect(page.getByTestId(`flow-node-${state}`)).toBeHidden();
  await expect(nodes(page).first()).toBeHidden();
};

test('AC1 switching from Flow to Tasks hides every flow node', async ({ signedIn: page }) => {
  await openMap(page);
  for (const state of states) await expect(page.getByTestId(`flow-node-${state}`)).toBeVisible();
  await openTab(page, 'Tasks');
  await expectFlowHidden(page);
  const rows = nodes(page);
  expect(await rows.count()).toBeGreaterThan(0);
  for (const row of await rows.all()) await expect(row).toHaveCSS('visibility', 'hidden');
});

test('AC2 loading /tasks directly shows no flow node', async ({ signedIn: page }) => {
  await page.goto('/tasks');
  await expect(page.getByTestId('panel-tasks')).toBeVisible();
  await expectFlowHidden(page);
});

for (const tab of ['Metrics', 'Run', 'Reports']) {
  test(`AC2 switching to ${tab} shows no flow node`, async ({ signedIn: page }) => {
    await openMap(page);
    for (const state of states) await expect(page.getByTestId(`flow-node-${state}`)).toBeVisible();
    await openTab(page, tab);
    await expectFlowHidden(page);
  });
}

test('AC3 back on Flow the nodes are visible and hold a transition emitted while hidden', async ({
  signedIn: page,
  emit,
}) => {
  await openMap(page);
  const panel = page.getByTestId('panel-flow');
  const planned = tasksFixture.filter((t) => t.state === 'planned').length;
  const implementing = tasksFixture.filter((t) => t.state === 'implementing').length;
  await expect(panel.getByTestId('flow-node-planned')).toBeVisible();

  await openTab(page, 'Tasks');
  await expectFlowHidden(page);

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

  await openTab(page, 'Flow');
  for (const state of states) await expect(page.getByTestId(`flow-node-${state}`)).toBeVisible();
  await expect(panel.locator('[data-testid="flow-count-implementing"]')).toHaveText(
    String(implementing + 1),
  );
  await expect(panel.locator('[data-testid="flow-count-planned"]')).toHaveText(String(planned - 1));
});
