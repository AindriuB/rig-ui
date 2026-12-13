import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { api } from '../../api/client';
import { tasksFixture, workflowsFixture } from '../../api/fixtures';
import { resetStore, useStore } from '../../state';
import { FlowPanel } from '.';
import { keyOf, oldest, roomy, stages } from './stages';

const graph = workflowsFixture[0]!;
const task = { ...tasksFixture[0]!, title: 'A selected task', state: 'implementing' };
beforeEach(() => {
  resetStore();
  useStore.setState({ tasks: new Map([[keyOf(task), task]]), workflows: [graph] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps auto detail stable between thresholds and while the panel is hidden', () => {
  expect(roomy(false, 560, 320)).toBe(true);
  for (const previous of [true, false]) {
    expect(roomy(previous, 510, 290)).toBe(previous);
    expect(roomy(previous, 0, 0)).toBe(previous);
  }
  expect(roomy(true, 479, 800)).toBe(false);
  expect(roomy(true, 800, 259)).toBe(false);
});

it('uses only explicit group metadata and measured state entries', () => {
  const definition = { ...graph, groups: [{ name: 'Review', states: ['reviewed', 'verified'] }] };
  const rows = stages(definition, [task, { ...task, id: 'extra', state: 'later' }]);
  expect(rows.filter((s) => s.group).map((s) => s.name)).toEqual(['reviewed', 'verified']);
  expect(rows.find((s) => s.name === 'later')?.tasks).toHaveLength(1);
  const now = new Date();
  expect(oldest([{ ...task, stateEnteredAt: null }], now)).toBeNull();
  expect(
    oldest([{ ...task, stateEnteredAt: new Date(now.getTime() - 15000).toISOString() }], now),
  ).toBe(15);
});

it('preserves explicit detail, focus and selected task through resize, filtering and reconnect', async () => {
  let notify = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const reads = vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  vi.spyOn(api, 'getTask').mockResolvedValue(task);
  const { container } = render(<FlowPanel />);
  const panel = container.querySelector('.disclosure')!;
  const resize = (width: number) =>
    act(() => {
      Object.defineProperties(panel, {
        clientWidth: { configurable: true, value: width },
        clientHeight: { configurable: true, value: 500 },
      });
      notify();
    });
  resize(650);
  expect(panel).toHaveAttribute('data-level', 'Tasks');
  const target = screen.getByRole('button', { name: /A selected task/ });
  act(() => target.focus());
  resize(400);
  expect(target).toHaveFocus();
  expect(panel).toHaveAttribute('data-level', 'Stages');
  const level = screen.getByLabelText('Workflow detail');
  fireEvent.change(level, { target: { value: 'Tasks' } });
  resize(600);
  resize(310);
  expect(panel).toHaveAttribute('data-level', 'Tasks');
  expect(screen.queryByRole('option', { name: 'Groups' })).toBeNull();
  expect(reads).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /A selected task/ }));
  await screen.findByText('Assessment unavailable');
  const back = screen.getByRole('button', { name: 'Back to stages' });
  expect(back).toHaveFocus();
  act(() => {
    useStore.getState().setFilters({ developers: ['someone else'] });
    useStore.setState({ streamStatus: 'down' });
  });
  expect(screen.getByText('Outside the current loaded filters')).toBeVisible();
  expect(screen.getByText('Stream down')).toBeVisible();
  resize(750);
  act(() => {
    useStore.setState({
      streamStatus: 'live',
      workflows: [{ ...graph }],
      tasks: new Map([
        [keyOf(task), { ...task, state: 'reviewed', updated: new Date().toISOString() }],
      ]),
    });
    window.dispatchEvent(new Event('online'));
  });
  await waitFor(() => expect(reads).toHaveBeenCalledTimes(2));
  expect(screen.getByText(/Current state · reviewed/)).toBeVisible();
  expect(back).toHaveFocus();
  fireEvent.click(back);
  expect(screen.getByRole('button', { name: /Selected.*reviewed.*Outside filters/ })).toBeVisible();
  expect(useStore.getState().selection).toEqual({ kind: 'task', key: keyOf(task) });
});

