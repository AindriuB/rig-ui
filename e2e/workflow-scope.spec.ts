import { openMap } from './support/open-map';
import { test, expect, tasksFixture, workflowsFixture } from './support/test';
test('Overview scope survives version switching, attention links and Dashboard round trips', async ({
  page,
}) => {
  const graph = workflowsFixture[0]!;
  const task = {
    ...tasksFixture[0]!,
    repo: 'rig-ui',
    state: 'implementing',
    developers: ['ada'],
    openBlocking: 0,
  };
  const other = {
    ...task,
    id: 'second',
    title: 'Different version',
    workflow: { ...task.workflow, version: 2 },
  };
  const review = {
    ...other,
    id: 'request',
    title: 'Explicit request',
    openBlocking: 2,
    attention: {
      v: 1,
      state: task.state,
      status: 'waiting',
      reason: 'Review requested',
      waitingOn: 'Sam',
      waitingOnViewer: false,
      waitingSince: new Date().toISOString(),
      reviewRevision: 'a'.repeat(40),
    },
  };
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({
      json: {
        items: [task, other, review, { ...review, id: 'filtered', developers: ['ben'] }],
        next: null,
      },
    }),
  );
  await page.route('**/api/v1/workflows*', (r) =>
    r.fulfill({ json: { items: [graph, { ...graph, version: 2 }] } }),
  );
  await page.route('**/api/v1/overview?*', (r) =>
    r.fulfill({
      json: { items: [], groups: [], next: null, asOf: new Date().toISOString(), revision: '1' },
    }),
  );
  const query =
    'team=interface&repo=rig-ui&repo=other&dev=ada&state=implementing&workflow=default+v2&queue=unknown';
  await page.goto('/auth/login?returnTo=' + encodeURIComponent('/overview?' + query));
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  const summary = page.getByRole('navigation', { name: 'Workflow attention' });
  await expect(summary).toContainText('All tasks 2');
  await openMap(page);
  await expect(page.getByTestId('flow-count-implementing')).toHaveText('2');
  await page.getByLabel('Workflow', { exact: true }).selectOption('default v1');
  await expect(summary).toContainText('All tasks 1');
  await page.getByLabel('Workflow', { exact: true }).selectOption('default v2');
  await summary.getByRole('link', { name: 'Review requests 1' }).click();
  await expect(page.locator('a[data-task]')).toHaveCount(1);
  await expect(page.locator('a[data-task]')).toContainText('Explicit request');
  await page.route('**/api/v1/tasks/request?*', (r) =>
    r.fulfill({ json: { ...review, children: [other], findings: [], notes: [] } }),
  );
  await page.route('**/api/v1/tasks/request/events?*', (r) =>
    r.fulfill({ json: { items: [], next: null } }),
  );
  const copied = await page.locator('a[data-task]').getAttribute('href');
  expect(copied).toContain('overviewQueue=unknown');
  await page.goto(copied!);
  await expect(page.locator('a[href*="/run/"]').first()).toHaveAttribute(
    'href',
    /overviewQueue=unknown/,
  );
  await page.getByRole('button', { name: /Task queue/ }).click();
  await page.getByRole('button', { name: /Dashboard/ }).click();
  await summary.getByRole('link', { name: 'Unassessed 1' }).click();
  await expect(page.locator('a[data-task]')).toHaveCount(1);
  await expect(page.locator('a[data-task]')).toContainText('Different version');
  await page.getByRole('button', { name: /Dashboard/ }).click();
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  expect(new URL(page.url()).search).toBe('?' + query);
});

test('a single combined history cannot masquerade as either of two versions', async ({ page }) => {
  const task = { ...tasksFixture[0]!, state: 'implementing', title: 'Current work' };
  await page.route('**/api/v1/tasks?*', (r) =>
    r.fulfill({
      json: {
        items: [
          task,
          {
            ...task,
            workflow: { ...task.workflow, version: 2 },
            id: 'legacy',
            title: 'Other version',
          },
        ],
        next: null,
      },
    }),
  );
  await page.goto('/auth/login?returnTo=' + encodeURIComponent('/dashboard?workflow=default+v1'));
  await expect(page.getByText('No separate map for this workflow version.')).toBeVisible();
  await expect(page.getByTestId('flow-canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'implementing · 1' }).click();
  const inspector = page.getByTestId('panel-inspector');
  await expect(inspector).toContainText('Current work');
  await expect(inspector).not.toContainText('Other version');
  await expect(inspector.locator('[data-testid^="insp-route-"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'By developer' }).click();
  await expect(page.locator('.lane-chip')).toHaveCount(1);
});
test('a version beyond the dashboard cap makes aggregate history unsafe', async ({ page }) => {
  const base = { ...tasksFixture[0]!, workflow: { name: 'default', version: 2 } };
  const items = Array.from({ length: 5001 }, (_, i) => ({
    ...base,
    id: 'cap-' + i,
    state: i === 0 ? 'planned' : 'implementing',
    workflow: i === 5000 ? { name: 'default', version: 1 } : base.workflow,
  }));
  await page.route('**/api/v1/tasks?*', (r) => {
    const params = new URL(r.request().url()).searchParams;
    const start = Number(params.get('cursor') || 0),
      end = start + Number(params.get('limit'));
    return r.fulfill({
      json: { items: items.slice(start, end), next: end < items.length ? String(end) : null },
    });
  });
  await page.route('**/api/v1/workflows*', (r) =>
    r.fulfill({ json: { items: [{ ...workflowsFixture[0], version: 2 }] } }),
  );
  await page.goto('/auth/login?returnTo=' + encodeURIComponent('/dashboard?workflow=default+v2'));
  await expect(page.getByText('Partial results')).toBeVisible();
  await expect(page.getByRole('link', { name: 'All tasks 5000' })).toBeVisible();
  await expect(page.getByTestId('flow-canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'planned · 1' }).click();
  await expect(
    page.getByTestId('panel-inspector').locator('[data-testid^="insp-route-"]'),
  ).toHaveCount(0);
});
