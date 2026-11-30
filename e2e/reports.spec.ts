import { readFile } from 'node:fs/promises';
import { expect, tasksFixture, test } from './support/test';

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
