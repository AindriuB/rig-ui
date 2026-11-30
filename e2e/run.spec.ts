import {
  FIX_LOOP_REPO,
  FIX_LOOP_TASK_ID,
  expect,
  fixLoopHistoryFixture,
  test,
  sampleFeedItem,
} from './support/test';

test('the run route shows the fix-loop stays and a live transition adds a box', async ({
  signedIn: page,
  emit,
}) => {
  await page.goto(
    `/run/${encodeURIComponent(FIX_LOOP_REPO)}/${encodeURIComponent(FIX_LOOP_TASK_ID)}`,
  );
  const run = page.getByTestId('panel-run');
  const boxes = run.getByTestId('run-box');
  // created + 6 transitions: planned, then six entered states.
  await expect(boxes).toHaveCount(7);
  await expect(
    run.locator('[data-testid="run-connector"][data-dashed="true"]').first(),
  ).toBeVisible();
  await expect(run.locator('[data-current="true"]')).toHaveCount(1);

  const last = fixLoopHistoryFixture[fixLoopHistoryFixture.length - 1]!;
  const item = sampleFeedItem({ repo: FIX_LOOP_REPO, task: FIX_LOOP_TASK_ID, developer: 'ada' });
  item.event = {
    ...item.event,
    kind: 'transition',
    data: { from: 'implementing', to: 'reviewed' },
    actor: 'ada',
    seq: last.event.seq + 1000,
  } as typeof item.event;
  await emit(item);
  await expect(boxes).toHaveCount(8, { timeout: 2000 });
  await expect(run.locator('[data-current="true"]')).toHaveCount(1);
});
