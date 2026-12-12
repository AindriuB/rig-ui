import type { Page } from '@playwright/test';

export async function openMap(page: Page) {
  await page.getByTestId('panel-flow').getByRole('button', { name: 'Map', exact: true }).click();
}
