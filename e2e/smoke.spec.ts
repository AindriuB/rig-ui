import { tasksFixture } from '../src/api/fixtures';
import { expect, sampleFeedItem, test } from './support/test';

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

  const seen = (await requests()).filter((r) => r.path === '/v1/tasks');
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
