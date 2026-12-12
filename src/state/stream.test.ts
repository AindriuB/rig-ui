import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { developersFixture, tasksFixture } from '../api/fixtures';
import { taskKey, type FeedItem, type RigEvent } from '../api/types';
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
  frame(id: string, item: FeedItem) {
    this.onmessage?.({ data: JSON.stringify(item), lastEventId: id } as MessageEvent<string>);
  }
  fail() {
    this.readyState = FakeES.CLOSED;
    this.onerror?.();
  }
}

const task = tasksFixture.find((t) => t.state === 'implementing')!;
const key = taskKey(task.repo, task.id);

const item = (over: Partial<RigEvent> & { kind: RigEvent['kind'] }, dev = 'cyd'): FeedItem => ({
  repo: task.repo,
  task: task.id,
  developer: dev,
  clone: 'c',
  receivedAt: '2026-11-30T12:00:05Z',
  event: {
    v: 1,
    id: 'e',
    seq: 1,
    time: '2026-11-30T12:00:00Z',
    actor: dev,
    data: {},
    ...over,
  } as RigEvent,
});
const transition = (dev = 'cyd') =>
  item({ kind: 'transition', data: { from: 'implementing', to: 'reviewed' } }, dev);

const last = () => FakeES.instances.at(-1)!;
const store = () => useStore.getState();

beforeEach(() => {
  vi.useFakeTimers();
  FakeES.instances = [];
  vi.stubGlobal('EventSource', FakeES);
  resetStore();
  useStore.setState({
    tasks: new Map([[key, task]]),
    developers: developersFixture,
  });
});
afterEach(() => {
  closeStream();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('stream', () => {
  it('applies a transition frame', () => {
    store().setPaused(false);
    const seen: unknown[] = [];
    const off = transitions$.subscribe((t) => seen.push(t));
    last().frame('c1', transition());
    off();
    const s = store();
    expect(last().url).toBe('/api/v1/events/stream');
    expect(s.cursor).toBe('c1');
    expect(s.events).toHaveLength(1);
    expect(s.lastEventAt.get('cyd')).toBe('2026-11-30T12:00:00Z');
    expect(s.lastActor.get(key)).toBe('cyd');
    expect(s.tasks.get(key)).toMatchObject({ state: 'reviewed', previous: 'implementing' });
    expect(s.stateSince.get(key)).toBe('2026-11-30T12:00:00Z');
    expect(s.streamStatus).toBe('live');
    expect(seen).toEqual([
      {
        key,
        workflow: 'default',
        from: 'implementing',
        to: 'reviewed',
        developer: 'cyd',
        at: '2026-11-30T12:00:00Z',
        cursor: 'c1',
        seq: 1,
        eventId: 'e',
      },
    ]);
  });

  it('falls back to receivedAt when the event has no time', () => {
    store().setPaused(false);
    const it = transition();
    (it.event as { time: string }).time = '';
    last().frame('c1', it);
    expect(store().lastEventAt.get('cyd')).toBe('2026-11-30T12:00:05Z');
  });

  it('dedupes on cursor', () => {
    store().setPaused(false);
    const seen: unknown[] = [];
    transitions$.subscribe((t) => seen.push(t));
    last().frame('c1', transition());
    last().frame('c1', transition());
    expect(store().events).toHaveLength(1);
    expect(seen).toHaveLength(1);
  });

  it('caps events at 500, newest first', () => {
    store().setPaused(false);
    for (let i = 0; i < 510; i++) last().frame(`c${i}`, item({ kind: 'note' }));
    expect(store().events).toHaveLength(500);
    expect(store().events[0]!.cursor).toBe('c509');
  });

  it('fetches an unknown task once and adds it', async () => {
    vi.useRealTimers();
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ...task, id: 'zz', findings: [] }), { status: 200 }),
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    store().setPaused(false);
    const unknown = { ...item({ kind: 'note' }), task: 'zz' };
    last().frame('c1', unknown);
    last().frame('c2', unknown);
    await vi.waitFor(() => expect(store().tasks.has(taskKey(task.repo, 'zz'))).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/v1/tasks/zz?repo=${task.repo}`);
  });

  it('reconnects with doubling backoff capped at 30s and ?since=cursor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })),
    );
    store().setPaused(false);
    last().frame('c9', item({ kind: 'note' }));
    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      const n = FakeES.instances.length;
      last().fail();
      expect(store().streamStatus).toBe('down');
      let waited = 0;
      while (FakeES.instances.length === n) {
        await vi.advanceTimersByTimeAsync(1000);
        for (let k = 0; k < 5; k++) await Promise.resolve();
        waited += 1000;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(last().url).toBe('/api/v1/events/stream?since=c9');
    last().onopen?.();
    expect(store().streamStatus).toBe('live');
  });

  it('an error while the browser is still retrying creates no new EventSource', () => {
    store().setPaused(false);
    const n = FakeES.instances.length;
    last().readyState = 0;
    last().onerror?.();
    vi.advanceTimersByTime(60_000);
    expect(FakeES.instances).toHaveLength(n);
    expect(store().streamStatus).toBe('down');
    last().onopen?.();
    expect(store().streamStatus).toBe('live');
  });

  it('pauses and resumes from the cursor', () => {
    store().setPaused(false);
    last().frame('c1', item({ kind: 'note' }));
    const first = last();
    store().setPaused(true);
    expect(store().streamStatus).toBe('paused');
    expect(first.readyState).toBe(2);
    store().setPaused(false);
    expect(last()).not.toBe(first);
    expect(last().url).toBe('/api/v1/events/stream?since=c1');
    expect(store().streamStatus).toBe('connecting');
  });
});

it('retains the in-flight review read across notes and concurrent workflow checks', async () => {
  const { api } = await import('../api/client');
  const { taskDetailFixture } = await import('../api/fixtures');
  const attention = { waitingOnViewer: true };
  const get = vi
    .spyOn(api, 'getTask')
    .mockResolvedValue({ ...taskDetailFixture, ...task, attention });
  try {
    useStore.setState({ tasks: new Map([[key, { ...task, guidance: {} }]]) });
    store().setPaused(false);
    last().frame('c1', item({ kind: 'field', data: { name: 'reviewRequest', value: 'request' } }));
    last().frame('c2', item({ kind: 'note', seq: 2, id: 'note2', data: { text: 'update' } }));
    const guidance = { action: 'review' };
    useStore.setState({ tasks: new Map([[key, { ...store().tasks.get(key)!, guidance }]]) });
    await vi.advanceTimersByTimeAsync(0);
    expect(store().tasks.get(key)).toMatchObject({ attention, guidance });
  } finally {
    get.mockRestore();
  }
});
