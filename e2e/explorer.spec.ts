import { expect, test } from './support/test';

test('AC7 clicking a repo then a developer updates the breadcrumb and the URL', async ({
  signedIn: page,
}) => {
  const explorer = page.getByTestId('panel-explorer');
  await explorer.locator('button:has(.explorer-label:text-is("rig-ui"))').click();
  await explorer.locator('button:has(.explorer-label:text-is("cyd"))').click();
  await expect(page.locator('.shell-crumb')).toContainText('rig-ui');
  await expect.poll(() => new URL(page.url()).searchParams.get('repo')).toBe('rig-ui');
  await expect.poll(() => new URL(page.url()).searchParams.get('dev')).toBe('cyd');
});
