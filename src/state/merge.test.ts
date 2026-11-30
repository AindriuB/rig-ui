import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { session } from '../api/client';
import {
  developersFixture,
  flowStatesFixture,
  reposFixture,
  tasksFixture,
  teamsFixture,
} from '../api/fixtures';
import { taskKey, type FeedItem, type RigEvent, type TaskSummary } from '../api/types';
import { bootstrap } from './bootstrap';
import { resetStore, transitions$, useStore } from './store';
import { closeStream } from './stream';

class FakeES {
  static CLOSED = 2;
  static instances: FakeES[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((m: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeES.instances.push(this);
  }
  close() {
    this.readyState = FakeES.CLOSED;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  frame(id: string, item: FeedItem) {
    this.onmessage?.({ data: JSON.stringify(item), lastEventId: id } as MessageEvent<string>);
  }
  fail(closed = true) {
    this.readyState = closed ? FakeES.CLOSED : 0;
    this.onerror?.();
  }
}
const es = () => FakeES.instances.at(-1)!;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
interface Deferred {
  resolve: (r: Response) => void;
  promise: Promise<Response>;
}
const defer = (): Deferred => {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { resolve, promise };
};

const T0 = '2026-11-30T10:00:00Z';
const T1 = '2026-11-30T10:01:00Z';
const T2 = '2026-11-30T10:02:00Z';
const repo = tasksFixture[0]!.repo;
const mk = (id: string, state: string): TaskSummary => ({
  ...tasksFixture[0]!,
  id,
  state,
  updated: T0,
});
const fi = (
  task: string | null,
  seq: number,
  kind: string,
  data: unknown,
  time = T1,
  dev = 'cyd',
): FeedItem => ({
  repo,
  task,
  developer: dev,
  clone: 'c',
  receivedAt: time,
  event: { v: 1, id: `e${seq}`, seq, time, actor: dev, kind, data } as RigEvent,
});
const tr = (task: string, seq: number, from: string, to: string, time = T1) =>
  fi(task, seq, 'transition', { from, to }, time);

interface Env {
  pages: Deferred[];
  taskGets: Map<string, Deferred[]>;
  urls: string[];
  me: () => Response;
  devs: unknown;
}
let env: Env;
let emits: { key: string; cursor: string; seq: number; eventId: string; to: string }[];

function setupFetch(auto?: TaskSummary[]) {
  env = {
    pages: [],
    taskGets: new Map(),
    urls: [],
    me: () => json({ subject: 'ada', name: 'Ada' }),
    devs: developersFixture,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      env.urls.push(url);
      const u = new URL(url, 'http://x');
      const m = /^\/api\/v1\/tasks\/(.+)$/.exec(u.pathname);
      if (m) {
        const d = defer();
        const id = m[1]!;
        env.taskGets.set(id, [...(env.taskGets.get(id) ?? []), d]);
        return d.promise;
      }
      switch (u.pathname) {
        case '/api/v1/tasks': {
          if (auto) return Promise.resolve(json({ items: auto, next: null }));
          const d = defer();
          env.pages.push(d);
          return d.promise;
        }
        case '/api/v1/developers':
          return Promise.resolve(json({ items: env.devs }));
        case '/api/v1/teams':
          return Promise.resolve(json({ items: teamsFixture }));
        case '/api/v1/repos':
          return Promise.resolve(json({ items: reposFixture }));
        case '/auth/me':
          return Promise.resolve(env.me());
        case '/api/v1/metrics/flow/states':
          return Promise.resolve(json(flowStatesFixture));
        case '/healthz':
        case '/api/healthz':
          return Promise.resolve(json({ version: '1' }));
      }
      return Promise.resolve(json({ status: 404, code: 'NOT_FOUND', detail: '' }, 404));
    }),
  );
}
const page = (items: TaskSummary[]) => json({ items, next: null });
const tasksSent = () => env.urls.filter((u) => u.startsWith('/api/v1/tasks?')).length;
const getsOf = (id: string) => env.urls.filter((u) => u.startsWith(`/api/v1/tasks/${id}?`)).length;
const store = () => useStore.getState();
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** Bootstrap to ready with `items` as the only page. */
async function ready(items: TaskSummary[]) {
  const p = bootstrap();
  es().open();
  await vi.waitFor(() => expect(env.pages).toHaveLength(1));
  env.pages[0]!.resolve(page(items));
  await p;
  expect(store().loadState).toBe('ready');
}
const detail = (id: string, state: string) => json({ ...mk(id, state), findings: [] });
const resolveGet = async (id: string, n: number, state: string) => {
  await vi.waitFor(() => expect(env.taskGets.get(id)?.length ?? 0).toBeGreaterThan(n));
  env.taskGets.get(id)![n]!.resolve(detail(id, state));
};

let off: () => void;
beforeEach(() => {
  resetStore();
  FakeES.instances = [];
  vi.stubGlobal('EventSource', FakeES);
  session.redirect = vi.fn() as unknown as typeof session.redirect;
  session.redirecting = false;
  setupFetch();
  emits = [];
  off = transitions$.subscribe((t) => emits.push(t));
});
afterEach(() => {
  off();
  closeStream();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('stream/store merge', () => {
  it('S1: sends no /v1/tasks before onopen; a frame sent after the page request wins', async () => {
    const p = bootstrap();
    await flush();
    expect(tasksSent()).toBe(0);
    es().open();
    await vi.waitFor(() => expect(env.pages).toHaveLength(1));
    es().frame('c1', tr('t', 2, 'implementing', 'reviewed'));
    expect(emits).toHaveLength(0);
    env.pages[0]!.resolve(page([mk('t', 'implementing')]));
    await p;
    const key = taskKey(repo, 't');
    expect(store().tasks.get(key)!.state).toBe('reviewed');
    expect(store().stateSince.get(key)).toBe(T1);
    expect(emits).toHaveLength(1);
    expect(emits[0]).toMatchObject({ cursor: 'c1', seq: 2, eventId: 'e2', to: 'reviewed' });
  });

  it('S2: c0 buffered before page 1 is sent is covered by the snapshot', async () => {
    const p = bootstrap();
    // Hold the load: the stream opens, c0 arrives, and only then is the page sent.
    const first = es();
    first.onopen = ((orig) => () => {
      first.frame('c0', tr('t', 1, 'planned', 'implementing', T0));
      orig?.();
    })(first.onopen);
    first.open();
    await vi.waitFor(() => expect(env.pages).toHaveLength(1));
    env.pages[0]!.resolve(page([mk('t', 'implementing')]));
    await p;
    expect(store().tasks.get(taskKey(repo, 't'))!.state).toBe('implementing');
    expect(store().events.map((e) => e.cursor)).toEqual(['c0']);
    expect(emits).toHaveLength(0);
  });

  it('S3: frames queued while the GET is in flight apply over the snapshot', async () => {
    await ready([mk('t', 'planned')]);
    es().frame('c1', fi('zz', 1, 'created', {}));
    await vi.waitFor(() => expect(getsOf('zz')).toBe(1));
    es().frame('c2', tr('zz', 2, 'planned', 'implementing', T2));
    await resolveGet('zz', 0, 'planned');
    const key = taskKey(repo, 'zz');
    await vi.waitFor(() => expect(store().tasks.has(key)).toBe(true));
    expect(store().tasks.get(key)!.state).toBe('implementing');
    expect(store().stateSince.get(key)).toBe(T2);
    expect(emits).toHaveLength(1);
  });

  it('S4: the triggering frame is covered, the queued one emits', async () => {
    await ready([mk('t', 'planned')]);
    es().frame('c1', tr('zz', 1, 'planned', 'implementing'));
    await vi.waitFor(() => expect(getsOf('zz')).toBe(1));
    es().frame('c2', tr('zz', 2, 'implementing', 'reviewed', T2));
    await resolveGet('zz', 0, 'reviewed');
    const key = taskKey(repo, 'zz');
    await vi.waitFor(() => expect(store().tasks.has(key)).toBe(true));
    expect(store().tasks.get(key)!.state).toBe('reviewed');
    expect(emits).toHaveLength(1);
    expect(emits[0]).toMatchObject({ cursor: 'c2', to: 'reviewed' });
  });

  it('S5: a failed GET drops the pending entry, the next frame retries', async () => {
    await ready([mk('t', 'planned')]);
    es().frame('c1', fi('zz', 1, 'created', {}));
    await vi.waitFor(() => expect(getsOf('zz')).toBe(1));
    env.taskGets.get('zz')![0]!.resolve(json({ status: 500, code: 'BOOM', detail: 'x' }, 500));
    await flush();
    await new Promise((r) => setTimeout(r, 10));
    es().frame('c2', fi('zz', 2, 'note', {}));
    await vi.waitFor(() => expect(getsOf('zz')).toBe(2));
  });

  it('S6: an out-of-order frame refetches instead of applying', async () => {
    await ready([mk('t', 'implementing')]);
    const key = taskKey(repo, 't');
    es().frame('c1', tr('t', 7, 'implementing', 'reviewed'));
    expect(store().tasks.get(key)!.state).toBe('reviewed');
    emits.length = 0;
    es().frame('c9', tr('t', 6, 'planned', 'implementing', T2));
    await vi.waitFor(() => expect(getsOf('t')).toBe(1));
    expect(store().tasks.get(key)!.state).toBe('reviewed');
    expect(emits).toHaveLength(0);
    await resolveGet('t', 0, 'verified');
    await vi.waitFor(() => expect(store().tasks.get(key)!.state).toBe('verified'));
  });

  it('S7: a frame delivered in the drain and again live is applied once', async () => {
    const p = bootstrap();
    es().open();
    await vi.waitFor(() => expect(env.pages).toHaveLength(1));
    es().frame('c1', tr('t', 2, 'implementing', 'reviewed'));
    env.pages[0]!.resolve(page([mk('t', 'implementing')]));
    await p;
    es().frame('c1', tr('t', 2, 'implementing', 'reviewed'));
    expect(store().events.filter((e) => e.cursor === 'c1')).toHaveLength(1);
    expect(emits).toHaveLength(1);
  });

  it('S8: CLOSED after frames reconnects after 1s with since=cursor', async () => {
    await ready([mk('t', 'planned')]);
    es().frame('c1', fi(null, 1, 'note', {}));
    es().frame('c2', fi(null, 2, 'note', {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const n = FakeES.instances.length;
    es().fail();
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeES.instances).toHaveLength(n);
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(FakeES.instances).toHaveLength(n + 1));
    expect(es().url).toBe('/api/v1/events/stream?since=c2');
  });

  it('S8: CLOSED before any frame reloads under buffering', async () => {
    await ready([mk('t', 'planned')]);
    expect(store().cursor).toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const n = FakeES.instances.length;
    es().fail();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeES.instances).toHaveLength(n + 1));
    expect(es().url).toBe('/api/v1/events/stream');
    const before = tasksSent();
    es().open();
    await vi.waitFor(() => expect(tasksSent()).toBe(before + 1));
    es().frame('c1', tr('t', 2, 'planned', 'implementing'));
    expect(store().events).toHaveLength(0); // buffered until the reload drains
    env.pages[1]!.resolve(page([mk('t', 'planned')]));
    await vi.waitFor(() => expect(store().events).toHaveLength(1));
    expect(store().tasks.get(taskKey(repo, 't'))!.state).toBe('implementing');
  });

  it('S9: an error while CONNECTING makes no new EventSource; down until open', async () => {
    await ready([mk('t', 'planned')]);
    const n = FakeES.instances.length;
    es().fail(false);
    expect(store().streamStatus).toBe('down');
    await flush();
    expect(FakeES.instances).toHaveLength(n);
    es().open();
    expect(store().streamStatus).toBe('live');
  });

  it('S10: CLOSED then 401 SESSION_EXPIRED redirects once and does not reconnect', async () => {
    await ready([mk('t', 'planned')]);
    env.me = () => json({ status: 401, code: 'SESSION_EXPIRED', detail: 'x' }, 401);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const n = FakeES.instances.length;
    es().fail();
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() => expect(session.redirect).toHaveBeenCalledTimes(1));
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeES.instances).toHaveLength(n);
    expect(vi.mocked(session.redirect).mock.calls[0]![0]).toContain('/auth/login?returnTo=');
  });

  it('S10: /auth/me 200 reconnects after 1s', async () => {
    await ready([mk('t', 'planned')]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const n = FakeES.instances.length;
    es().fail();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeES.instances).toHaveLength(n + 1));
    expect(session.redirect).not.toHaveBeenCalled();
  });

