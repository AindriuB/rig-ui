import { expect, flowMetricsFixture, test } from './support/test';

test('Metrics shows the fixture throughput and bucket week reaches rig-hq', async ({
  signedIn: page,
  requests,
}) => {
  await page.getByRole('button', { name: 'Metrics' }).first().click();
  const panel = page.getByTestId('panel-metrics');
  await expect(panel.getByTestId('throughput')).toHaveText(
    String(flowMetricsFixture.total.throughput),
  );

  await panel.getByLabel('Bucket').selectOption('week');
  await expect
    .poll(async () =>
      (await requests()).some((r) => r.path === '/v1/metrics/flow' && r.query.bucket === 'week'),
    )
    .toBe(true);
});

test('Metrics shows the cost of the period and follows the window and grouping', async ({
  signedIn: page,
  requests,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole('button', { name: 'Metrics' }).first().click();
  const panel = page.getByTestId('panel-metrics');
  const card = panel.getByTestId('card-Cost');
  await expect(card).toContainText('$2.77 at API prices, agents only');
  await expect(card).toContainText('closed task');
  await expect(panel.getByTestId('cost-table').locator('tbody tr')).toHaveCount(1);
  // A table wider than the panel scrolls in its own box.
  const box = await panel.locator('.metrics-cost-scroll').evaluate((el) => ({
    scrolls: el.scrollWidth > el.clientWidth,
    inside:
      el.getBoundingClientRect().right <=
      el.closest('[data-testid="panel-metrics"]')!.getBoundingClientRect().right,
  }));
  expect(box).toEqual({ scrolls: true, inside: true });

  const costs = async () => (await requests()).filter((r) => r.path === '/v1/metrics/cost');
  await panel.getByRole('button', { name: '7 days' }).click();
  await panel.getByLabel('Cost by').selectOption('repo');
  await expect
    .poll(async () =>
      (await costs()).some(
        ({ query }) =>
          query.group_by === 'repo' &&
          Date.parse(String(query.to)) - Date.parse(String(query.from)) === 7 * 86_400_000,
      ),
    )
    .toBe(true);
});

for (const status of [403, 404]) {
  test('a ' + status + ' for the cost leaves no trace of it', async ({ signedIn: page }) => {
    // Answered inside the page: a real error status logs a console error, which fails the guard.
    await page.addInitScript((status) => {
      const real = window.fetch;
      window.fetch = (input, init) => {
        if (typeof input !== 'string' || !input.includes('/metrics/cost')) return real(input, init);
        document.documentElement.dataset.costRefused = 'yes';
        return Promise.resolve(new Response('{}', { status }));
      };
    }, status);
    await page.reload();
    await page.getByRole('button', { name: 'Metrics' }).first().click();
    const panel = page.getByTestId('panel-metrics');
    await expect(panel.getByTestId('throughput')).toHaveText(
      String(flowMetricsFixture.total.throughput),
    );
    await expect(page.locator('html')).toHaveAttribute('data-cost-refused', 'yes');
    await expect(panel.getByTestId('metrics-cost')).toHaveCount(0);
    await expect(panel.getByText(/API prices|Cost|not priced|no usage/)).toHaveCount(0);
    await expect(panel.getByRole('alert')).toHaveCount(0);
  });
}
