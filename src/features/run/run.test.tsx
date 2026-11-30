import { act, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '../../api/client';
import type { RigEvent, TaskDetail, TaskEventsPage } from '../../api/types';
import { emitTransition, resetStore, useStore } from '../../state';
import * as links from '../../links/load';
import { RunPanel } from '.';
import { buildStays } from './model';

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
});
