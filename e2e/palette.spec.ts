import { expect, tasksFixture, test } from './support/test';

test('The palette shortcut, a ticket key and Enter open that task in the Run panel', async ({
  signedIn: page,
}) => {
  const task = tasksFixture.find((t) => t.external)!;
  const ticket = task.external!.split(':')[1]!;
  await expect(page.getByRole('button', { name: /go to/i })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+K');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('combobox').fill(ticket);
  await expect(page.getByRole('option').first()).toContainText(ticket);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  const tab = page.getByRole('tab', { name: `Run · ${task.repo}/${task.id}` });
  await expect(tab).toBeVisible();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
});
