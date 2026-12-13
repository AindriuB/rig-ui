/// <reference lib="dom" />
import { openMap } from './support/open-map';
import { test, expect, tasksFixture } from './support/test';
import { pathToFileURL } from 'node:url';

test('100-state branching workflow rehearsal', async ({ signedIn: page }) => {
  const example = await page.context().newPage();
  await example.goto(pathToFileURL('docs/design/mockups/workflow-study.html').href + '?stress');
  const data = await example.evaluate<{
    states: string[];
    edges: [number, number][];
    work: {
      id: number;
      title: string;
      dev: string;
      state: number;
      path: number[];
      hours: number;
    }[];
  }>('({states,edges,work})');
  const { states, edges, work } = data;
  expect(states).toHaveLength(100);
  expect(work).toHaveLength(600);
  expect(edges).toHaveLength(216);
  const counts = new Map<string, number>();
  for (const t of work)
    for (let k = 1; k < t.path.length; k++) {
      const key = t.path[k - 1] + ',' + t.path[k];
      counts.set(key, 1 + (counts.get(key) ?? 0));
    }
  const declared = new Set(edges.map((e) => e.join(',')));
  expect([...counts.keys()].filter((k) => !declared.has(k))).toEqual([]);
  const workflow = { name: 'stress', version: 1 };
  const graph = {
    ...workflow,
    initial: states[0],
    states: states.map((name, i) => ({
      name,
      final: i >= 98,
      count: work.filter((t) => t.state === i).length,
    })),
    edges: edges.map(([a, b]) => ({
      from: states[a],
      to: states[b],
      count: counts.get(a + ',' + b) ?? 0,
    })),
  };
  const items = work.map((t) => ({
    ...tasksFixture[0],
    id: 't-' + (110 + t.id),
    short: 't-' + (110 + t.id),
    workflow,
    state: states[t.state],
    title: t.title,
    developers: [t.dev.toLowerCase()],
    stateEnteredAt: new Date(Date.now() - t.hours * 3600000).toISOString(),
  }));
  await page.route('**/api/v1/tasks?*', (route) => {
    const q = new URL(route.request().url()).searchParams;
    const start = Number(q.get('cursor') || 0),
      end = start + Number(q.get('limit') || 200);
    return route.fulfill({
      json: { items: items.slice(start, end), next: end < items.length ? String(end) : null },
    });
  });
  const chain = {
    ...graph,
    states: graph.states.map((s, i) => ({ ...s, final: i === 99 })),
    edges: states.slice(1).map((to, i) => ({ from: states[i], to, count: 1 })),
  };
  let definition = chain;
  await page.route('**/api/v1/workflows*', (r) => r.fulfill({ json: { items: [definition] } }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await openMap(page);
  await expect(page.locator('.flow-node')).toHaveCount(100);
  await example.close();
  await expect(page.locator('.flow-spine')).toHaveCount(99);
  definition = graph;
  await page.reload();
  await openMap(page);
  await expect(page.locator('.flow-node')).toHaveCount(100);
  await expect(page.getByTestId('flow-count-s09_dispatch')).toHaveText('185');
  const rendered = await page
    .locator('.flow-spine, [data-testid^="flow-link-"]')
    .evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('data-testid')!.replace(/^flow-(edge|link)-/, '')).sort(),
    );
  expect(rendered).toEqual(graph.edges.map((e) => e.from + '-' + e.to).sort());
  const longName = states[85]!;
  await expect(page.getByTestId('flow-node-' + longName)).toHaveAccessibleName(
    new RegExp(longName),
  );
  const open = page.getByRole('button', { name: 'State list' });
  const list = page.getByRole('dialog', { name: 'Workflow state list' });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    expect(
      await page
        .locator('.flow-name')
        .evaluateAll((names) =>
          names
            .filter(
              (n) =>
                n.getBoundingClientRect().right >
                n.closest('.flow-node')!.querySelector('.flow-cnt')!.getBoundingClientRect().left,
            )
            .map((n) => n.textContent),
        ),
    ).toEqual([]);
    await open.click();
    await expect(list.locator('summary')).toHaveCount(100);
    await expect(list).toContainText('stress v1');
    await expect(list.locator('summary').filter({ hasText: 'done · 0' })).toHaveCount(2);
    const step = list
      .locator('details')
      .filter({ has: page.locator('summary').filter({ hasText: states[84]! }) });
    await step.locator('summary').press('Enter');
    await expect(step.getByText(/^To ·/)).toContainText(states[81]!);
    await expect(step.getByText(/^To ·/)).toContainText(longName);
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  }
  await open.click();
  const target = list.locator('summary').filter({ hasText: longName });
  await target.click();
  await list.getByRole('button', { name: 'Select ' + longName }).click();
  await expect(page.getByTestId('flow-node-' + longName)).toHaveAttribute('data-selected', 'true');
});
