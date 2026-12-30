import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { api } from '../../api/client';
import type { RigEvent, TaskDetail, TaskEventsPage } from '../../api/types';
import { emitTransition, resetStore, useStore } from '../../state';
import * as links from '../../links/load';
import { RunPanel } from '.';
import { buildStays } from './model';
import { useRun } from './useRun';

const T0 = Date.parse('2026-11-30T08:00:00.000Z');
const at = (m: number) => new Date(T0 + m * 60_000).toISOString();
const NOW = new Date(T0 + 200 * 60_000);

let n = 0;
const tr = (m: number, from: string, to: string, extra: object = {}, actor = 'ada'): RigEvent => {
  n++;
  return {
    v: 1,
    id: `e${n}`,
    seq: n,
    time: at(m),
    actor,
    kind: 'transition',
    data: { from, to, ...extra },
  };
};
const created = (): RigEvent => ({
  v: 1,
  id: 'e0',
  seq: 0,
  time: at(0),
  actor: 'ada',
  kind: 'created',
  data: { state: 'planned' },
});

function history(): RigEvent[] {
  n = 0;
  return [
    created(),
    tr(10, 'planned', 'implementing'),
    tr(60, 'implementing', 'reviewed', { sha: 'abcdef123456' }, 'ben'),
    tr(90, 'reviewed', 'implementing', { reason: 'fix findings' }),
  ];
}

