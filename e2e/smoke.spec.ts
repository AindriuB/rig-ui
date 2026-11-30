import {
  developersFixture,
  expect,
  feedFixture,
  reposFixture,
  sampleFeedItem,
  tasksFixture,
  teamsFixture,
  test,
} from './support/test';

const REPO = 'rig-ui';

test('sign-in lands on / with a session cookie and /auth/me names the user', async ({
  signedIn: page,
}) => {
  expect(new URL(page.url()).pathname).toBe('/');
  const cookies = await page.context().cookies();
  expect(cookies.some((c) => c.name === 'rigui_sid')).toBe(true);
  const me = await page.request.get('/auth/me');
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ subject: 'e2e-user' });
});

test('proxy returns only the requested repo and sends a bearer token', async ({
  signedIn: page,
  requests,
}) => {
  const res = await page.request.get(`/api/v1/tasks?repo=${REPO}`);
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { items: { id: string; repo: string }[] };
  const expected = tasksFixture.filter((t) => t.repo === REPO).map((t) => t.id);
  expect(expected.length).toBeGreaterThan(0);
  expect(body.items.map((t) => t.id).sort()).toEqual(expected.sort());
  expect(body.items.every((t) => t.repo === REPO)).toBe(true);

  const seen = (await requests()).filter((r) => r.path === '/v1/tasks' && r.query.repo === REPO);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ method: 'GET', query: { repo: REPO }, bearer: true });
});

test('writes never pass the proxy', async ({ signedIn: page, requests }) => {
  const res = await page.request.post('/api/v1/events', { data: {} });
  expect(res.status()).toBe(405);
  expect((await requests()).filter((r) => r.method === 'POST')).toEqual([]);
});

test('no access token reaches the browser', async ({ signedIn: page, bearerTokens }) => {
  const bodies: string[] = [];
  const me = await page.request.get('/auth/me');
  bodies.push(await me.text());
  for (const path of ['/api/v1/tasks', '/api/v1/repos', '/api/v1/summary', '/api/healthz']) {
    const res = await page.request.get(path);
    expect(res.status()).toBe(200);
    bodies.push(await res.text());
  }
  const tokens = await bearerTokens();
  expect(tokens.length).toBeGreaterThan(0);
  const cookies = (await page.context().cookies()).map((c) => c.value);
  for (const token of tokens) {
    expect(token.length).toBeGreaterThan(20);
    for (const text of [...bodies, ...cookies]) expect(text).not.toContain(token);
  }
});

test('an emitted item arrives on the event stream within 2 seconds, with an id', async ({
  signedIn: page,
  emit,
}) => {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const es = new EventSource('/api/v1/events/stream');
        const w = globalThis as unknown as { __frame: Promise<{ id: string; data: string }> };
        w.__frame = new Promise((res) => {
          es.onmessage = (e) => res({ id: e.lastEventId, data: e.data as string });
        });
        es.onopen = () => resolve();
        es.onerror = () => reject(new Error('stream failed to open'));
      }),
  );
  const item = sampleFeedItem();
  const cursor = await emit(item);
  const frame = await page.evaluate(() =>
    Promise.race([
      (globalThis as unknown as { __frame: Promise<{ id: string; data: string }> }).__frame,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('no frame in 2s')), 2000),
      ),
    ]),
  );
  expect(frame.id).toBe(cursor);
  expect(JSON.parse(frame.data)).toMatchObject({ event: { id: item.event.id } });
});

// AC9-AC13 talk to the mock rig-hq directly.
const hq = (path: string, init?: RequestInit) => fetch(`${process.env.E2E_HQ_URL}${path}`, init);

interface Page<T> {
  items: T[];
  next: string | null;
}
async function getPage<T>(path: string): Promise<Page<T>> {
  const res = await hq(path);
  expect(res.status, path).toBe(200);
  return (await res.json()) as Page<T>;
}
async function expectProblem(path: string, status: number, code: string, init?: RequestInit) {
  const res = await hq(path, init);
  expect(res.status, path).toBe(status);
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  expect(((await res.json()) as { code: string }).code).toBe(code);
}

const oldestFirst = [...feedFixture].reverse();

test('AC9 feed pages in commit order with cursors', async () => {
  expect(oldestFirst).toHaveLength(30);
  const ids: string[] = [];
  let since = '';
  for (const expectedNext of ['10', '20', '30']) {
    const p = await getPage<(typeof feedFixture)[number]>(
      `/v1/events?limit=10${since ? `&since=${since}` : ''}`,
    );
    expect(p.items).toHaveLength(10);
    expect(p.next).toBe(expectedNext);
    ids.push(...p.items.map((i) => i.event.id));
    since = p.next!;
  }
  expect(ids).toEqual(oldestFirst.map((i) => i.event.id));
  expect(await getPage('/v1/events?since=30')).toEqual({ items: [], next: '30' });
  const all = await getPage('/v1/events');
  expect(all.items).toHaveLength(30);
  expect(all.next).toBe('30');
});

