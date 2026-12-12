import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { api } from '../../api/client';
import type { TaskDetail, TaskSummary } from '../../api/types';
import { resetStore, tasksInState, useStore } from '../../state';
import { InspectorPanel } from '.';

const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();

function task(id: string, over: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id,
    repo: 'r',
    short: `s-${id}`,
    slug: id,
    title: `Title ${id}`,
    state: 'implementing',
    previous: null,
    workflow: { name: 'default', version: 3 },
    parent: null,
    external: null,
    openFindings: 2,
    openBlocking: 1,
    rounds: 4,
    developers: ['ada', 'ben'],
    created: ago(600),
    updated: ago(30),
    ingestedAt: ago(30),
    href: '',
    ...over,
  };
}

function load(...ts: TaskSummary[]) {
  useStore.setState({
    tasks: new Map(ts.map((t) => [`${t.repo}/${t.id}`, t])),
    stateSince: new Map(ts.map((t, i) => [`${t.repo}/${t.id}`, ago(10 + i * 100)])),
  });
}

const detail = (t: TaskSummary, over: Partial<TaskDetail> = {}): TaskDetail => ({
  ...t,
  findings: [],
  notes: [],
  children: [],
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  resetStore();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('InspectorPanel', () => {
  it('AC1 shows the hint with no selection', () => {
    render(<InspectorPanel />);
    expect(screen.getByText('Click a state or a task')).toBeInTheDocument();
  });

  it('AC2 lists a state oldest wait first and selects on click', () => {
    load(task('a'), task('b'), task('c', { state: 'planned' }));
    useStore
      .getState()
      .setSelection({ kind: 'state', workflow: 'default v3', state: 'implementing' });
    render(<InspectorPanel />);
    const rows = screen.getAllByRole('button');
    expect(rows).toHaveLength(2);
    // b has been in state longer (110m) than a (10m).
    expect(rows[0]).toHaveTextContent('Title b');
    expect(rows[1]).toHaveTextContent('Title a');
    expect(rows[0]).toHaveTextContent('1h 50m');
    fireEvent.click(rows[0]!);
    expect(useStore.getState().selection).toEqual({ kind: 'task', key: 'r/b' });
  });

  it('AC2 rows match tasksInState and show ticket key or short', () => {
    load(task('a', { external: 'jira:PROJ-9' }), task('b'));
    useStore
      .getState()
      .setSelection({ kind: 'state', workflow: 'default v3', state: 'implementing' });
    render(<InspectorPanel />);
    const want = tasksInState(useStore.getState(), 'default v3', 'implementing').map((t) => t.id);
    const rows = screen.getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual(
      want.map((id) => expect.stringContaining(`Title ${id}`)),
    );
    expect(screen.getByText('PROJ-9')).toBeInTheDocument();
    expect(screen.getByText('s-b')).toBeInTheDocument();
  });

  it('AC3 shows every row, chips, and Open run', async () => {
    const t = task('a', { external: 'jira:PROJ-1', pr: { number: 7 }, parent: 'p' });
    load(t);
    vi.spyOn(api, 'getTask').mockResolvedValue(detail(t, { children: [task('k')] }));
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    const openRun = vi.spyOn(useStore.getState(), 'openRun');
    useStore.setState({ openRun });
    render(<InspectorPanel />);
    for (const label of [
      'Repo',
      'ID',
      'State',
      'Workflow',
      'Waiting on',
      'Developers',
      'Rounds',
      'Open findings',
      'Open blocking',
      'Created',
      'Updated',
      'In state',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('default v3')).toBeInTheDocument();
    expect(screen.getByText('PROJ-1')).toHaveAttribute('data-link', 'tracker');
    expect(screen.getByText('#7')).toHaveAttribute('data-link', 'pr');
    expect(screen.getByText('p')).toBeInTheDocument();
    await screen.findByText('s-k');
    fireEvent.click(screen.getByText('s-k'));
    expect(useStore.getState().selection).toEqual({ kind: 'task', key: 'r/k' });
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    fireEvent.click(await screen.findByRole('button', { name: 'Open run' }));
    expect(openRun).toHaveBeenCalledWith('r/a');
  });

  it('keeps unavailable assessment distinct from an assessed task with no request', () => {
    load(task('a', { attention: null }));
    vi.spyOn(api, 'getTask').mockReturnValue(new Promise(() => {}));
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    render(<InspectorPanel />);
    expect(screen.getByText('Assessment unavailable')).toBeInTheDocument();
    expect(screen.queryByText('No explicit request')).toBeNull();
    act(() =>
      load(
        task('a', {
          attention: {
            v: 1,
            state: 'implementing',
            status: 'progress',
            reason: 'Working',
            waitingOnViewer: false,
          },
        }),
      ),
    );
    expect(screen.getByText('No explicit request')).toBeInTheDocument();
  });

  it('AC3 no PR chip without pr', () => {
    load(task('a'));
    vi.spyOn(api, 'getTask').mockReturnValue(new Promise(() => {}));
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    render(<InspectorPanel />);
    expect(document.querySelector('[data-link="pr"]')).toBeNull();
  });

  it('AC3 store changes re-render without refetching', () => {
    load(task('a'));
    const spy = vi.spyOn(api, 'getTask').mockReturnValue(new Promise(() => {}));
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    render(<InspectorPanel />);
    act(() => load(task('a', { title: 'Renamed' })));
    expect(screen.getByText('Renamed')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('AC4 renders findings and notes as text', async () => {
    const t = task('a');
    load(t);
    vi.spyOn(api, 'getTask').mockResolvedValue(
      detail(t, {
        findings: [
          { summary: 'Null deref <b>bold</b>', severity: 'high', status: 'open', path: 'x.ts' },
          'plain <b>str</b>',
          7,
          { other: 1 },
        ],
        notes: [{ text: 'a note', status: 'ok' }],
      }),
    );
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    const { container } = render(<InspectorPanel />);
    expect(await screen.findByText('Null deref <b>bold</b>')).toBeInTheDocument();
    expect(screen.getByText(/high · open · x\.ts/)).toBeInTheDocument();
    expect(screen.getByText(/plain <b>str<\/b>/)).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('{"other":1}')).toBeInTheDocument();
    expect(screen.getByText('a note')).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('AC5 a late response for a previous selection is never shown', async () => {
    const a = task('a');
    const b = task('b');
    load(a, b);
    let resolveA!: (d: TaskDetail) => void;
    vi.spyOn(api, 'getTask').mockImplementation((id) =>
      id === 'a'
        ? new Promise<TaskDetail>((r) => (resolveA = r))
        : Promise.resolve(detail(b, { notes: [{ text: 'note for b' }] })),
    );
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    render(<InspectorPanel />);
    act(() => useStore.getState().setSelection({ kind: 'task', key: 'r/b' }));
    expect(await screen.findByText('note for b')).toBeInTheDocument();
    await act(async () => resolveA(detail(a, { notes: [{ text: 'late note for a' }] })));
    expect(screen.queryByText('late note for a')).toBeNull();
    expect(screen.getByText('Title b')).toBeInTheDocument();
  });

  it('shows a fetch failure as no detail, keeping the summary', async () => {
    load(task('a'));
    vi.spyOn(api, 'getTask').mockRejectedValue(new Error('boom'));
    useStore.getState().setSelection({ kind: 'task', key: 'r/a' });
    render(<InspectorPanel />);
    await waitFor(() => expect(api.getTask).toHaveBeenCalled());
    expect(screen.getByText('Title a')).toBeInTheDocument();
  });
});

describe('InspectorPanel linking', () => {
  const graph = {
    name: 'default',
    version: 3,
    states: [
      { name: 'planned', final: false, count: 0 },
      { name: 'implementing', final: false, count: 2 },
      { name: 'reviewing', final: false, count: 0 },
      { name: 'done', final: true, count: 0 },
    ],
    edges: [
      { from: 'planned', to: 'implementing', count: 5 },
      { from: 'reviewing', to: 'implementing', count: 2 },
      { from: 'implementing', to: 'reviewing', count: 7 },
    ],
  };
  function setup() {
    load(task('a'), task('b'));
    useStore.setState({ workflows: [graph] });
    useStore
      .getState()
      .setSelection({ kind: 'state', workflow: 'default v3', state: 'implementing' });
    render(<InspectorPanel />);
  }

  it('AC1 heads the list Here now, oldest first', () => {
    setup();
    expect(screen.getByText('Here now, oldest first')).toBeInTheDocument();
  });

  it('AC2 lists routes in and out with counts and sent back', () => {
    setup();
    expect(screen.getByTestId('insp-route-planned-implementing')).toHaveTextContent(
      'from planned5',
    );
    const back = screen.getByTestId('insp-route-reviewing-implementing');
    expect(back).toHaveTextContent('sent back');
    expect(screen.getByTestId('insp-route-implementing-reviewing')).toHaveTextContent(
      'to reviewing7',
    );
  });

  it('shows wildcard destinations without attributing global totals or inferring starts and endings', () => {
    const definition = {
      ...graph,
      initial: 'planned',
      states: [...graph.states, { name: 'parked', final: false, count: 0 }],
      edges: [...graph.edges, { from: '*', to: 'reviewing', count: 99 }],
    };
    useStore.setState({ workflows: [definition] });
    const select = (state: string) =>
      act(() => useStore.getState().setSelection({ kind: 'state', workflow: 'default v3', state }));
    render(<InspectorPanel />);
    select('parked');
    expect(screen.getByText('to reviewing')).toBeInTheDocument();
    expect(screen.queryByText('99')).toBeNull();
    expect(screen.queryByText(/Tasks start here|end of the flow/)).toBeNull();
    select('implementing');
    expect(screen.getAllByText('to reviewing')).toHaveLength(1);
    expect(screen.getByTestId('insp-route-implementing-reviewing')).toHaveTextContent('7');
    select('done');
    expect(screen.queryByText('to reviewing')).toBeNull();
    expect(screen.getByText(/end of the flow/)).toBeInTheDocument();
    select('planned');
    expect(screen.getByText(/Tasks start here/)).toBeInTheDocument();
    act(() => useStore.setState({ workflows: [{ ...definition, edges: graph.edges }] }));
    select('parked');
    expect(screen.getByText('No outgoing transitions.')).toBeInTheDocument();
    expect(screen.queryByText(/Tasks start here|end of the flow/)).toBeNull();
  });

  it('AC2 shows the empty text', () => {
    useStore.setState({ workflows: [graph] });
    load();
    useStore.getState().setSelection({ kind: 'state', workflow: 'default v3', state: 'done' });
    render(<InspectorPanel />);
    expect(screen.getByText('Nothing. This is the end of the flow.')).toBeInTheDocument();
  });

  it('AC3 hover sets and clears edge and task focus', () => {
    setup();
    const route = screen.getByTestId('insp-route-planned-implementing');
    fireEvent.mouseEnter(route);
    expect(useStore.getState().focus).toEqual({
      kind: 'edge',
      from: 'planned',
      to: 'implementing',
    });
    fireEvent.mouseLeave(route);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    const row = screen.getAllByRole('button')[0]!;
    fireEvent.mouseEnter(row);
    expect(useStore.getState().focus).toEqual({ kind: 'task', key: 'r/b' });
    fireEvent.mouseLeave(row);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
  });

  it('AC3 clicking a hovered task row clears the focus', () => {
    setup();
    const row = screen.getAllByRole('button')[0]!;
    fireEvent.mouseEnter(row);
    fireEvent.click(row);
    expect(useStore.getState().selection).toEqual({ kind: 'task', key: 'r/b' });
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
  });

  it('AC4 rows are lit or dim with the shared focus', () => {
    setup();
    const rows = screen.getAllByRole('button');
    expect(rows[0]).not.toHaveAttribute('data-focus');
    act(() => useStore.getState().setFocus({ kind: 'task', key: 'r/a' }));
    expect(rows[0]).toHaveAttribute('data-focus', 'dim');
    expect(rows[1]).toHaveAttribute('data-focus', 'lit');
  });
});
