import { expect, tasksFixture, test } from './support/test';

test('loading a run route shows that task in the inspector with its tracker chip', async ({
  signedIn: page,
}) => {
  const task = tasksFixture.find((t) => t.external?.startsWith('jira:'))!;
  const key = task.external!.slice('jira:'.length);
  await page.goto(`/run/${encodeURIComponent(task.repo)}/${encodeURIComponent(task.id)}`);
  const inspector = page.getByTestId('panel-inspector');
  await expect(inspector.getByRole('heading', { name: task.title })).toBeVisible();
  await expect(inspector.locator('[data-link="tracker"]')).toHaveText(key);
});