test('AC10 task list paging and errors', async () => {
  const first = await getPage<{ id: string; repo: string; updated: string }>('/v1/tasks');
  expect(first.items.length).toBeLessThanOrEqual(50);
  const seen: { id: string; repo: string; updated: string }[] = [];
  let cursor: string | null = '';
  while (cursor !== null) {
    const p: Page<(typeof seen)[number]> = await getPage(
      `/v1/tasks?limit=2${cursor ? `&cursor=${cursor}` : ''}`,
    );
    seen.push(...p.items);
    cursor = p.next;
  }
  expect(seen.map((t) => t.id).sort()).toEqual(tasksFixture.map((t) => t.id).sort());
  const sorted = [...seen].sort(
    (a, b) =>
      (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0) ||
      (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  expect(seen.map((t) => t.id)).toEqual(sorted.map((t) => t.id));
  expect((await hq('/v1/tasks?limit=200')).status).toBe(200);
  await expectProblem('/v1/tasks?limit=201', 400, 'INVALID_PARAMETER');
  await expectProblem('/v1/tasks?cursor=c9', 400, 'INVALID_CURSOR');
});

test('AC11 task event paging and errors', async ({ emit }) => {
  const task = tasksFixture[0]!;
  const base = await getPage(`/v1/tasks/${task.id}/events`);
  for (let i = base.items.length; i < 51; i++) {
    await emit(sampleFeedItem({ task: task.id, repo: task.repo }));
  }
  const all = await getPage<{ seq: number; id: string }>(`/v1/tasks/${task.id}/events`);
  expect(all.items).toHaveLength(51);
  expect(all.next).toBeNull();
  const order = all.items.map((e) => [e.seq, e.id] as const);
  const sorted = [...order].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  expect(order).toEqual(sorted);

  const ids: string[] = [];
  let cursor: string | null = '';
  let first = true;
  while (cursor !== null) {
    const p: Page<{ id: string }> = await getPage(
      `/v1/tasks/${task.id}/events?limit=10${cursor ? `&cursor=${cursor}` : ''}`,
    );
    if (first) {
      expect(p.items).toHaveLength(10);
      expect(p.next).not.toBeNull();
      first = false;
    }
    ids.push(...p.items.map((e) => e.id));
    cursor = p.next;
  }
  expect(ids).toEqual(all.items.map((e) => e.id));
  await expectProblem(`/v1/tasks/${task.id}/events?limit=1001`, 400, 'INVALID_PARAMETER');
  await expectProblem(`/v1/tasks/${task.id}/events?cursor=c9`, 400, 'INVALID_CURSOR');
});

test('AC12 feed and stream errors, and Last-Event-ID replay', async () => {
  await expectProblem('/v1/events?since=c9', 400, 'INVALID_CURSOR');
  await expectProblem('/v1/events?limit=1001', 400, 'INVALID_PARAMETER');
  await expectProblem('/v1/events/stream?since=c9', 400, 'INVALID_CURSOR');
  await expectProblem('/v1/events?since=', 400, 'INVALID_PARAMETER');
  await expectProblem('/v1/events/stream?since=', 400, 'INVALID_PARAMETER');
  await expectProblem('/v1/events/stream', 400, 'INVALID_CURSOR', {
    headers: { 'last-event-id': 'c9' },
  });

  const ctl = new AbortController();
  const res = await hq('/v1/events/stream?since=5', {
    headers: { 'last-event-id': '20' },
    signal: ctl.signal,
  });
  expect(res.status).toBe(200);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const ids: string[] = [];
  const deadline = Date.now() + 5000;
  while (ids.length < 10 && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    ids.length = 0;
    for (const m of text.matchAll(/^id: (\d+)$/gm)) ids.push(m[1]!);
  }
  ctl.abort();
  expect(ids).toEqual(Array.from({ length: 10 }, (_, i) => String(21 + i)));
});

test('AC13 unpaged lists and sorted workflows', async () => {
  const lists: [string, unknown[]][] = [
    ['/v1/developers', developersFixture],
    ['/v1/repos', reposFixture],
    ['/v1/teams', teamsFixture],
  ];
  for (const [path, fixture] of lists) {
    const body = (await (await hq(path)).json()) as { items: unknown[]; next?: unknown };
    expect(body.items, path).toEqual(fixture);
    expect(body.next).toBeUndefined();
    await expectProblem(`${path}?limit=10`, 400, 'UNKNOWN_PARAMETER');
  }
  const wf = await getPage<{
    name: string;
    states: { name: string }[];
    edges: { from: string; to: string }[];
  }>('/v1/workflows');
  const names = wf.items.map((w) => w.name);
  expect(names).toEqual([...names].sort());
  for (const w of wf.items) {
    const states = w.states.map((s) => s.name);
    expect(states, w.name).toEqual([...states].sort());
    const edges = w.edges.map((e) => `${e.from}\u0000${e.to}`);
    expect(edges, w.name).toEqual([...edges].sort());
  }
});

test('AC14 empty cursors are INVALID_PARAMETER', async () => {
  await expectProblem('/v1/tasks?cursor=', 400, 'INVALID_PARAMETER');
  await expectProblem(`/v1/tasks/${tasksFixture[0]!.id}/events?cursor=`, 400, 'INVALID_PARAMETER');
});
