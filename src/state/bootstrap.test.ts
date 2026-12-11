import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { session } from '../api/client';
import {
  developersFixture,
  flowStatesFixture,
  reposFixture,
  teamsFixture,
  tasksFixture,
} from '../api/fixtures';
import { bootstrap, refreshTasks } from './bootstrap';
import { resetStore, useStore } from './store';
import { closeStream } from './stream';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

class FakeES {
  static CLOSED = 2;
  static urls: string[] = [];
  static instances: FakeES[] = [];
  onopen = null;
  onmessage = null;
  onerror = null;
  readyState = 0;
  constructor(url: string) {
    FakeES.urls.push(url);
    FakeES.instances.push(this);
    queueMicrotask(() => (this.onopen as (() => void) | null)?.());
  }
  close() {
    this.readyState = FakeES.CLOSED;
  }
}

interface Opts {
  hq?: () => Promise<Response>;
  ui?: () => Promise<Response>;
  tasks?: () => Promise<Response>;
  devs?: unknown;
}

let calls: string[];
function route(o: Opts = {}) {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      calls.push(url);
      const u = new URL(url, 'http://x');
      switch (u.pathname) {
        case '/api/v1/tasks': {
          if (o.tasks) return o.tasks();
          const page = Number(u.searchParams.get('cursor') ?? 0);
          const items = tasksFixture.slice(page * 10, page * 10 + 10);
          return json({ items, next: page === 0 ? '1' : null });
        }
        case '/api/v1/developers':
          return json({ items: o.devs ?? developersFixture });
        case '/api/v1/teams':
          return json({ items: teamsFixture });
        case '/api/v1/repos':
          return json({ items: reposFixture });
        case '/auth/me':
          return json({ subject: 'ada', name: 'Ada' });
        case '/api/v1/workflows':
          return json({ status: 404, code: 'NOT_FOUND', detail: '' }, 404);
        case '/api/v1/metrics/flow/states':
          return json(flowStatesFixture);
        case '/healthz':
          return o.ui ? o.ui() : json({ status: 'ok', version: '1.2.3' });
        case '/api/healthz':
          return o.hq ? o.hq() : json({ status: 'ok', version: '0.3.0' });
      }
      return json({}, 404);
    }),
  );
}

beforeEach(() => {
  resetStore();
  FakeES.urls = [];
  FakeES.instances = [];
  vi.stubGlobal('EventSource', FakeES);
  session.redirect = vi.fn() as unknown as typeof session.redirect;
  session.redirecting = false;
});
afterEach(() => {
  closeStream();
  vi.unstubAllGlobals();
});

