import { openMap } from './support/open-map';
import type { Page } from '@playwright/test';
import { kitLoopDeclaredWorkflow, routeWorkflows } from './support/kit-loop';
import { expect, test } from './support/test';

const open = async (page: Page) => {
  await routeWorkflows(page, [kitLoopDeclaredWorkflow]);
  await openMap(page);
  await expect(page.getByTestId('flow-node-planned')).toBeVisible();
};

test('the declared initial is the only start row and heads the order', async ({
  signedIn: page,
}) => {
  await open(page);
  await expect(page.getByTestId('flow-node-planned')).toContainText('start');
  const starts = await page
    .locator('[data-testid^="flow-node-"]')
    .evaluateAll((els) =>
      els
        .filter((e) => /start/.test(e.textContent ?? ''))
        .map((e) => e.getAttribute('data-testid')),
    );
  expect(starts).toEqual(['flow-node-planned']);
  const ys: number[] = [];
  for (const s of ['planned', 'implementing', 'reviewed', 'verified']) {
    ys.push((await page.getByTestId(`flow-node-${s}`).locator('.flow-bar').boundingBox())!.y);
  }
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
});

test('a * edge draws one stopped stub and no implementing-stopped edge', async ({
  signedIn: page,
}) => {
  await open(page);
  await expect(page.getByTestId('flow-stub-stopped')).toHaveCount(1);
  await expect(page.getByTestId('flow-stub-stopped')).toHaveAttribute('data-count', '1');
  await expect(page.locator('[data-testid$="implementing-stopped"]')).toHaveCount(0);
});

test('declared but unused edges and states render with count 0', async ({ signedIn: page }) => {
  await open(page);
  await expect(page.getByTestId('flow-link-implementing-changes')).toHaveAttribute(
    'data-count',
    '0',
  );
  await expect(page.getByTestId('flow-count-parked')).toHaveText('0');
  await expect(page.getByTestId('flow-node-parked')).not.toContainText('longest');
});

test('state list shows wildcard destinations even without a direct edge', async ({
  signedIn: page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'State list' }).click();
  const list = page.getByRole('dialog', { name: 'Workflow state list' });
  const parked = list.locator('details').filter({ hasText: 'parked' });
  await parked.locator('summary').click();
  await expect(parked.getByText('To · stopped')).toBeVisible();
  await parked.getByRole('button', { name: 'Select parked' }).click();
  const inspector = page.getByTestId('panel-inspector');
  await expect(inspector.getByText('to stopped')).toBeVisible();
  await expect(inspector).not.toContainText(/Tasks start here|end of the flow/);
});
