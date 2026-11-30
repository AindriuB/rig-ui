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
