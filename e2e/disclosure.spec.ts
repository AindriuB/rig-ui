/// <reference lib="dom" />
import { at400Percent } from './support/zoom';
import { pathToFileURL } from 'node:url';
import { test, expect, sampleFeedItem, tasksFixture } from './support/test';
import { kitLoopDeclaredWorkflow, routeWorkflows } from './support/kit-loop';

test('search the entire busy workflow and return from the recorded Journey with the keyboard', async ({
  signedIn: page,
}) => {
  const example = await page.context().newPage();
  await example.goto(pathToFileURL('docs/design/mockups/workflow-study.html').href + '?stress');
  const { states, edges, work } = await example.evaluate<{
    states: string[];
    edges: [number, number][];
    work: {
      id: number;
      title: string;
      dev: string;
      state: number;
      hours: number;
      path: number[];
    }[];
  }>('({states,edges,work})');
  await example.close();
  const workflow = { name: 'stress', version: 1 };
  const items = work.map((t) => ({
    ...tasksFixture[0]!,
    id: 't-' + (110 + t.id),
    short: 't-' + (110 + t.id),
    workflow,
    state: states[t.state]!,
    title: t.title,
    developers: [t.dev.toLowerCase()],
    stateEnteredAt: new Date(Date.now() - t.hours * 3600000).toISOString(),
    openBlocking: t.id === 599 ? 1 : 0,
    attention:
      t.id === 599
        ? {
            v: 1,
            state: states[t.state],
            status: 'waiting',
            waitingOn: 'Sam',
            waitingOnViewer: false,
            reason: 'Review requested',
            waitingSince: new Date().toISOString(),
            reviewRevision: 'a'.repeat(40),
            next: 'Inspect revision',
          }
        : undefined,
  }));
  const target = items[599]!;
  const path = work[599]!.path;
  const events = path.slice(1).map((to, i) => ({
    kind: 'transition',
    id: 'visit-' + i,
    v: 1,
    seq: i + 1,
    time: new Date(Date.now() - (path.length - i) * 1000).toISOString(),
    actor: 'Cyd',
    data: { from: states[path[i]!], to: states[to] },
  }));
  await page.route('**/api/v1/tasks?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = Number(params.get('cursor') || 0),
      end = start + Number(params.get('limit'));
    return route.fulfill({
      json: { items: items.slice(start, end), next: end < items.length ? String(end) : null },
    });
  });
  await page.route('**/api/v1/tasks/t-709?*', (route) => route.fulfill({ json: target }));
  let reads = 0;
  await page.route('**/api/v1/tasks/t-709/events?*', (route) => {
    reads++;
    const later = new URL(route.request().url()).searchParams.has('cursor');
    return route.fulfill({
      json: { items: later ? events.slice(60) : events.slice(0, 60), next: later ? null : 'next' },
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 760 });
  await routeWorkflows(page, [
    {
      ...workflow,
      states: states.map((name, i) => ({ name, final: i >= 98, count: 0 })),
      edges: edges.map(([a, b]) => ({ from: states[a]!, to: states[b]!, count: 0 })),
    },
  ]);
  const flow = page.getByTestId('panel-flow');
  const search = flow.getByRole('searchbox', { name: 'Search workflow' });
  await expect(search).toBeInViewport({ ratio: 1 });
  await expect(flow.getByRole('button', { name: 'Map', exact: true })).toBeInViewport({ ratio: 1 });
  expect((await search.boundingBox())!.width).toBeGreaterThan(220);
  await expect(flow.getByRole('link', { name: 'Review requests 1' })).toBeInViewport({ ratio: 1 });
  await expect(flow.locator('.stage-row')).toHaveCount(10);
  await expect(flow.getByTestId('flow-canvas')).toHaveCount(0);
  await search.fill('s09_dispatch');
  await expect(flow.locator('button[data-task]')).toHaveCount(5);
  await flow.getByRole('button', { name: 'Show remaining 180 tasks' }).click();
  await expect(flow.locator('button[data-task]')).toHaveCount(185);
  await search.fill('cyd Sam');
  const match = flow.getByRole('button', { name: /t-709 · Verify billing export/ });
  await expect(match).toBeVisible();
  await search.fill('t-709');
  await expect(flow.locator('button[data-task]')).toHaveCount(1);
  expect(reads).toBe(0);
  await match.press('Enter');
  const back = flow.getByRole('button', { name: 'Back to stages' });
  await expect(back).toBeFocused();
  await expect(
    flow.getByRole('list', { name: 'Recorded visits' }).getByRole('listitem'),
  ).toHaveCount(134);
  await expect(flow).toContainText('48 repeat visits');
  await expect(flow).toContainText('Requested revision');
  expect(reads).toBe(2);
  await page.keyboard.press('Escape');
  await expect(match).toBeFocused();
  await expect(search).toHaveValue('t-709');
});

test('sparse workflow keeps grouped and ungrouped states reachable at 400% zoom', async ({
  baseURL,
}) => {
  await at400Percent(baseURL, async (page) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const graph = {
      ...kitLoopDeclaredWorkflow,
      groups: [{ name: 'Intake', states: ['planned', 'intake'] }],
    };
    await routeWorkflows(page, [graph]);

    const flow = page.getByTestId('panel-flow');
    const zoom = flow.getByLabel('Workflow detail');
    await expect(zoom).toBeVisible();
    expect((await flow.boundingBox())!.width).toBeGreaterThan(220);
    await expect(flow.getByLabel('Workflow', { exact: true })).toHaveValue('kit-loop v0');
    expect(
      await flow.locator('.stage-scroll:visible').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0);
    await zoom.scrollIntoViewIfNeeded();
    await expect(zoom).toBeInViewport({ ratio: 1 });
    await zoom.selectOption('Groups');
    await flow.getByRole('button', { name: /Ungrouped/ }).click();
    await flow.getByRole('button', { name: 'Connections for parked' }).click();
    await expect(flow).toContainText('stopped · from any active state');
    await flow.getByRole('button', { name: 'Back to stages' }).click();
    await expect(flow.getByRole('button', { name: 'Connections for parked' })).toBeFocused();
  });
});

