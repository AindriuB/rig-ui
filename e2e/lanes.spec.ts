import { expect, sampleFeedItem, tasksFixture, test } from './support/test';

const owner = (t: (typeof tasksFixture)[number]) => t.developers.at(-1)!;

test('AC7 By developer shows one lane per owner and a transition moves a chip', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  await panel.getByRole('button', { name: 'By developer' }).click();

  const owners = [...new Set(tasksFixture.map(owner))].sort();
  await expect(panel.getByTestId(/^lane-[^-]+$/)).toHaveCount(owners.length);
  for (const o of owners) await expect(panel.getByTestId(`lane-${o}`)).toBeVisible();

  const task = tasksFixture.find((t) => t.state === 'planned')!;
  const chip = `lane-chip-${task.repo}/${task.id}`;
  await expect(panel.getByTestId(`lane-${owner(task)}-planned`).getByTestId(chip)).toBeVisible();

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

  await expect(panel.getByTestId('lane-ada-implementing').getByTestId(chip)).toBeVisible({
    timeout: 2000,
  });
});
