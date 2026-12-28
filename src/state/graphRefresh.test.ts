import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { session } from '../api/client';
import { tasksFixture, workflowsFixture } from '../api/fixtures';
import type { FeedItem, TaskSummary, WorkflowGraph } from '../api/types';
import { bootstrap, refreshTasks } from './bootstrap';
import { emitTransition, resetStore, useStore } from './store';
import { applyFrame, closeStream } from './stream';
import { edgeId, workflowChoices } from './workflows';

class FakeES {
  static CLOSED = 2;
  onopen: (() => void) | null = null;
  onmessage = null;
  onerror = null;
  readyState = 0;
  constructor() {
    queueMicrotask(() => this.onopen?.());
  }
  close() {
    this.readyState = FakeES.CLOSED;
  }
}

const v = (version: number): WorkflowGraph => ({ ...workflowsFixture[0]!, version });
const onVersion = (id: string, version: number): TaskSummary => ({
  ...tasksFixture[0]!,
  id,
  workflow: { name: 'default', version },
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const maps = (...items: WorkflowGraph[]) => json({ items });
const failed = () => json({ status: 500, code: 'X', detail: '' }, 500);

// Each read of /workflows takes the next queued answer; `held` answers wait.
let answers: (Response | Promise<Response>)[];
let reads: number;
let listed: TaskSummary[];
let detail: TaskSummary;

function held() {
  let send!: (r: Response) => void;
  answers.push(new Promise<Response>((r) => (send = r)));
  return (r: Response) => send(r);
}

beforeEach(() => {
  resetStore();
  answers = [];
  reads = 0;
  listed = [onVersion('one', 1)];
  vi.stubGlobal('EventSource', FakeES);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = new URL(url, 'http://x').pathname;
      if (path === '/api/v1/workflows') {
        reads++;
        return answers.shift() ?? failed();
      }
      if (path === '/api/v1/tasks') return json({ items: listed, next: null });
      if (path.startsWith('/api/v1/tasks/')) return json(detail);
      return json({ items: [] });
    }),
  );
  session.redirect = vi.fn() as unknown as typeof session.redirect;
  session.redirecting = false;
});
afterEach(() => {
  closeStream();
  vi.unstubAllGlobals();
});

const store = () => useStore.getState();
const graphs = () => store().workflows as WorkflowGraph[];
const tick = () => new Promise((r) => setTimeout(r));
const shown = () =>
  Object.fromEntries(
    [...workflowChoices(graphs(), store().tasks.values())].map(([k, g]) => [k, g?.version ?? null]),
  );

async function start(...items: WorkflowGraph[]) {
  answers.push(maps(...items));
  await bootstrap();
  reads = 0;
}

async function arrive(id: string, version: number) {
  detail = onVersion(id, version);
  applyFrame(`c-${id}`, {
    repo: detail.repo,
    task: id,
    developer: 'cyd',
    clone: 'c',
    receivedAt: '2026-11-30T12:00:00Z',
    event: { v: 1, id, seq: 1, time: '2026-11-30T12:00:00Z', kind: 'note', data: {} },
  } as unknown as FeedItem);
  await tick();
}

const countMove = () =>
  emitTransition({
    key: `${tasksFixture[0]!.repo}/one`,
    workflow: 'default',
    from: 'planned',
    to: 'implementing',
    developer: 'cyd',
    at: '2026-11-30T12:00:00Z',
    cursor: 'm',
    seq: 1,
    eventId: 'm',
  });
const liveCounts = () => [...store().liveEdgeCounts.values()].map((m) => [...m]);
const oneMove = [[[edgeId('planned', 'implementing'), 1]]];

describe('workflow graph refresh', () => {
  it('reads the maps when a live task arrives on a missing version', async () => {
    await start(v(1));
    answers.push(maps(v(2), v(1)));
    await arrive('two', 2);
    expect(reads).toBe(1);
    expect(shown()).toEqual({ 'default v2': 2, 'default v1': 1 });
  });

  it('reads the maps when refreshTasks brings in a missing version', async () => {
    await start(v(1));
    answers.push(maps(v(2), v(1)));
    listed = [...listed, onVersion('two', 2)];
    await refreshTasks();
    await tick();
    expect(reads).toBe(1);
    expect(shown()).toEqual({ 'default v2': 2, 'default v1': 1 });
  });

  it('asks once when HQ never returns the version', async () => {
    await start(v(1));
    answers.push(maps(v(1)));
    await arrive('two', 2);
    await arrive('three', 2);
    expect(reads).toBe(1);
  });

  it('reads nothing for an unversioned v0 task or while maps are unavailable', async () => {
    listed = [onVersion('one', 0)];
    await start({ ...v(1), version: null });
    await arrive('zero', 0);
    expect(reads).toBe(0);
    answers.push(json({ status: 404, code: 'NOT_FOUND', detail: '' }, 404));
    await bootstrap();
    reads = 0;
    await arrive('two', 2);
    expect(reads).toBe(0);
  });

  it('changes nothing and does not retry when the read fails or is unavailable', async () => {
    await start(v(1));
    countMove();
    const before = graphs();
    answers.push(failed());
    await arrive('two', 2);
    await arrive('three', 2);
    expect(reads).toBe(1);
    answers.push(json({ status: 404, code: 'NOT_FOUND', detail: '' }, 404));
    await arrive('four', 3);
    expect(reads).toBe(2);
    expect(graphs()).toBe(before);
    expect(liveCounts()).toEqual(oneMove);
  });

  it('allows one new attempt after a full load', async () => {
    await start(v(1));
    await arrive('two', 2);
    await start(v(1));
    await arrive('three', 2);
    await arrive('four', 2);
    expect(reads).toBe(1);
  });

  it('reads once more for a version that goes missing during a read', async () => {
    await start(v(1));
    const send = held();
    answers.push(maps(v(3), v(2), v(1)));
    await arrive('two', 2);
    await arrive('three', 3);
    expect(reads).toBe(1);
    send(maps(v(2), v(1)));
    await tick();
    expect(reads).toBe(2);
    expect(shown()).toEqual({ 'default v3': 3, 'default v2': 2, 'default v1': 1 });
  });

  it('drops live counts that the new server counts already include', async () => {
    await start(v(1));
    countMove();
    expect(liveCounts()).toEqual(oneMove);
    const seen: number[] = [];
    const off = useStore.subscribe((s, prev) => {
      if (s.workflows !== prev.workflows) seen.push(s.liveEdgeCounts.size);
    });
    answers.push(maps(v(2), v(1)));
    await arrive('two', 2);
    off();
    expect(seen).toEqual([0]);
  });

  it('drops an answer that arrives after a newer full load has started', async () => {
    await start(v(1));
    const send = held();
    await arrive('two', 2);
    const newer = held();
    const loading = bootstrap();
    await tick();
    const before = graphs();
    send(maps(v(2), v(1)));
    await tick();
    expect(graphs()).toBe(before);
    newer(maps(v(1)));
    await loading;
  });

  it('keeps sibling graphs when HQ already counts per version', async () => {
    await start(v(2), v(1));
    await arrive('three', 3);
    expect(shown()).toEqual({ 'default v2': 2, 'default v1': 1, 'default v3': null });
    const truncated = workflowChoices(graphs(), store().tasks.values(), true);
    expect([...truncated.values()]).toEqual([null, null, null]);
  });
});
