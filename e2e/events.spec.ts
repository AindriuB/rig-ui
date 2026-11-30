import { expect, sampleFeedItem, test } from './support/test';

test('AC8 an emitted transition appears in the Events tab and opens its run', async ({
  signedIn: page,
  emit,
}) => {
  const item = sampleFeedItem();
  const to = `e2e-${Date.now()}`;
  item.event = { ...item.event, kind: 'transition', data: { from: 'planned', to } };
  const key = `${item.repo}/${item.task}`;
  const events = page.getByTestId('panel-events');
  await expect(events).toBeVisible();

  await emit(item);
  const row = events.getByRole('button', { name: new RegExp(`planned → ${to}`) });
  await expect(row).toBeVisible({ timeout: 2000 });

  await row.click();
  await expect(page.locator('.dv-tab.dv-active-tab', { hasText: `Run · ${key}` })).toBeVisible();
});
