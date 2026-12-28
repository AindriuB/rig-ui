import type { Page } from '@playwright/test';
import {
  expect,
  flowFixture,
  sampleFeedItem,
  tasksFixture,
  test,
  type FeedItem,
  type RecordedRequest,
} from './support/test';

// Not `signedIn`: that loads the dashboard first, and these pages must not.
const open = (page: Page, path: string) =>
  page.goto(`/auth/login?returnTo=${encodeURIComponent(path)}`);
const dashboardReads = (seen: RecordedRequest[]) =>
  seen.filter((r) => ['/v1/tasks', '/v1/developers', '/v1/workflows'].includes(r.path));

test('AC1 /flow renders without the dashboard load', async ({ page, requests }) => {
  await open(page, '/flow');
  await expect(page.getByRole('heading', { level: 1, name: 'Flow' })).toBeVisible();
  await expect(page.getByText(/^Data from /)).toBeVisible();
  const seen = await requests();
  expect(seen.some((r) => r.path === '/v1/flow')).toBe(true);
  expect(dashboardReads(seen)).toEqual([]);
});

test('AC1 /tasks?view=list renders without the dashboard load', async ({ page, requests }) => {
  await open(page, '/tasks?view=list');
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect((await requests()).filter((r) => r.path === '/v1/workflows')).toEqual([]);
  await expect(page.locator('.shell-title')).toHaveCount(0);
});

test('AC2 the other paths open what they did', async ({ signedIn: page }) => {
  await page.goto('/tasks');
  await expect(page.getByTestId('panel-tasks')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.shell-title')).toBeVisible();
  // The mock HQ has no overview read.
  const empty = {
    revision: 'r',
    asOf: new Date().toISOString(),
    groups: [],
    items: [],
    next: null,
  };
  await page.route('**/api/v1/overview?*', (r) => r.fulfill({ json: empty }));
  await page.goto('/overview');
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await page.goto('/queue');
  await expect(page.locator('.queue h1')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Flow' })).toHaveCount(0);
});

test('AC3 the title bar opens the new page with the filters', async ({ signedIn: page }) => {
  const query = 'team=interface&repo=rig-ui&repo=rig&dev=cyd&state=planned&workflow=default+v1';
  await page.goto(`/?${query}`);
  const link = page.getByRole('link', { name: 'New Flow' });
  await expect(link).toHaveAttribute('href', `/flow?${query}`);
  await link.click();
  await expect(page.getByRole('button', { name: 'Show everything' })).toBeVisible();
});

const hq = async <T>(path: string, status = 200): Promise<T> => {
  const res = await fetch(`${process.env.E2E_HQ_URL}${path}`);
  expect(res.status, path).toBe(status);
  return (await res.json()) as T;
};
interface Listed {
  items: { id: string; status?: string | null; reasons?: { key: string }[] }[];
}
const ids = async (query: string) =>
  (await hq<Listed>(`/v1/tasks?${query}`)).items.map((t) => t.id).sort();

test('AC11 the mock serves the flow read and the task status parameters', async () => {
  expect(await hq('/v1/flow')).toEqual(flowFixture);

  expect(await ids('status=stuck')).toEqual(['t-0007', 't-0011', 't-0014', 't-0015']);
  expect(await ids('status=yours&status=unassessed')).toEqual(['t-0001', 't-0010']);
  expect(await ids('reason=human_action')).toEqual(['t-0014', 't-0015']);
  expect(await ids('reason=limit_reached&status=stuck')).toEqual(['t-0007']);
  expect(await ids('waiting_on=ben')).toEqual(['t-0011']);
  expect(await ids('status=on_track')).toHaveLength(flowFixture.totals.onTrack);
  expect(await ids('workflow=default+v1')).toHaveLength(tasksFixture.length);
  expect(await ids('workflow=default+v2')).toEqual([]);
  await hq('/v1/tasks?status=nope', 400);
  await hq('/v1/tasks?reason=nope', 400);
  expect(await ids('waiting_on=nobody')).toEqual([]);

  const all = (await hq<Listed>('/v1/tasks?with_status=true')).items;
  expect(all.find((t) => t.id === 't-0010')).toMatchObject({
    status: 'yours',
    reasons: [{ key: 'waiting_on:ada' }],
  });
  expect(all.find((t) => t.id === 't-0017')).toMatchObject({ status: null, reasons: [] });
  expect((await hq<Listed>('/v1/tasks')).items[0]).not.toHaveProperty('status');

  const repos = 'repo=rig&repo=rig-ui';
  const inRepos = (keys: string[]) => tasksFixture.filter((t) => keys.includes(t.repo)).length;
  expect(await ids(`${repos}&with_status=false`)).toHaveLength(inRepos(['rig', 'rig-ui']));
  expect(await ids(repos)).toHaveLength(inRepos(['rig']));
  expect(await ids('developer=ben&developer=cyd&with_status=true')).toHaveLength(
    tasksFixture.filter((t) => t.developers.some((d) => d === 'ben' || d === 'cyd')).length,
  );
});

test('AC11 paged and streamed feed items carry the task workflow', async ({ emit }) => {
  const known = sampleFeedItem();
  const unknown = sampleFeedItem({ task: 't-none' });
  const kept = sampleFeedItem({ workflow: { name: 'other', version: 7 } });
  const stream = await fetch(`${process.env.E2E_HQ_URL}/v1/events/stream?since=30`);
  for (const item of [known, unknown, kept]) await emit(item);

  const expected = [{ name: 'default', version: 1 }, null, { name: 'other', version: 7 }];
  const paged = await hq<{ items: FeedItem[] }>('/v1/events?since=30');
  expect(paged.items.map((i) => i.workflow)).toEqual(expected);
  expect((await hq<{ items: FeedItem[] }>('/v1/events?limit=1')).items[0]!.workflow).toEqual(
    expected[0],
  );

  const reader = stream.body!.getReader();
  let text = '';
  while ((text.match(/^data: .*$/gm) ?? []).length < 3 || !text.endsWith('\n\n'))
    text += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  const streamed = text.match(/^data: .*$/gm)!.map((l) => JSON.parse(l.slice(6)) as FeedItem);
  expect(streamed.map((i) => i.workflow)).toEqual(expected);
});
