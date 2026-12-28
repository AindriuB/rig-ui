import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { MockInstance } from 'vitest';
import { api, ApiError } from '../../api/client';
import { flowFixture } from '../../api/fixtures/flow';
import type { TaskPage, TaskSummary } from '../../api/types';
import { TasksPage } from './TasksPage';

const down = new ApiError(503, 'X', 'down');

const task = (n: number, over: Partial<TaskSummary> = {}): TaskSummary => ({
  ...flowFixture.yours[0]!,
  id: `t-${n}`,
  short: `t-${n}`,
  title: `Task ${n}`,
  ...over,
});
const pageOf = (ns: number[], next: string | null = null): TaskPage => ({
  items: ns.map((n) => task(n)),
  next,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const at = (search = '') => window.history.replaceState(null, '', `/tasks?view=list${search}`);
const flush = () => act(async () => {});
const titles = () => screen.queryAllByRole('link', { name: /^Task / }).map((a) => a.textContent);
const box = (name: string) => screen.getByRole('checkbox', { name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

let getTasks: MockInstance<typeof api.getTasks>;
let getFlow: MockInstance<typeof api.getFlow>;

beforeEach(() => {
  at();
  getTasks = vi.spyOn(api, 'getTasks').mockResolvedValue(pageOf([1, 2]));
  getFlow = vi.spyOn(api, 'getFlow').mockResolvedValue(flowFixture);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function show() {
  render(<TasksPage />);
  await flush();
}

it('sends the URL filters to HQ unchanged, repeated values included', async () => {
  at(
    '&team=core&repo=rig&repo=rig-ui&dev=ada&state=reviewed&workflow=default' +
      '&status=stuck&status=yours&reason=limit_reached&reason=waiting_on%3Aben' +
      '&waiting_on=ada&waiting_on=ben',
  );
  await show();
  expect(getTasks).toHaveBeenLastCalledWith({
    team: 'core',
    repo: ['rig', 'rig-ui'],
    developer: ['ada'],
    state: ['reviewed'],
    workflow: 'default',
    status: ['stuck', 'yours'],
    reason: ['limit_reached', 'waiting_on:ben'],
    waiting_on: ['ada', 'ben'],
    with_status: true,
    limit: 40,
    cursor: undefined,
  });
  expect(getFlow).toHaveBeenCalledTimes(1);
  expect(getFlow).toHaveBeenLastCalledWith({
    team: 'core',
    repo: ['rig', 'rig-ui'],
    developer: ['ada'],
    state: ['reviewed'],
    workflow: 'default',
  });
  for (const name of ['Stuck', 'Yours', 'Retry limit reached', 'Waiting on ben', 'ada', 'ben'])
    expect(box(name)).toBeChecked();
});

it('pushes a history entry for a filter change and starts at the first page', async () => {
  getTasks.mockResolvedValue(pageOf([1, 2], 'c1'));
  await show();
  press('Load more');
  await flush();
  const push = vi.spyOn(window.history, 'pushState');
  fireEvent.click(box('Stuck'));
  await flush();
  expect(push).toHaveBeenCalledTimes(1);
  expect(window.location.search).toBe('?view=list&status=stuck');
  expect(getTasks).toHaveBeenLastCalledWith(
    expect.objectContaining({ status: ['stuck'], cursor: undefined }),
  );
  expect(titles()).toEqual(['Task 1', 'Task 2']);
});

it('restores the earlier list and filters on Back', async () => {
  getTasks.mockImplementation(async (q) => pageOf(q?.status?.length ? [3] : [1, 2]));
  await show();
  fireEvent.click(box('Stuck'));
  await flush();
  expect(titles()).toEqual(['Task 3']);
  act(() => {
    window.history.back();
  });
  await vi.waitFor(() => expect(titles()).toEqual(['Task 1', 'Task 2']));
  expect(box('Stuck')).not.toBeChecked();
});

it('appends the next page, focuses its first row and then drops Load more', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1, 2], 'c1')).mockResolvedValueOnce(pageOf([3, 4]));
  await show();
  expect(screen.getByText('2 loaded, more available')).toBeInTheDocument();
  press('Load more');
  await flush();
  expect(getTasks).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'c1' }));
  expect(titles()).toEqual(['Task 1', 'Task 2', 'Task 3', 'Task 4']);
  expect(screen.getByRole('link', { name: 'Task 3' })).toHaveFocus();
  expect(screen.getByText('4 tasks')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
});

it('ignores a late answer for an earlier filter choice', async () => {
  const first = deferred<TaskPage>();
  getTasks.mockReturnValueOnce(first.promise).mockResolvedValue(pageOf([2]));
  await show();
  fireEvent.click(box('Stuck'));
  await flush();
  await act(async () => first.resolve(pageOf([1])));
  expect(titles()).toEqual(['Task 2']);
});

it('ignores a late Load more answer after a filter change', async () => {
  const more = deferred<TaskPage>();
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockReturnValueOnce(more.promise)
    .mockResolvedValue(pageOf([2]));
  await show();
  press('Load more');
  fireEvent.click(box('Stuck'));
  await flush();
  await act(async () => more.resolve(pageOf([9])));
  expect(titles()).toEqual(['Task 2']);
});