  it('S11: lastEventAt never moves backwards', async () => {
    env.devs = [{ subject: 'cyd', teams: [], firstSeen: null, lastSeen: T0, lastEventAt: T2 }];
    await ready([mk('t', 'planned')]);
    expect(store().lastEventAt.get('cyd')).toBe(T2);
    es().frame('c1', fi(null, 1, 'note', {}, T1, 'cyd'));
    expect(store().lastEventAt.get('cyd')).toBe(T2);
  });

  it('a buffered frame older than the seed also leaves lastEventAt alone', async () => {
    env.devs = [{ subject: 'cyd', teams: [], firstSeen: null, lastSeen: T0, lastEventAt: T2 }];
    const p = bootstrap();
    es().open();
    es().frame('c1', fi(null, 1, 'note', {}, T1, 'cyd'));
    await vi.waitFor(() => expect(env.pages).toHaveLength(1));
    env.pages[0]!.resolve(page([]));
    await p;
    expect(store().lastEventAt.get('cyd')).toBe(T2);
  });

  it('close mid-load with a buffered frame reconnects with its cursor and keeps later frames', async () => {
    const p = bootstrap();
    es().open();
    await vi.waitFor(() => expect(env.pages).toHaveLength(1));
    es().frame('c1', tr('t', 2, 'implementing', 'reviewed'));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const n = FakeES.instances.length;
    es().fail();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeES.instances).toHaveLength(n + 1));
    expect(es().url).toContain('since=c1');
    es().open();
    await flush();
    expect(tasksSent()).toBe(1); // no reload: the buffer is intact
    es().frame('c2', tr('t', 3, 'reviewed', 'verified', T2));
    env.pages[0]!.resolve(page([mk('t', 'implementing')]));
    await p;
    expect(store().tasks.get(taskKey(repo, 't'))!.state).toBe('verified');
    expect(emits.map((e) => e.cursor)).toEqual(['c1', 'c2']);
  });

  it('a browser auto-reconnect after load with a cursor set does not reload (f-1ymn)', async () => {
    await ready([mk('t', 'planned')]);
    expect(store().cursor).toBeNull();
    es().frame('c1', tr('t', 2, 'planned', 'implementing'));
    expect(store().cursor).toBe('c1');
    const before = tasksSent();
    es().fail(false); // readyState CONNECTING: the browser retries the same source
    es().open();
    await flush();
    expect(tasksSent()).toBe(before);
    es().frame('c2', tr('t', 3, 'implementing', 'reviewed', T2));
    expect(store().tasks.get(taskKey(repo, 't'))!.state).toBe('reviewed');
    expect(emits.map((e) => e.cursor)).toEqual(['c1', 'c2']);
  });

  it('close mid-load with nothing buffered reopens without a cursor and reloads', async () => {
    const p = bootstrap();
    es().open();
    await vi.waitFor(() => expect(env.pages).toHaveLength(1));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const n = FakeES.instances.length;
    es().fail();
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(FakeES.instances).toHaveLength(n + 1));
    expect(es().url).not.toContain('since=');
    es().open();
    await vi.waitFor(() => expect(env.pages).toHaveLength(2));
    env.pages[1]!.resolve(page([mk('t', 'reviewed')]));
    await vi.waitFor(() => expect(store().loadState).toBe('ready'));
    env.pages[0]!.resolve(page([mk('t', 'planned')]));
    await p;
    expect(store().tasks.get(taskKey(repo, 't'))!.state).toBe('reviewed');
  });
});
