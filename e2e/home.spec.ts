import { test, expect, taskDetailFixture as task } from './support/test';

test('home choice preserves dashboard, queue, evidence and reports routes', async ({ page }) => {
  const pilot = process.env.VITE_OVERVIEW_HOME === '1';
  const dashboard = page.locator('.shell-title');
  const reads: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/v1/')) reads.push(new URL(req.url()).pathname);
  });
  await page.route('**/api/v1/overview?*', (r) =>
    r.fulfill({
      json: {
        revision: 'pilot',
        asOf: new Date().toISOString(),
        items: [],
        groups: [],
        next: null,
      },
    }),
  );
  await page.goto('/auth/login?returnTo=/');
  await page.waitForURL((u) => u.pathname === '/');
  if (pilot) {
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(page.getByText('No visible tasks in this scope.')).toBeVisible();
    expect(reads).toEqual(['/api/v1/overview']);
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  }
  await expect(dashboard).toBeVisible();
  await page.reload();
  await expect(dashboard).toBeVisible();
  await page.goto('/?repo=' + encodeURIComponent(task.repo));
  await expect(dashboard).toBeVisible();
  expect(new URL(page.url()).searchParams.get('repo')).toEqual(task.repo);
  await page.getByRole('button', { name: 'Queue', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Task queue' })).toBeVisible();
  await page.getByRole('button', { name: /Dashboard/ }).click();
  await expect(dashboard).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(pilot ? '/dashboard' : '/');
  await page.goto('/run/' + encodeURIComponent(task.repo) + '/' + task.id + '?queue=all');
  await expect(page.getByRole('heading', { name: task.title, exact: true })).toBeVisible();
  await page.goto('/reports');
  await expect(dashboard).toBeVisible();
  await expect(page).toHaveURL(/\/reports$/);
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});
