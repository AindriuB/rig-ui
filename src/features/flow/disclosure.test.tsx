import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
      tasks: new Map([[keyOf(task), { ...task, state: 'reviewed' }]]),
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