it('search continues beyond the dashboard cap with opaque cursors, scope checks and deduplication', async () => {
  useStore.setState({ tasksNext: 'opaque', tasksTruncated: true });
  useStore.getState().setFilters({ repos: [task.repo] });
  const match = { ...task, id: 't-last', title: 'Hidden match' };
  const read = vi
    .spyOn(api, 'getTasks')
    .mockResolvedValueOnce({ items: [{ ...match, repo: 'excluded' }], next: 'later' })
    .mockResolvedValueOnce({
      items: [match, match, { ...match, id: 'other', workflow: { ...task.workflow, version: 2 } }],
      next: null,
    });
  render(<FlowPanel />);
  expect(read).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Search workflow'), { target: { value: 'hidden match' } });
  await screen.findByRole('button', { name: /Hidden match/ });
  expect(read.mock.calls.map(([q]) => q?.cursor)).toEqual(['opaque', 'later']);
  expect(screen.getByText(/1 matching tasks/)).toBeVisible();
  expect(screen.getByText('Partial results')).toBeVisible();
  expect(useStore.getState().tasks.size).toBe(1);
});

it('keeps continuation-only selections across Back and clearing search, then prefers a live update', async () => {
  useStore.setState({ tasksNext: 'opaque', tasksTruncated: true });
  const match = { ...task, id: 't-extra', title: 'Extra result' };
  const pages = vi.spyOn(api, 'getTasks').mockResolvedValue({ items: [match], next: null });
  vi.spyOn(api, 'getTask').mockResolvedValue(match);
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  render(<FlowPanel />);
  const search = screen.getByLabelText('Search workflow');
  fireEvent.change(search, { target: { value: 't-extra' } });
  fireEvent.click(await screen.findByRole('button', { name: /Extra result/ }));
  await screen.findByText('Assessment unavailable');
  expect(screen.queryByText('Outside the current loaded filters')).toBeNull();
  act(() => useStore.getState().setFilters({ states: ['implementing'] }));
  pages.mockResolvedValue({ items: [{ ...match, state: 'reviewed' }], next: null });
  act(() => useStore.setState((s) => ({ tasksLoadedAt: s.tasksLoadedAt + 1 })));
  await screen.findByText(/Dashboard shows reviewed, task detail shows implementing/);
  expect(screen.getByText('Outside the current loaded filters')).toBeVisible();
  fireEvent.click(screen.getByText('Back to stages'));
  const pin = () => screen.getByRole('button', { name: /Selected · t-extra · reviewed/ });
  expect(pin()).toHaveTextContent('Outside filters');
  expect(screen.queryByRole('button', { name: /Extra result/ })).toBeNull();
  fireEvent.change(search, { target: { value: '' } });
  expect(pin()).toHaveTextContent('Outside filters');
  act(() => useStore.getState().setFilters({ states: ['reviewed'] }));
  expect(pin()).not.toHaveTextContent(/Outside/);
  act(() => useStore.getState().setFilters({ states: ['implementing'] }));
  expect(pin()).toHaveTextContent('Outside filters');
  act(() => useStore.setState({ tasks: new Map([[keyOf(match), match]]) }));
  expect(
    screen.getByRole('button', { name: /Selected · t-extra · implementing/ }),
  ).not.toHaveTextContent(/Outside/);
});

it('does not reopen an obsolete Journey after selecting a different state in Map', async () => {
  vi.spyOn(api, 'getTask').mockResolvedValue(task);
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  render(<FlowPanel />);
  fireEvent.change(screen.getByLabelText('Workflow detail'), { target: { value: 'Tasks' } });
  fireEvent.click(screen.getByRole('button', { name: /A selected task/ }));
  await screen.findByText('Assessment unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Map' }));
  fireEvent.click(screen.getByTestId('flow-node-reviewed'));
  fireEvent.click(screen.getByRole('button', { name: 'Stages' }));
  expect(screen.queryByText('Journey')).toBeNull();
  expect(screen.getByLabelText('Search workflow')).toBeVisible();
  expect(useStore.getState().selection).toMatchObject({ kind: 'state', state: 'reviewed' });
});