it('keeps the rows on an invalid cursor and reloads from the start', async () => {
  getTasks
    .mockResolvedValueOnce(pageOf([1, 2], 'c1'))
    .mockRejectedValueOnce(new ApiError(400, 'INVALID_CURSOR', ''))
    .mockResolvedValue(pageOf([3]));
  await show();
  press('Load more');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  press('Reload from the start');
  await flush();
  expect(getTasks).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: undefined }));
  expect(titles()).toEqual(['Task 3']);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('alerts with Retry when the first read fails, not the empty message', async () => {
  getTasks.mockRejectedValueOnce(down);
  await show();
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.queryByText(/No task matches/)).toBeNull();
  press('Retry');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('says that no task matches, without an alert, and clears the filters', async () => {
  at('&status=stuck&repo=rig');
  getTasks.mockResolvedValueOnce(pageOf([]));
  await show();
  expect(screen.getByText(/No task matches/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  press('Clear filters');
  await flush();
  expect(window.location.search).toBe('?view=list');
  expect(titles()).toEqual(['Task 1', 'Task 2']);
});

it('asks for a newer rig-hq when it does not know the parameters', async () => {
  getTasks.mockRejectedValue(new ApiError(400, 'UNKNOWN_PARAMETER', ''));
  vi.spyOn(api, 'getHqHealth').mockResolvedValue({ version: '0.9.3' });
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('needs rig-hq 0.10.0 or later');
  expect(screen.getByRole('alert')).toHaveTextContent('0.9.3');
});

it('shows no list when the items carry no status', async () => {
  const bare = task(1);
  delete bare.status;
  getTasks.mockResolvedValue({ items: [bare], next: null });
  vi.spyOn(api, 'getHqHealth').mockResolvedValue({ version: '0.9.3' });
  await show();
  expect(screen.getByRole('alert')).toHaveTextContent('needs rig-hq');
  expect(titles()).toEqual([]);
});

it('says after 90 seconds that statuses may have changed, until Refresh', async () => {
  vi.useFakeTimers();
  await show();
  await act(() => vi.advanceTimersByTimeAsync(89_000));
  expect(screen.queryByText(/may have changed/)).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(screen.getByText(/may have changed/)).toBeInTheDocument();
  expect(getTasks).toHaveBeenCalledTimes(1);
  getTasks.mockResolvedValue(pageOf([3]));
  press('Refresh');
  await flush();
  expect(titles()).toEqual(['Task 3']);
  expect(screen.queryByText(/may have changed/)).toBeNull();
});

it('keeps the rows when a Refresh fails', async () => {
  vi.useFakeTimers();
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  getTasks.mockRejectedValueOnce(down);
  press('Refresh');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t refresh');
});

it('labels each filter control by its group and value', async () => {
  await show();
  const group = (name: string) => within(screen.getByRole('group', { name }));
  expect(group('Status').getAllByRole('checkbox')).toHaveLength(4);
  expect(group('Reason').getByRole('checkbox', { name: 'Needs someone to merge' })).toBeEnabled();
  expect(group('Waiting on').getByRole('checkbox', { name: 'ada' })).toBeEnabled();
  fireEvent.click(group('Waiting on').getByRole('checkbox', { name: 'ada' }));
  expect(window.location.search).toBe('?view=list&waiting_on=ada');
});

it('moves focus to a neighbour when a chip is removed', async () => {
  at('&team=core&repo=rig&workflow=default');
  await show();
  press('Remove filter repo · rig');
  expect(screen.getByRole('button', { name: 'Remove filter workflow · default' })).toHaveFocus();
  press('Remove filter workflow · default');
  expect(screen.getByRole('button', { name: 'Remove filter team · core' })).toHaveFocus();
  press('Remove filter team · core');
  expect(box('Yours')).toHaveFocus();
  expect(window.location.search).toBe('?view=list');
});

it('keeps the list and the active filters usable when the choices cannot be read', async () => {
  at('&reason=human_action%3Amerge&waiting_on=ada');
  getFlow.mockRejectedValue(down);
  await show();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  fireEvent.click(box('Needs someone to merge'));
  fireEvent.click(box('ada'));
  await flush();
  expect(window.location.search).toBe('?view=list');
});

it('links back to Flow with the filters Flow understands', async () => {
  at('&repo=rig&dev=ada&status=stuck&reason=inactive&waiting_on=ben');
  await show();
  expect(screen.getByRole('link', { name: 'Flow' })).toHaveAttribute(
    'href',
    '/flow?repo=rig&dev=ada',
  );
});

it('links each row to its task, and reads Finished when there is no status', async () => {
  getTasks.mockResolvedValue({ items: [task(1, { status: null, reasons: [] })], next: null });
  await show();
  const row = screen.getByRole('listitem');
  expect(within(row).getAllByRole('link')).toHaveLength(1);
  expect(within(row).getByRole('link')).toHaveAttribute(
    'href',
    '/overview?queue=all&task=rig-hq%2Ft-1',
  );
  expect(within(row).getByText('Finished')).toBeInTheDocument();
});
