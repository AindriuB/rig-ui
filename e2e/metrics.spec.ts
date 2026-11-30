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