it('follows a focused stage across a page boundary when a live transition empties an earlier stage', () => {
  const states = Array.from({ length: 12 }, (_, i) => ({
    name: 'stage-' + i,
    final: false,
    count: 1,
  }));
  const items = states.map(({ name }) => ({ ...task, id: name, state: name }));
  useStore.setState({
    workflows: [{ ...graph, states, edges: [] }],
    tasks: new Map(items.map((t) => [keyOf(t), t])),
  });
  render(<FlowPanel />);
  fireEvent.click(screen.getByRole('button', { name: 'Next stages' }));
  const toggle = screen.getByRole('button', { name: 'stage-10 · 1' });
  act(() => toggle.focus());
  const first = items[0]!;
  act(() =>
    useStore.setState((s) => ({
      tasks: new Map(s.tasks).set(keyOf(first), { ...first, state: 'stage-1' }),
    })),
  );
  expect(toggle).toHaveFocus();
  expect(screen.getByText('1–10 of 11 stages')).toBeVisible();
  act(() => toggle.blur());
  expect(toggle).toBeVisible();
});

it('explains task detail that is newer than the dashboard snapshot', async () => {
  vi.spyOn(api, 'getTask').mockResolvedValue({
    ...task,
    state: 'reviewed',
    updated: new Date().toISOString(),
  });
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  render(<FlowPanel />);
  fireEvent.change(screen.getByLabelText('Workflow detail'), { target: { value: 'Tasks' } });
  fireEvent.click(screen.getByRole('button', { name: /A selected task/ }));
  await screen.findByText(/Dashboard shows implementing.*task detail shows reviewed/);
  expect(screen.getByText(/Current state · reviewed/)).toBeVisible();
  expect(screen.queryByText(/Current state · implementing/)).toBeNull();
});

it('describes the start and final flags, measured wait and explicit requests on the toggle', () => {
  const waiting = {
    ...task,
    state: 'planned',
    stateEnteredAt: new Date(Date.now() - 60000).toISOString(),
    attention: {
      v: 1,
      state: 'planned',
      status: 'waiting',
      waitingOn: 'Sam',
      waitingOnViewer: false,
      reason: 'Review',
    },
  };
  useStore.setState({ tasks: new Map([[keyOf(waiting), waiting]]) });
  render(<FlowPanel />);
  expect(screen.getByRole('button', { name: 'planned · 1' })).toHaveAccessibleDescription(
    /Start · Oldest known entry · 1m ago · 1 requested/,
  );
  expect(screen.getByRole('button', { name: 'merged · 0' })).toHaveAccessibleDescription('Final');
});

it('replaces and clears stale Journey decisions after same-state snapshot updates', async () => {
  const request = (waitingOn: string, revision: string) => ({
    v: 1,
    state: task.state,
    status: 'waiting',
    waitingOn,
    waitingOnViewer: false,
    waitingSince: task.updated,
    reason: 'Review requested',
    next: 'Ask ' + waitingOn,
    reviewRevision: revision.repeat(40),
  });
  const detail = { ...task, attention: request('Sam', 'a') };
  vi.spyOn(api, 'getTask').mockResolvedValue(detail);
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  render(<FlowPanel />);
  fireEvent.change(screen.getByLabelText('Workflow detail'), { target: { value: 'Tasks' } });
  fireEvent.click(screen.getByRole('button', { name: /A selected task/ }));
  const journey = within(screen.getByRole('article'));
  await journey.findByText('Waiting on Sam');
  const update = (seconds: number, attention: unknown) => {
    const updated = new Date(Date.parse(task.updated) + seconds * 1000).toISOString();
    act(() =>
      useStore.setState({ tasks: new Map([[keyOf(task), { ...task, updated, attention }]]) }),
    );
  };
  update(1, request('Dana', 'b'));
  expect(journey.queryByText(/Sam/)).toBeNull();
  expect(journey.queryByText('a'.repeat(40))).toBeNull();
  expect(journey.getByText('Waiting on Dana')).toBeVisible();
  expect(journey.getByText('Next step · Ask Dana')).toBeVisible();
  expect(journey.getByText('b'.repeat(40))).toBeVisible();
  update(2, null);
  expect(journey.queryByText(/Dana/)).toBeNull();
  expect(journey.queryByText('b'.repeat(40))).toBeNull();
  expect(journey.getByText('Assessment unavailable')).toBeVisible();
});