const detail = (over: Partial<TaskDetail> = {}): TaskDetail => ({
  id: 't1',
  repo: 'r',
  short: 't1',
  slug: 't1',
  title: 'Build the thing',
  state: 'implementing',
  previous: 'reviewed',
  workflow: { name: 'default', version: 1 },
  parent: null,
  external: 'jira:PROJ-9',
  pr: { number: 12, url: 'https://example.test/pr/12' },
  openFindings: 2,
  openBlocking: 0,
  rounds: 3,
  developers: ['ada'],
  created: at(0),
  updated: at(90),
  ingestedAt: at(90),
  href: '',
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  resetStore();
  vi.spyOn(links, 'loadLinkConfig').mockResolvedValue({
    trackers: { jira: 'https://jira.test/browse/{key}' },
    prs: { byRepo: {} },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('buildStays', () => {
  it('AC1 orders stays, numbers visits and leaves the last open', () => {
    const stays = buildStays(history(), NOW, ['merged']);
    expect(stays.map((s) => [s.state, s.visit])).toEqual([
      ['planned', 1],
      ['implementing', 1],
      ['reviewed', 1],
      ['implementing', 2],
    ]);
    expect(stays.map((s) => s.durationSeconds)).toEqual([600, 3000, 1800, 110 * 60]);
    expect(stays[3]!.leftAt).toBeNull();
    expect(stays[2]!.via?.sha).toBe('abcdef123456');
  });

  it('AC1 starts at the first transition from when there is no created state', () => {
    const stays = buildStays(history().slice(1), NOW, []);
    expect(stays[0]!.state).toBe('planned');
    expect(stays).toHaveLength(4);
  });

  it('AC1 closes the last stay of a merged task', () => {
    const ev = [...history(), tr(100, 'implementing', 'merged')];
    const stays = buildStays(ev, NOW, ['merged']);
    expect(stays[stays.length - 1]!.state).toBe('merged');
    expect(stays[stays.length - 1]!.leftAt).not.toBeNull();
  });
});

function mockApi(pages: RigEvent[][], d: TaskDetail = detail()) {
  const getTaskEvents = vi.spyOn(api, 'getTaskEvents').mockImplementation(async (_i, _r, q) => {
    const idx = q?.cursor ? Number(q.cursor) : 0;
    return {
      items: pages[idx]! as unknown as TaskEventsPage['items'],
      next: idx + 1 < pages.length ? String(idx + 1) : null,
    };
  });
  vi.spyOn(api, 'getTask').mockResolvedValue(d);
  return getTaskEvents;
}

async function renderRun() {
  useStore.getState().setRunTask('r/t1');
  render(<RunPanel />);
  await waitFor(() => expect(screen.getAllByTestId('run-box').length).toBeGreaterThan(0));
}

describe('RunPanel', () => {
  it('shows the empty hint with no task', () => {
    render(<RunPanel />);
    expect(screen.getByText('Pick a task to see its run')).toBeInTheDocument();
  });

  it('AC2 renders a box per stay, dashes only fix-loop connectors and labels reasons', async () => {
    mockApi([history()]);
    await renderRun();
    expect(screen.getAllByTestId('run-box')).toHaveLength(4);
    const links = screen.getAllByTestId('run-connector');
    expect(links.map((l) => l.getAttribute('data-dashed'))).toEqual(['false', 'false', 'true']);
    expect(within(links[2]!).getByText('fix findings')).toBeInTheDocument();
    expect(screen.getByText('round 2')).toBeInTheDocument();
    expect(screen.getByText('abcdef1')).toBeInTheDocument();
  });

  it('renders with loaded workflows without looping', async () => {
    useStore.setState({
      workflows: [
        {
          name: 'default',
          version: 1,
          states: [{ name: 'merged', final: true, count: 0 }],
          edges: [],
        },
      ],
    });
    mockApi([history()]);
    await renderRun();
    expect(screen.getAllByTestId('run-box')).toHaveLength(4);
  });

  it('AC3 marks only the open stay as current', async () => {
    mockApi([history()]);
    await renderRun();
    const boxes = screen.getAllByTestId('run-box');
    expect(boxes.map((b) => b.getAttribute('data-current'))).toEqual([null, null, null, 'true']);
  });

  it('AC4 shows the title, tracker chip and PR chip', async () => {
    mockApi([history()]);
    await renderRun();
    await screen.findByText('Build the thing');
    await waitFor(() =>
      expect(screen.getByText('PROJ-9').closest('a')).toHaveAttribute(
        'href',
        'https://jira.test/browse/PROJ-9',
      ),
    );
    expect(document.querySelector('.run-head [data-link="pr"]')).toHaveTextContent('#12');
  });

  it('AC4 omits the PR chip when pr is unset', async () => {
    mockApi([history()], detail({ pr: undefined }));
    await renderRun();
    await screen.findByText('Build the thing');
    expect(document.querySelector('.run-head [data-link="pr"]')).toBeNull();
  });

  it('AC5 follows every page', async () => {
    const h = history();
    const spy = mockApi([[h[0]!, h[1]!], [h[2]!], [h[3]!]]);
    useStore.getState().setRunTask('r/t1');
    render(<RunPanel />);
    await waitFor(() => expect(screen.getAllByTestId('run-box')).toHaveLength(4));
    expect(spy).toHaveBeenCalledTimes(3);
  });

  const emit = (key: 'r/t1' | 'r/other', from: string, to: string, id: string) =>
    act(() =>
      emitTransition({
        key,
        workflow: 'default',
        from,
        to,
        developer: 'ben',
        at: at(150),
        cursor: id,
        seq: 100,
        eventId: id,
      }),
    );

  it('AC6 appends a live transition and moves the marker without refetching', async () => {
    const spy = mockApi([history()]);
    await renderRun();
    emit('r/t1', 'implementing', 'verified', 'live-1');
    const boxes = screen.getAllByTestId('run-box');
    expect(boxes).toHaveLength(5);
    expect(boxes.map((b) => b.getAttribute('data-current'))).toEqual([
      null,
      null,
      null,
      null,
      'true',
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('AC6 ignores other tasks and duplicate event ids', async () => {
    mockApi([history()]);
    await renderRun();
    emit('r/other', 'implementing', 'verified', 'live-2');
    expect(screen.getAllByTestId('run-box')).toHaveLength(4);
    emit('r/t1', 'implementing', 'verified', 'e3');
    expect(screen.getAllByTestId('run-box')).toHaveLength(4);
  });

  const stored = (e: RigEvent) =>
    ({ cursor: e.id, item: {}, event: e }) as unknown as ReturnType<
      typeof useStore.getState
    >['events'][number];
  const fullLive = (id: string): RigEvent => ({
    v: 1,
    id,
    seq: 100,
    time: at(150),
    actor: 'implementer',
    kind: 'transition',
    data: {
      from: 'implementing',
      to: 'reviewed',
      reason: 'fix findings',
      sha: '1234567890ab',
      pr: { number: 77, url: 'https://example.test/pr/77' },
    },
  });
  const lastBox = () => screen.getAllByTestId('run-box').at(-1)!;
  const avatarOf = (b: HTMLElement) => b.querySelector('.ui-avatar')!.getAttribute('title');

  it('AC8 takes a live box from the full store event, else from the message', async () => {
    mockApi([history()]);
    await renderRun();
    act(() => useStore.setState({ events: [stored(fullLive('live-3'))] }));
    emit('r/t1', 'implementing', 'reviewed', 'live-3');
    expect(screen.getAllByTestId('run-box')).toHaveLength(5);
    expect(within(lastBox()).getByText('1234567')).toBeInTheDocument();
    expect(lastBox().textContent).toContain('#77');
    expect(avatarOf(lastBox())).toBe('implementer');
    const conns = screen.getAllByTestId('run-connector');
    expect(within(conns.at(-1)!).getByText('fix findings')).toBeInTheDocument();
    // absent from the buffer: the message's values
    emit('r/t1', 'reviewed', 'verified', 'live-4');
    expect(avatarOf(lastBox())).toBe('ben');
    expect(lastBox().querySelector('.run-sha')).toBeNull();
  });

  it('AC9 lets a full copy win over a thin live copy, whichever arrives first', async () => {
    // thin live copy first, full copy arrives later in the store buffer
    mockApi([history()]);
    await renderRun();
    emit('r/t1', 'implementing', 'reviewed', 'live-5');
    expect(lastBox().querySelector('.run-sha')).toBeNull();
    act(() => useStore.setState({ events: [stored(fullLive('live-5'))] }));
    expect(screen.getAllByTestId('run-box')).toHaveLength(5);
    expect(within(lastBox()).getByText('1234567')).toBeInTheDocument();
    expect(avatarOf(lastBox())).toBe('implementer');
    const conns = screen.getAllByTestId('run-connector');
    expect(within(conns.at(-1)!).getByText('fix findings')).toBeInTheDocument();
  });

  it('AC9 lets a full page copy win when the thin copy arrived first', async () => {
    const h = history();
    const full = fullLive('live-6');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(api, 'getTask').mockResolvedValue(detail());
    vi.spyOn(api, 'getTaskEvents').mockImplementation(async () => {
      await gate;
      return { items: [...h, full] as unknown as TaskEventsPage['items'], next: null };
    });
    useStore.getState().setRunTask('r/t1');
    render(<RunPanel />);
    emit('r/t1', 'implementing', 'reviewed', 'live-6');
    release();
    await waitFor(() => expect(screen.getAllByTestId('run-box')).toHaveLength(5));
    expect(within(lastBox()).getByText('1234567')).toBeInTheDocument();
    expect(avatarOf(lastBox())).toBe('implementer');
  });

  it('AC9 keeps the full page copy when a thin copy arrives after it', async () => {
    const h = history();
    mockApi([[...h, fullLive('live-7')]]);
    await renderRun();
    expect(screen.getAllByTestId('run-box')).toHaveLength(5);
    emit('r/t1', 'implementing', 'reviewed', 'live-7');
    expect(screen.getAllByTestId('run-box')).toHaveLength(5);
    expect(within(lastBox()).getByText('1234567')).toBeInTheDocument();
    expect(avatarOf(lastBox())).toBe('implementer');
  });

  it('AC10 header state follows the store row; other fields follow the detail; refetches detail', async () => {
    const spy = mockApi([[...history(), tr(100, 'implementing', 'verified')]]);
    const getTask = vi.mocked(api.getTask);
    useStore.setState({
      tasks: new Map([['r/t1', detail({ state: 'verified', title: 'Stale' })]]),
    });
    await renderRun();
    await screen.findByText('Build the thing');
    expect(document.querySelector('.run-head')!.textContent).toContain('verified');
    expect(document.querySelector('.run-head')!.textContent).not.toContain('Stale');
    expect(document.querySelector('.run-head')!.textContent).not.toContain('implementing');
    expect(getTask).toHaveBeenCalledTimes(1);
    emit('r/t1', 'implementing', 'verified', 'live-8');
    expect(getTask).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('AC11 reloads the history once when the store state differs from the open stay', async () => {
    const h = history();
    const extra = tr(120, 'implementing', 'verified');
    const getEvents = vi.spyOn(api, 'getTaskEvents');
    let calls = 0;
    getEvents.mockImplementation(async () => {
      calls++;
      const items = calls === 1 ? h : [...h, extra];
      return { items: items as unknown as TaskEventsPage['items'], next: null };
    });
    vi.spyOn(api, 'getTask').mockResolvedValue(detail());
    useStore.setState({ tasks: new Map([['r/t1', detail({ state: 'verified' })]]) });
    await renderRun();
    await waitFor(() => expect(screen.getAllByTestId('run-box')).toHaveLength(5));
    expect(getEvents).toHaveBeenCalledTimes(2);
    expect(lastBox().getAttribute('data-state')).toBe('verified');
  });

  it('AC11 does not reload when the states match', async () => {
    const spy = mockApi([history()]);
    useStore.setState({ tasks: new Map([['r/t1', detail({ state: 'implementing' })]]) });
    await renderRun();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('AC12 buildStays marks a gap where from differs from the open stay', () => {
    n = 0;
    const ev = [created(), tr(10, 'planned', 'implementing'), tr(20, 'reviewed', 'verified')];
    const stays = buildStays(ev, NOW, []);
    expect(stays.map((s) => s.gap)).toEqual([false, false, true]);
  });

  it('AC12 the panel shows the gap marker', async () => {
    n = 0;
    mockApi([[created(), tr(10, 'planned', 'implementing'), tr(20, 'reviewed', 'verified')]]);
    await renderRun();
    const links = screen.getAllByTestId('run-connector');
    expect(links.map((l) => l.getAttribute('data-gap'))).toEqual([null, 'true']);
  });

  it('AC12 shows a truncation notice at the event cap', async () => {
    const page = (i: number): RigEvent[] =>
      Array.from({ length: 1000 }, (_, k) => ({
        v: 1,
        id: `p${i}-${k}`,
        seq: i * 1000 + k + 1,
        time: at(1),
        actor: 'ada',
        kind: 'note' as const,
        data: {},
      }));
    const pages = [0, 1, 2, 3, 4, 5].map(page);
    pages[0] = [created(), ...pages[0]!.slice(1)];
    const spy = mockApi(pages);
    useStore.getState().setRunTask('r/t1');
    render(<RunPanel />);
    await screen.findByTestId('run-truncated');
    expect(spy).toHaveBeenCalledTimes(5);
  });

  it('AC12 shows a failed-page notice', async () => {
    const h = history();
    vi.spyOn(api, 'getTask').mockResolvedValue(detail());
    vi.spyOn(api, 'getTaskEvents').mockImplementation(async (_i, _r, q) => {
      if (q?.cursor) throw new Error('boom');
      return { items: h as unknown as TaskEventsPage['items'], next: '1' };
    });
    useStore.getState().setRunTask('r/t1');
    render(<RunPanel />);
    await screen.findByTestId('run-failed-page');
    expect(screen.queryByTestId('run-truncated')).toBeNull();
  });

  it('AC13 uses the task own workflow for final states', async () => {
    const ev = [...history(), tr(100, 'implementing', 'shipped')];
    useStore.setState({
      workflows: [
        {
          name: 'default',
          version: 1,
          states: [{ name: 'shipped', final: false, count: 0 }],
          edges: [],
        },
        {
          name: 'other',
          version: 1,
          states: [{ name: 'shipped', final: true, count: 0 }],
          edges: [],
        },
      ],
    });
    mockApi([ev]);
    await renderRun();
    expect(lastBox().getAttribute('data-state')).toBe('shipped');
    expect(lastBox().getAttribute('data-current')).toBe('true');
  });
});

describe('useRun live usage events', () => {
  const usage = (id: string, task = 't1') => {
    const event: RigEvent = {
      v: 1,
      id,
      seq: 200,
      time: at(150),
      actor: 'implementer',
      kind: 'usage',
      data: {},
    };
    const item = {
      repo: 'r',
      task,
      developer: 'ada',
      clone: 'c',
      receivedAt: at(150),
      event,
    };
    return { cursor: id, item, event };
  };
  const arrive = (...rows: ReturnType<typeof usage>[]) =>
    act(() => useStore.setState((s) => ({ events: [...rows, ...s.events] })));

  async function loaded(d: TaskDetail) {
    mockApi([history()], d);
    const hook = renderHook(() => useRun('r/t1'));
    // Not waitFor: with setInterval faked it only rechecks when the DOM changes.
    await act(async () => {});
    expect(hook.result.current).toMatchObject({ loading: false, detail: { id: 't1' } });
    const getTask = vi.mocked(api.getTask);
    // Hold the reload open, so what the event itself did to the detail stays visible.
    getTask.mockReturnValue(new Promise<TaskDetail>(() => {}));
    getTask.mockClear();
    return { ...hook, getTask };
  }

  it('AC2 reloads nothing for another task and once for a batch', async () => {
    const { getTask } = await loaded(detail());
    arrive(usage('u-other', 'other'));
    expect(getTask).not.toHaveBeenCalled();
    arrive(usage('u-1'), usage('u-2'));
    expect(getTask).toHaveBeenCalledTimes(1);
  });

  it('AC3 keeps the review information of a task without workflow checks', async () => {
    const attention = { v: 1, reason: 'waiting on review' };
    const { result, getTask } = await loaded(detail({ attention }));
    arrive(usage('u-3'));
    expect(getTask).toHaveBeenCalledTimes(1);
    expect(result.current?.detail?.attention).toEqual(attention);
  });

  it('AC3 treats a task with workflow checks as before', async () => {
    const attention = { v: 1, reason: 'waiting on review' };
    const { result, getTask } = await loaded(detail({ attention, guidance: {} }));
    arrive(usage('u-4'));
    expect(getTask).toHaveBeenCalledTimes(1);
    expect(result.current?.detail?.guidance).toBeNull();
    expect(result.current?.detail?.attention).toEqual(attention);
  });
});