describe('bootstrap', () => {
  it('loads everything, pages tasks, then opens the stream', async () => {
    route();
    const p = bootstrap();
    expect(useStore.getState().loadState).toBe('loading');
    await p;
    const s = useStore.getState();
    expect(s.loadState).toBe('ready');
    expect(s.tasks.size).toBe(20);
    expect(s.tasksTruncated).toBe(false);
    expect(s.tasksLoadedAt).toBeGreaterThan(0);
    expect(calls.filter((c) => c.startsWith('/api/v1/tasks'))).toEqual([
      '/api/v1/tasks?limit=200',
      '/api/v1/tasks?limit=200&cursor=1',
    ]);
    expect(s.user).toEqual({ subject: 'ada', name: 'Ada' });
    expect(s.workflows).toBe('unavailable');
    expect(s.stateAges).toEqual(flowStatesFixture);
    expect(s.serverInfo).toEqual({ uiVersion: '1.2.3', hqVersion: '0.3.0' });
    expect(FakeES.urls).toEqual(['/api/v1/events/stream']);
    expect(calls.some((c) => c.includes('metrics') && !c.includes('flow'))).toBe(false);
    expect(calls).not.toContain('/api/metrics');
  });

  it('refreshes tasks without restarting a paused stream or losing the snapshot on error', async () => {
    route();
    await bootstrap();
    useStore.getState().setPaused(true);
    route({ tasks: () => json({}, 503) });
    expect(await refreshTasks()).toBe(false);
    expect(useStore.getState().tasks.size).toBe(20);
    route({ tasks: () => json({ items: [tasksFixture[0]], next: null }) });
    expect(await refreshTasks()).toBe(true);
    expect(useStore.getState().tasks.size).toBe(1);
    expect(useStore.getState().streamStatus).toBe('paused');
    expect(FakeES.urls).toHaveLength(1);
  });

  it('stops paging at 5000 tasks', async () => {
    const big = Array.from({ length: 2500 }, (_, i) => ({ ...tasksFixture[0]!, id: `x${i}` }));
    let n = 0;
    route({
      tasks: () => {
        n++;
        return json({ items: big.map((t) => ({ ...t, id: `${t.id}-${n}` })), next: 'more' });
      },
    });
    await bootstrap();
    expect(n).toBe(2);
    expect(useStore.getState().tasks.size).toBe(5000);
    expect(useStore.getState().tasksTruncated).toBe(true);
  });

  it('seeds lastEventAt from lastEventAt, else lastSeen (0.2.0 list)', async () => {
    route({
      devs: [
        { subject: 'a', teams: [], firstSeen: null, lastSeen: 'S1', lastEventAt: 'E1' },
        { subject: 'b', teams: [], firstSeen: null, lastSeen: 'S2' },
        { subject: 'c', teams: [], firstSeen: null, lastSeen: null },
      ],
    });
    await bootstrap();
    const m = useStore.getState().lastEventAt;
    expect(m.get('a')).toBe('E1');
    expect(m.get('b')).toBe('S2');
    expect(m.has('c')).toBe(false);
  });

  it('nulls versions when healthz fails or has none, without failing', async () => {
    route({ hq: () => json({ status: 'ok' }), ui: () => Promise.reject(new Error('down')) });
    await bootstrap();
    const s = useStore.getState();
    expect(s.loadState).toBe('ready');
    expect(s.serverInfo).toEqual({ uiVersion: null, hqVersion: null });
  });

  it('sets error when a required fetch fails', async () => {
    route({ tasks: () => json({ status: 500, code: 'BOOM', detail: 'db down' }, 500) });
    await bootstrap();
    const s = useStore.getState();
    expect(s.loadState).toBe('error');
    expect(s.loadError).toContain('db down');
    expect(FakeES.urls).toEqual(['/api/v1/events/stream']);
    expect(useStore.getState().streamStatus).toBe('down');
  });

  it('errors on a 401 that is not a session code (f-rwgg)', async () => {
    route({ tasks: () => json({ status: 401, code: 'INVALID_TOKEN', detail: 'bad token' }, 401) });
    await bootstrap();
    const s = useStore.getState();
    expect(s.loadState).toBe('error');
    expect(s.loadError).toContain('bad token');
    expect(session.redirect).not.toHaveBeenCalled();
  });

  it('a second bootstrap closes the first stream before opening its own', async () => {
    route();
    await bootstrap();
    const first = FakeES.urls.length;
    const firstStream = FakeES.instances[0]!;
    expect(firstStream.readyState).not.toBe(FakeES.CLOSED);
    const second = bootstrap();
    expect(firstStream.readyState).toBe(FakeES.CLOSED);
    await second;
    expect(FakeES.urls.length).toBe(first + 1);
    expect(firstStream.readyState).toBe(FakeES.CLOSED);
    expect(useStore.getState().loadState).toBe('ready');
  });

  it('follows the 401 redirect instead of erroring', async () => {
    route({ tasks: () => json({ status: 401, code: 'NO_SESSION', detail: 'x' }, 401) });
    await bootstrap();
    expect(session.redirect).toHaveBeenCalledTimes(1);
    expect(useStore.getState().loadState).toBe('loading');
    expect(useStore.getState().loadError).toBeNull();
  });
});