it('keeps an inferred initial visit without attributing the exit actor and time to its entry', async () => {
  vi.spyOn(api, 'getTask').mockResolvedValue(task);
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({
    items: [
      {
        v: 1,
        id: 'move',
        seq: 1,
        time: task.updated,
        actor: 'Dana',
        kind: 'transition',
        data: { from: 'planned', to: task.state },
      },
    ],
    next: null,
  });
  render(<FlowPanel />);
  fireEvent.change(screen.getByLabelText('Workflow detail'), { target: { value: 'Tasks' } });
  fireEvent.click(screen.getByRole('button', { name: /A selected task/ }));
  fireEvent.click(await screen.findByText('planned · Visit 1'));
  fireEvent.click(screen.getByText('implementing · Visit 1'));
  const visits = screen.getByRole('list', { name: 'Recorded visits' }).children;
  expect(visits).toHaveLength(2);
  expect(visits[0]).toHaveTextContent('Entry actor and time unknown');
  expect(visits[0]).not.toHaveTextContent('Dana');
  expect(visits[0]!.querySelector('time')).toBeNull();
  expect(visits[1]).toHaveTextContent('From planned · Dana');
  expect(visits[1]!.querySelector('time')).toHaveAttribute('datetime', task.updated);
});

it('retains a focused preview when arrivals push it past five, including Back from detail', async () => {
  vi.spyOn(api, 'getTask').mockResolvedValue(task);
  vi.spyOn(api, 'getTaskEvents').mockResolvedValue({ items: [], next: null });
  render(<FlowPanel />);
  fireEvent.change(screen.getByLabelText('Workflow detail'), { target: { value: 'Tasks' } });
  const button = screen.getByRole('button', { name: /A selected task/ });
  act(() => button.focus());
  const arrivals = tasksFixture.filter((t) => t.state === 'implementing');
  act(() => useStore.setState({ tasks: new Map([...arrivals, task].map((t) => [keyOf(t), t])) }));
  expect(button).toHaveFocus();
  expect(screen.getByRole('button', { name: 'Show remaining 1 tasks' })).toBeVisible();
  fireEvent.click(button);
  await screen.findByText('Assessment unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'Back to stages' }));
  expect(button).toHaveFocus();
});

it('respects a collapsed destination and returns focus to search if the task stops matching', () => {
  render(<FlowPanel />);
  fireEvent.change(screen.getByLabelText('Workflow detail'), { target: { value: 'Tasks' } });
  const destination = screen.getByRole('button', { name: 'planned · 0' });
  fireEvent.click(destination);
  const focusPreview = () =>
    act(() => screen.getByRole('button', { name: /A selected task/ }).focus());
  focusPreview();
  act(() => useStore.setState({ tasks: new Map([[keyOf(task), { ...task, state: 'planned' }]]) }));
  expect(destination).toHaveFocus();
  expect(destination).toHaveAttribute('aria-expanded', 'false');
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'planned' } });
  focusPreview();
  act(() => useStore.setState({ tasks: new Map([[keyOf(task), task]]) }));
  expect(search).toHaveFocus();
});
