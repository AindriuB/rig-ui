import { test, expect, taskDetailFixture as task } from './support/test';

const group = {
  name: 'kit',
  version: 1,
  all: 5001,
  attention: 1,
  blocked: 1,
  blocking: 0,
  unknown: 5000,
  mine: 0,
  oldest: null,
  firstId: task.id,
  firstRepo: task.repo,
};
const snapshot = {
  groups: [group],
  items: [task],
  revision: 'one',
  asOf: new Date().toISOString(),
  next: null,
};
for (const width of [320, 1280]) {
  test(
    'overview keeps scoped pages and focus on reconnect at ' + width,
    async ({ signedIn: page }) => {
      await page.setViewportSize({ width, height: 700 });
      const reads: string[] = [];
      page.on('request', (req) => {
        if (req.url().includes('/api/v1/')) reads.push(req.url());
      });
      let revision = 'one';
      const second = { ...task, id: 'last', title: 'Result past the old cap' };
      await page.route('**/api/v1/overview?*', (route) => {
        const params = new URL(route.request().url()).searchParams;
        const more = params.has('cursor');
        return route.fulfill({
          json: {
            ...snapshot,
            revision,
            items: more ? [second] : [task],
            next: more ? null : 'after-5000',
          },
        });
      });
      await page.route('**/api/v1/tasks/last/events?*', (r) =>
        r.fulfill({ json: { items: [], next: null } }),
      );
      await page.route('**/api/v1/tasks/last?*', (r) => r.fulfill({ json: second }));
      await page.goto('/overview?repo=one&repo=two&queue=all');
      await expect(page.getByRole('button', { name: 'Load more' })).toBeVisible();
      expect(reads.length).toBe(1);
      expect(new URL(reads[0]!).searchParams.getAll('repo')).toEqual(['one', 'two']);
      await expect(page.locator('.overview-totals')).toContainText('5001');
      expect(
        await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBeTruthy();
      await page.getByRole('button', { name: 'Load more' }).click();
      const last = page.getByRole('link', { name: /Result past/ });
      await expect(last).toBeFocused();
      expect(reads[1]).toContain('cursor=after-5000');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: second.title })).toBeVisible();
      revision = 'two';
      const response = page.waitForResponse((r) => r.url().includes('/api/v1/overview'));
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await response;
      await expect(page.getByRole('heading', { name: second.title })).toBeVisible();
      await page.goBack();
      await expect(last).toBeFocused();
      await expect(page.getByText(/Results have changed/)).toBeVisible();
      await page.getByRole('button', { name: 'Show updates' }).click();
      await expect(last).toHaveCount(0);
    },
  );
}

test('overlapping counts link to the exact workflow version and queue', async ({
  signedIn: page,
}) => {
  await page.route('**/api/v1/overview?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    const v2 = { ...group, version: 2, all: 1, unknown: 0 };
    return r.fulfill({ json: { ...snapshot, groups: q.has('workflow') ? [v2] : [group, v2] } });
  });
  await page.goto('/overview?team=a');
  const v2 = page.locator('.overview-group').filter({ hasText: 'kit v2' });
  await v2.getByRole('link', { name: /Blocked steps/ }).click();
  await expect(page).toHaveURL(/team=a&queue=blocked&workflow=kit\+v2/);
  await expect(page.getByText('1 of 1 tasks')).toBeVisible();
  await expect(page.locator('.overview-group')).toHaveCount(1);
});

test('later page refreshes its review tip even when reordering is deferred', async ({
  signedIn: page,
}) => {
  const start = Date.now();
  const revision = 'a'.repeat(40);
  let step = 0;
  const first = Array.from({ length: 40 }, (_, i) => ({ ...task, id: 'row' + i }));
  await page.route('**/api/v1/overview?*', (r) => {
    const more = new URL(r.request().url()).searchParams.has('cursor');
    const review = {
      ...task,
      id: 'later',
      attention: {
        v: 1,
        state: task.state,
        status: 'waiting',
        waitingOn: 'sam',
        waitingOnViewer: true,
        waitingSince: new Date(start - 60000).toISOString(),
        reason: 'Review requested',
        reviewRevision: revision,
        head: step === 1 ? 'b'.repeat(40) : revision,
        headObservedAt: new Date(start - 1000 + step).toISOString(),
        headExpiresAt: new Date(start + 80000).toISOString(),
        freshness: step === 1 ? 'stale' : 'current',
      },
    };
    return r.fulfill({
      json: {
        ...snapshot,
        revision: step === 2 ? 'two' : 'one',
        items: more ? [review] : first,
        next: more ? null : 'more',
      },
    });
  });
  await page.goto('/overview?queue=all');
  await page.getByRole('button', { name: 'Load more' }).click();
  const last = page.locator('.queue-list a').last();
  await expect(last).toBeFocused();
  await expect(last).toContainText('matches branch tip');
  step = 1;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(last).toContainText('Branch changed');
  step = 2;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText(/Results have changed/)).toBeVisible();
  await expect(last).toContainText('matches branch tip');
  await expect(last).toBeFocused();
});

test('workflow shortcut outside the first page follows resolution and reloads history', async ({
  signedIn: page,
}) => {
  let resolved = false;
  const outside = {
    ...task,
    id: 'outside',
    title: 'Later workflow',
    guidance: {
      state: task.state,
      who: 'agent',
      partial: false,
      action: 'review',
      expiresAt: new Date(Date.now() + 89000).toISOString(),
      blockers: [],
    },
  };
  await page.route('**/api/v1/overview?*', (r) =>
    r.fulfill({ json: { ...snapshot, groups: [{ ...group, firstId: outside.id }] } }),
  );
  await page.route('**/api/v1/tasks/outside?*', (r) =>
    r.fulfill({
      json: {
        ...outside,
        guidance: {
          ...outside.guidance,
          blockers: resolved ? [] : [{ to: 'done', reason: 'Missing checks', next: 'Run tests' }],
        },
      },
    }),
  );
  await page.route('**/api/v1/tasks/outside/events?*', (r) =>
    r.fulfill({
      json: {
        items: resolved
          ? [
              {
                v: 1,
                id: 'event',
                kind: 'eval',
                time: snapshot.asOf,
                seq: 1,
                actor: 'tester',
                data: {
                  id: 'result',
                  stage: 'Checks',
                  verdict: 'pass',
                  sha: 'rev',
                  evidence: ['results.txt'],
                },
              },
            ]
          : [],
        next: null,
      },
    }),
  );
  await page.goto('/overview');
  await page.getByRole('link', { name: /Open first task/ }).click();
  await expect(page.getByText('Run tests')).toBeVisible();
  resolved = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText(/No longer needs attention/)).toBeVisible();
  await expect(page.getByText('results.txt')).toBeVisible();
});
