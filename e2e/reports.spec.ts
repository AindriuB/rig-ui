import { readFile } from 'node:fs/promises';
import { expect, tasksFixture, test, workflowsFixture } from './support/test';

test('AC7 a saved view is applied from the explorer and its Tasks export holds only its repo', async ({
  signedIn: page,
}) => {
  const explorer = page.getByTestId('panel-explorer');
  await explorer.locator('button:has(.explorer-label:text-is("rig-ui"))').click();

  await explorer.getByRole('button', { name: 'Save current view' }).click();
  await explorer.getByLabel('View name').fill('Mine');
  await explorer.getByRole('button', { name: 'Save', exact: true }).click();

  await explorer.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.shell-crumb')).not.toContainText('rig-ui');

  await explorer.locator('button:has(.explorer-label:text-is("Mine"))').click();
  await expect(page.locator('.shell-crumb')).toContainText('rig-ui');

  await page.getByRole('button', { name: 'Tasks' }).first().click();
  const panel = page.getByTestId('panel-tasks');
  const want = tasksFixture.filter((t) => t.repo === 'rig-ui');
  await expect(panel.locator('tbody tr')).toHaveCount(want.length);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^rig-ui-tasks-/);
  const text = await readFile((await download.path())!, 'utf8');
  const lines = text.split('\r\n');
  expect(lines).toHaveLength(want.length + 1);
  for (const line of lines.slice(1)) expect(line.startsWith('rig-ui,')).toBe(true);
});

test('saved views switch the inspector scope and a workflow-only filter can be cleared before export', async ({
  signedIn: page,
}) => {
  const versions = [1, 2];
  const items = versions.map((version) => ({
    ...tasksFixture[0]!,
    repo: 'rig-ui',
    state: 'implementing',
    id: 't-' + version,
    title: 'Version ' + version,
    workflow: { name: 'default', version },
  }));
  await page.route('**/api/v1/tasks?*', (r) => r.fulfill({ json: { items, next: null } }));
  await page.route('**/api/v1/workflows*', (r) =>
    r.fulfill({
      json: { items: versions.map((version) => ({ ...workflowsFixture[0], version })) },
    }),
  );
  await page.goto('/dashboard?workflow=default+v2');
  const explorer = page.getByTestId('panel-explorer');
  await explorer.getByRole('button', { name: 'Save current view' }).click();
  await explorer.getByLabel('View name').fill('Second');
  await explorer.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel('Workflow', { exact: true }).selectOption('default v1');
  await page.getByTestId('flow-node-implementing').press('Enter');
  const inspector = page.getByTestId('panel-inspector');
  await expect(inspector).toContainText('Version 1');
  await explorer.locator('button:has(.explorer-label:text-is("Second"))').click();
  await expect(inspector).toContainText('Click a state or a task');
  await page.getByRole('button', { name: 'Tasks' }).first().click();
  const panel = page.getByTestId('panel-tasks');
  await expect(panel.locator('.tasks-bar')).toContainText('default v2');
  const csv = async () => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      panel.getByRole('button', { name: 'Export CSV' }).click(),
    ]);
    return readFile(await download.path(), 'utf8');
  };
  const filtered = await csv();
  expect(filtered).toContain('default v2');
  expect(filtered).not.toContain('default v1');
  await explorer.getByRole('button', { name: 'Clear filters' }).click();
  await expect(panel.locator('tbody tr')).toHaveCount(2);
  await expect(page).not.toHaveURL(/workflow=/);
  const all = await csv();
  expect(all).toContain('default v1');
  expect(all).toContain('default v2');
});