test('AC3 focus follows a live task into a different stage beyond its preview limit', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  await panel.getByLabel('Workflow detail').selectOption('Tasks');
  const task = tasksFixture.find((t) => t.state === 'planned')!;
  const preview = panel.getByRole('button', { name: new RegExp('^' + task.id) });
  await preview.focus();
  const transition = async (from: string, to: string) => {
    const item = sampleFeedItem({ repo: task.repo, task: task.id });
    await emit({ ...item, event: { ...item.event, kind: 'transition', data: { from, to } } });
  };
  await transition('planned', 'reviewed');
  await expect(panel.getByRole('button', { name: 'reviewed · 5' })).toBeVisible();
  await expect(preview).toBeFocused();
  await transition('reviewed', 'implementing');
  await expect(panel.getByRole('button', { name: 'implementing · 6' })).toBeVisible();
  await expect(preview).toBeFocused();
  await preview.press('Enter');
  const back = panel.getByRole('button', { name: 'Back to stages' });
  await expect(back).toBeFocused();
  await transition('implementing', 'planned');
  await expect(panel.locator('.stage-pinned')).toContainText('planned');
  await back.press('Enter');
  await expect(preview).toBeFocused();
  const search = panel.getByRole('searchbox');
  await search.focus();
  await transition('planned', 'reviewed');
  await expect(panel.getByRole('button', { name: 'reviewed · 5' })).toBeVisible();
  await expect(search).toBeFocused();
});

test('AC3 workflow mode retains keyboard focus across the dock breakpoint', async ({
  signedIn: page,
}) => {
  const panel = page.getByTestId('panel-flow');
  const combined = panel.getByRole('button', { name: 'Combined' });
  await combined.focus();
  await page.setViewportSize({ width: 390, height: 844 });
  const dock = panel.getByRole('button', { name: 'Dock workflow' });
  await expect(dock).toBeVisible();
  await expect(combined).toBeFocused();
  await dock.focus();
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(dock).toBeHidden();
  await expect(combined).toBeFocused();
});

test('AC3 Stages keeps Show remaining keyboard accessible after a live move', async ({
  signedIn: page,
  emit,
}) => {
  const panel = page.getByTestId('panel-flow');
  await panel.getByLabel('Workflow detail').selectOption('Stages');
  await panel.getByRole('button', { name: 'planned · 4' }).click();
  const task = tasksFixture.find((t) => t.state === 'planned')!;
  const preview = panel.getByRole('button', { name: new RegExp('^' + task.id) });
  await preview.focus();
  const item = sampleFeedItem({ repo: task.repo, task: task.id });
  await emit({
    ...item,
    event: { ...item.event, kind: 'transition', data: { from: 'planned', to: 'implementing' } },
  });
  const more = panel.getByRole('button', { name: /Show remaining/ });
  await expect(more).toBeVisible();
  await expect(preview).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(panel.getByRole('button', { name: 'Show fewer tasks' })).toBeFocused();
  await expect(panel.locator('[data-state="implementing"] button[data-task]')).toHaveCount(6);
});
