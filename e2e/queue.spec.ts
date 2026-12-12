import { test, expect, taskDetailFixture, workflowsFixture } from './support/test';

for (const width of [320, 1280]) {
  test('queue to findings and back at ' + width, async ({ signedIn: page }) => {
    await page.setViewportSize({ width, height: 700 });
    const task = {
      ...taskDetailFixture,
      openBlocking: 2,
      openFindings: 2,
      findings: [
        { summary: 'Missing regression test', status: 'open' },
        { summary: 'Handle empty imports', status: 'open' },
      ],
    };
    await page.route('**/api/v1/tasks?*', (route) =>
      route.fulfill({ json: { items: [task], next: null } }),
    );
    await page.route('**/api/v1/tasks/' + task.id + '?*', (route) => route.fulfill({ json: task }));
    await page.goto('/?repo=' + encodeURIComponent(task.repo));
    await page.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(page.getByText('Repo ' + task.repo, { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Blocking findings (1)' })).toBeVisible();
    const row = page.getByRole('link', { name: /2 open blocking findings/ });
    const fits = () =>
      page
        .locator('main')
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth,
        );
    expect(await fits()).toBe(true);
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Missing regression test')).toBeVisible();
    await expect(page.locator('.queue-history li')).toHaveCount(6);
    expect(await fits()).toBe(true);
    await page.getByRole('button', { name: /Task queue/ }).click();
    await expect(row).toBeFocused();
    await expect(page).toHaveURL(/\/queue\?repo=/);
    await page.getByRole('button', { name: /Dashboard/ }).click();
    await expect(page.getByTestId('panel-flow')).toBeVisible();
  });
}
test('empty filter, no blockers and direct task link', async ({ signedIn: page }) => {
  await page.goto('/queue?state=missing');
  await expect(page.getByText('No loaded tasks match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText(/No open blocking findings/)).toBeVisible();
  await page.getByRole('button', { name: 'View all tasks' }).click();
  await page.locator('a[data-task]').last().click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Findings' })).toBeVisible();
  await page.getByRole('button', { name: /Task queue/ }).click();
  await expect(page.getByRole('button', { name: 'All tasks (20)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('failed reads can be refreshed without losing the selected task', async ({
  signedIn: page,
}) => {
  const { repo, id } = taskDetailFixture;
  const path = '/api/v1/tasks/' + id;
  // An unreadable response exercises the failure path without a console network error.
  await page.route('**' + path + '**', (route) => route.fulfill({ body: 'invalid JSON' }));
  await page.goto('/run/' + encodeURIComponent(repo) + '/' + id + '?queue=blocking');
  await expect(page.getByText(/Couldn’t refresh task details/)).toBeVisible();
  await expect(page.getByText(/History unavailable/)).toBeVisible();
  await expect(page.getByText('No recorded transitions.')).toHaveCount(0);
  await page.unroute('**' + path + '**');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('.queue-history li')).toHaveCount(6);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('browser back restores scroll and keyboard focus in all tasks', async ({ signedIn: page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto('/queue?queue=all');
  const row = page.locator('a[data-task]').last();
  await row.focus();
  const scroll = () => page.locator('main').evaluate((el) => el.scrollTop);
  const previous = await scroll();
  expect(previous).toBeGreaterThan(0);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Findings' })).toBeVisible();
  await page.goBack();
  await expect(row).toBeFocused();
  await expect.poll(scroll).toBe(previous);
});

test('queue refresh keeps the last snapshot on failure and recovers', async ({
  signedIn: page,
}) => {
  await page.goto('/queue?queue=all');
  await expect(page.locator('a[data-task]')).toHaveCount(20);
  await page.route('**/api/v1/tasks?*', (route) => route.fulfill({ body: 'invalid JSON' }));
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toContainText('previous snapshot');
  await expect(page.locator('a[data-task]')).toHaveCount(20);
  await page.unroute('**/api/v1/tasks?*');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('a[data-task]')).toHaveCount(20);
});

test('workflow versions stay separate through grouping, saved views and reload', async ({
  signedIn: page,
}) => {
  const t = taskDetailFixture;
  const other = {
    ...t,
    id: 'other',
    title: 'Other version',
    workflow: { ...t.workflow, version: 2 },
    openBlocking: 1,
  };
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({ json: { items: [t, other], next: null } }),
  );
  await page.route('**/api/v1/tasks/other/events?*', (r) =>
    r.fulfill({ json: { items: [], next: null } }),
  );
  await page.route('**/api/v1/tasks/other?*', (r) => r.fulfill({ json: other }));
  await page.goto('/queue?queue=all');
  await page.getByLabel('Group by').selectOption('step');
  for (const version of [1, 2])
    await expect(
      page.getByRole('heading', { name: 'default v' + version + ' · ' + t.state + ' (1)' }),
    ).toBeVisible();
  await page.getByRole('combobox', { name: 'Workflow', exact: true }).selectOption('default v2');
  await page.getByText('Filters and saved views').click();
  await page.getByRole('combobox', { name: 'Step', exact: true }).selectOption(t.state);
  await page.getByRole('button', { name: /Blocking findings/ }).click();
  await page.getByLabel('View name').fill('Review fixes');
  await page.getByRole('button', { name: 'Save view' }).click();
  await page.goto('/queue?queue=all');
  await page.getByText('Filters and saved views').click();
  await page
    .getByRole('combobox', { name: 'Saved views', exact: true })
    .selectOption({ label: 'Review fixes' });
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'default v2 · ' + t.state + ' (1)' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Step ' + t.state })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Blocking findings (1)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('link', { name: /Other version/ }).click();
  await expect(page.getByText('Map unavailable for default v2')).toBeVisible();
  await page.getByRole('button', { name: /Task queue/ }).click();
  await expect(page.getByRole('link', { name: /Other version/ })).toBeFocused();
});

test('task map uses recorded arrivals, keeps unused branches and restores focus', async ({
  signedIn: page,
}) => {
  const t = taskDetailFixture;
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/run/' + t.repo + '/' + t.id + '?queue=all');
  await expect(page.locator('.queue-history li')).toHaveCount(6);
  const trigger = page.getByRole('button', { name: 'Open workflow map' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Workflow map' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('flow-count-implementing')).toHaveText('3');
  const canvas = dialog.getByTestId('flow-canvas');
  await expect
    .poll(() => canvas.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(1);
  const badge = dialog.getByTestId('flow-buscount-verified->implementing');
  await expect(badge.locator('text')).toHaveText('1');
  await expect(badge).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByTestId('flow-node-merged')).toHaveAttribute('data-focus', 'dim');
  await expect(dialog.getByTestId('flow-node-implementing')).toHaveAttribute(
    'data-selected',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('ten child tasks can be filtered and opened without losing queue position', async ({
  signedIn: page,
}) => {
  const t = { ...taskDetailFixture, external: 'jira:PROJ-10', parent: null };
  const children = Array.from({ length: 10 }, (_, i) => ({
    ...t,
    id: 'child-' + i,
    title: 'Child task ' + i,
    parent: t.id,
    openBlocking: i < 2 ? 1 : 0,
    external: null,
  }));
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({ json: { items: [t, ...children], next: null } }),
  );
  await page.route('**/api/v1/tasks/' + t.id + '?*', (r) =>
    r.fulfill({ json: { ...t, children } }),
  );
  await page.route('**/api/v1/tasks/child-1?*', (r) => r.fulfill({ json: children[1] }));
  await page.route('**/api/v1/tasks/child-1/events?*', (r) =>
    r.fulfill({ json: { items: [], next: null } }),
  );
  await page.goto('/queue?queue=all&group=step');
  const row = page.locator('a[data-task="' + t.repo + '/' + t.id + '"]');
  await row.click();
  await expect(page.getByRole('heading', { name: 'Child tasks (10)' })).toBeVisible();
  await page.getByRole('button', { name: 'Show with blocking findings (2)' }).click();
  await expect(page.locator('.queue-related a')).toHaveCount(2);
  await page.getByRole('link', { name: /Child task 1/ }).click();
  await expect(page.getByText(/via parent task/)).toBeVisible();
  await page.getByRole('link', { name: /Parent ·/ }).click();
  await expect(page.getByRole('heading', { name: 'Child tasks (10)' })).toBeVisible();
  await page.getByRole('button', { name: /Task queue/ }).click();
  await expect(row).toBeFocused();
});

test('task map state list warns when the history read failed', async ({ signedIn: page }) => {
  const { repo, id } = taskDetailFixture;
  await page.route('**/api/v1/tasks/' + id + '/events**', (route) =>
    route.fulfill({ body: 'invalid JSON' }),
  );
  await page.goto('/run/' + repo + '/' + id + '?queue=all');
  await expect(page.getByText('History unavailable or incomplete.')).toBeVisible();
  await page.getByRole('button', { name: 'Open workflow map' }).click();
  await page.getByRole('button', { name: 'State list' }).click();
  const list = page.getByRole('dialog', { name: 'Workflow state list' });
  await expect(
    list.getByText(/recorded arrivals for this task. History may be incomplete/),
  ).toBeVisible();
});

test('state list flags unmatched transitions even with a complete task history', async ({
  signedIn: page,
}) => {
  const { repo, id } = taskDetailFixture;
  const graph = workflowsFixture[0]!;
  const edges = graph.edges.filter((e) => !(e.from === 'verified' && e.to === 'implementing'));
  await page.route('**/api/v1/workflows*', (route) =>
    route.fulfill({ json: { items: [{ ...graph, edges }] } }),
  );
  await page.goto('/run/' + repo + '/' + id + '?queue=all');
  await expect(page.locator('.queue-history li')).toHaveCount(6);
  await page.getByRole('button', { name: 'Open workflow map' }).click();
  const warning = 'Some transitions have no matching route.';
  await expect(page.getByRole('dialog', { name: 'Workflow map' })).toContainText(warning);
  await page.getByRole('button', { name: 'State list' }).click();
  const list = page.getByRole('dialog', { name: 'Workflow state list' });
  await expect(list.getByText(warning, { exact: false })).toBeVisible();
  await expect(list).not.toContainText('History may be incomplete.');
});
