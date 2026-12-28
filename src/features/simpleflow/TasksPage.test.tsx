import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { MockInstance } from 'vitest';
import { api, ApiError } from '../../api/client';
import { flowFixture } from '../../api/fixtures/flow';
import type { TaskPage, TaskSummary } from '../../api/types';
import { reasonLabel } from './TaskRow';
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
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((r, e) => ([resolve, reject] = [r, e]));
  return { promise, resolve, reject };
}

const at = (search = '') => window.history.replaceState(null, '', `/tasks?view=list${search}`);
const flush = () => act(async () => {});
const titles = () => screen.queryAllByRole('link', { name: /^Task / }).map((a) => a.textContent);
const box = (name: string) => screen.getByRole('checkbox', { name });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** As a keyboard user does: the control holds the focus when it is used. */
const activate = (control: HTMLElement) => {
  act(() => control.focus());
  fireEvent.click(control);
};
const activateButton = (name: string) => activate(screen.getByRole('button', { name }));
const heading = () => screen.getByRole('heading', { name: 'Tasks' });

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

it('moves from Load more to the first new row while Load more stays', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1, 2], 'c1')).mockResolvedValueOnce(pageOf([3, 4], 'c2'));
  await show();
  activateButton('Load more');
  await flush();
  expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Task 3' })).toHaveFocus();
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

it('keeps focus on the page when an extra filter checkbox or Clear filters goes away', async () => {
  at('&waiting_on=zed');
  getTasks.mockResolvedValue(pageOf([]));
  await show();
  activate(box('zed'));
  await flush();
  expect(screen.queryByRole('checkbox', { name: 'zed' })).toBeNull();
  expect(heading()).toHaveFocus();
  fireEvent.click(box('Stuck'));
  await flush();
  activateButton('Clear filters');
  await flush();
  expect(heading()).toHaveFocus();
});

it('focuses the heading when a Refresh answers with an empty list', async () => {
  vi.useFakeTimers();
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  getTasks.mockResolvedValue(pageOf([]));
  activateButton('Refresh');
  await flush();
  expect(heading()).toHaveFocus();
});

it('keeps focus on the page while a Retry is read', async () => {
  getTasks.mockRejectedValueOnce(down).mockReturnValue(deferred<TaskPage>().promise);
  await show();
  activateButton('Retry');
  expect(heading()).toHaveFocus();
});

it.each(['Retry', 'Refresh'])('reads the filter choices again on %s', async (control) => {
  vi.useFakeTimers();
  getFlow.mockRejectedValueOnce(down);
  if (control === 'Retry') getTasks.mockRejectedValueOnce(down);
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  press(control);
  await flush();
  expect(getFlow).toHaveBeenCalledTimes(2);
  expect(box('ada')).toBeInTheDocument();
});

it('reads the choices by the page filters only, keeping the last ones until they arrive', async () => {
  at('&repo=rig');
  await show();
  expect(screen.queryByRole('checkbox', { name: 'cyd' })).toBeNull();
  fireEvent.click(box('Stuck'));
  await flush();
  expect(getFlow).toHaveBeenCalledTimes(1);
  const next = deferred<typeof flowFixture>();
  getFlow.mockReturnValue(next.promise);
  press('Remove filter repo · rig');
  await flush();
  expect(getFlow).toHaveBeenCalledTimes(2);
  expect(box('ada')).toBeInTheDocument();
  await act(async () => next.resolve({ ...flowFixture, people: [] }));
  expect(screen.queryByRole('checkbox', { name: 'ada' })).toBeNull();
});

it('ignores late choices for older page filters', async () => {
  at('&repo=rig');
  const older = deferred<typeof flowFixture>();
  getFlow.mockReturnValueOnce(older.promise).mockResolvedValue({ ...flowFixture, people: [] });
  await show();
  press('Remove filter repo · rig');
  await flush();
  await act(async () => older.resolve(flowFixture));
  expect(screen.queryByRole('checkbox', { name: 'ada' })).toBeNull();
});

it('shows a row in full, and when the list was read', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
  const row = task(1, {
    repo: 'rig-hq',
    state: 'reviewed',
    workflow: { name: 'release', version: 1 },
    status: 'stuck',
    reasons: [flowFixture.reasons[0]!],
    updated: '2026-11-30T09:00:00.000Z',
  });
  getTasks.mockResolvedValue({ items: [row], next: null });
  await show();
  const shown = within(screen.getByRole('listitem'));
  for (const text of [
    'rig-hq · t-1',
    'release',
    'reviewed',
    'Stuck',
    'Needs someone to merge',
    /^Updated 3.*ago$/,
  ])
    expect(shown.getByText(text)).toBeInTheDocument();
  expect(screen.getByText(`Read at ${new Date().toLocaleTimeString()}`)).toBeInTheDocument();
});

it('shows a removable chip for each page filter', async () => {
  at('&team=core&repo=rig&dev=ada&state=reviewed&workflow=default');
  await show();
  for (const chip of [
    'team · core',
    'repo · rig',
    'developer · ada',
    'state · reviewed',
    'workflow · default',
  ])
    expect(screen.getByRole('button', { name: `Remove filter ${chip}` })).toBeInTheDocument();
});

it('ignores a late failure for an earlier filter choice', async () => {
  const first = deferred<TaskPage>();
  getTasks.mockReturnValueOnce(first.promise).mockResolvedValue(pageOf([2]));
  await show();
  fireEvent.click(box('Stuck'));
  await flush();
  await act(async () => first.reject(down));
  expect(titles()).toEqual(['Task 2']);
});

it('ignores a late Load more failure after a filter change', async () => {
  const more = deferred<TaskPage>();
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockReturnValueOnce(more.promise)
    .mockResolvedValue(pageOf([2], 'c2'));
  await show();
  press('Load more');
  fireEvent.click(box('Stuck'));
  await flush();
  await act(async () => more.reject(new ApiError(400, 'INVALID_CURSOR', '')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
});

it('ignores a late too-old verdict for an earlier filter choice', async () => {
  const health = deferred<{ version: string }>();
  getTasks
    .mockRejectedValueOnce(new ApiError(400, 'UNKNOWN_PARAMETER', ''))
    .mockResolvedValue(pageOf([2]));
  vi.spyOn(api, 'getHqHealth').mockReturnValue(health.promise);
  await show();
  fireEvent.click(box('Stuck'));
  await flush();
  await act(async () => health.resolve({ version: '0.9.3' }));
  expect(titles()).toEqual(['Task 2']);
});

it('keeps the rows when Load more fails, and retries it', async () => {
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValueOnce(down)
    .mockResolvedValue(pageOf([2]));
  await show();
  press('Load more');
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load more');
  expect(titles()).toEqual(['Task 1']);
  press('Retry');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
});

it('asks for a newer rig-hq when Load more meets an unknown parameter', async () => {
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValue(new ApiError(400, 'UNKNOWN_PARAMETER', ''));
  vi.spyOn(api, 'getHqHealth').mockResolvedValue({ version: '0.9.3' });
  await show();
  press('Load more');
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('needs rig-hq');
});

it('does not repeat a task that the next page sends again', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1, 2], 'c1')).mockResolvedValue(pageOf([2, 3]));
  await show();
  press('Load more');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2', 'Task 3']);
});

it('reads one next page however often Load more is pressed', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1')).mockReturnValue(deferred<TaskPage>().promise);
  await show();
  press('Load more');
  press('Load more');
  expect(getTasks).toHaveBeenCalledTimes(2);
});

it('does not load more while a Refresh is being read', async () => {
  vi.useFakeTimers();
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1')).mockReturnValue(deferred<TaskPage>().promise);
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  press('Refresh');
  press('Load more');
  expect(getTasks).toHaveBeenCalledTimes(2);
});

it('focuses the first row after a reload from the start', async () => {
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValueOnce(new ApiError(400, 'INVALID_CURSOR', ''))
    .mockResolvedValue(pageOf([3, 4]));
  await show();
  press('Load more');
  await flush();
  activateButton('Reload from the start');
  await flush();
  expect(screen.getByRole('link', { name: 'Task 3' })).toHaveFocus();
});

it('keeps focus on Load more while its Retry is read, and when that fails again', async () => {
  const retry = deferred<TaskPage>();
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValueOnce(down)
    .mockReturnValue(retry.promise);
  await show();
  press('Load more');
  await flush();
  activateButton('Retry');
  const more = screen.getByRole('button', { name: 'Load more' });
  expect(more).toHaveFocus();
  await act(async () => retry.reject(down));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load more');
  expect(more).toHaveFocus();
});

it('adds a second value to a filter, and unticks only that value', async () => {
  at('&status=stuck');
  await show();
  fireEvent.click(box('Yours'));
  expect(window.location.search).toBe('?view=list&status=stuck&status=yours');
  fireEvent.click(box('Stuck'));
  expect(window.location.search).toBe('?view=list&status=yours');
});

it('removes only the chosen repo chip of two', async () => {
  at('&repo=rig&repo=rig-ui');
  await show();
  press('Remove filter repo · rig');
  expect(window.location.search).toBe('?view=list&repo=rig-ui');
});

it('shows no old rows while a new filter choice is read', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1])).mockReturnValue(deferred<TaskPage>().promise);
  await show();
  fireEvent.click(box('Stuck'));
  expect(titles()).toEqual([]);
  expect(screen.getByText('Loading…')).toBeInTheDocument();
});

it('alerts with Retry when the read after a filter change fails', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1])).mockRejectedValue(down);
  await show();
  fireEvent.click(box('Stuck'));
  await flush();
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load tasks');
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(screen.queryByText('Loading…')).toBeNull();
});

it('loads more after a failed Refresh', async () => {
  vi.useFakeTimers();
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValueOnce(down)
    .mockResolvedValue(pageOf([2]));
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  press('Refresh');
  await flush();
  press('Load more');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
});

it('focuses the heading, not Load more, on the Retry of a failed Refresh', async () => {
  vi.useFakeTimers();
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValueOnce(down)
    .mockReturnValue(deferred<TaskPage>().promise);
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  press('Refresh');
  await flush();
  activateButton('Retry');
  expect(heading()).toHaveFocus();
});

it('leaves focus on a filter ticked while a Refresh is being read', async () => {
  vi.useFakeTimers();
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  getTasks.mockReturnValueOnce(deferred<TaskPage>().promise);
  press('Refresh');
  activate(box('Stuck'));
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  expect(box('Stuck')).toHaveFocus();
});

it('does not say that no task matches when an empty page has a next one', async () => {
  getTasks.mockResolvedValue(pageOf([], 'c1'));
  await show();
  expect(screen.queryByText(/No task matches/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
});

it('asks each next page with the same filters and the newest cursor', async () => {
  at('&status=stuck');
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockResolvedValueOnce(pageOf([2], 'c2'))
    .mockResolvedValueOnce(pageOf([3]));
  await show();
  press('Load more');
  await flush();
  press('Load more');
  await flush();
  const query = {
    repo: [],
    developer: [],
    state: [],
    status: ['stuck'],
    reason: [],
    waiting_on: [],
    with_status: true,
    limit: 40,
  };
  expect(getTasks.mock.calls.slice(1)).toEqual([
    [{ ...query, cursor: 'c1' }],
    [{ ...query, cursor: 'c2' }],
  ]);
  expect(titles()).toEqual(['Task 1', 'Task 2', 'Task 3']);
});

it('does not restart the read time or the 90 seconds on Load more', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1')).mockResolvedValueOnce(pageOf([2]));
  await show();
  const readAt = screen.getByText(/^Read at /).textContent;
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  press('Load more');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  expect(screen.getByText(/^Read at /).textContent).toBe(readAt);
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(screen.getByText(/may have changed/)).toBeInTheDocument();
});

it('offers one checkbox for a value the URL repeats, and unticking removes it', async () => {
  at('&waiting_on=zed&waiting_on=zed&waiting_on=yan');
  await show();
  expect(screen.getAllByRole('checkbox', { name: 'zed' })).toHaveLength(1);
  fireEvent.click(box('zed'));
  expect(window.location.search).toBe('?view=list&waiting_on=yan');
});

it('counts the time the page was not running towards the 90 seconds', async () => {
  vi.useFakeTimers();
  await show();
  const visible = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));
  vi.setSystemTime(Date.now() + 89_000);
  visible();
  expect(screen.queryByText(/may have changed/)).toBeNull();
  vi.setSystemTime(Date.now() + 1_000);
  visible();
  expect(screen.getByText(/may have changed/)).toBeInTheDocument();
});

/** Presses the 90-second Refresh and leaves its read unanswered. */
async function refreshing(first: TaskPage = pageOf([1, 2])) {
  vi.useFakeTimers();
  getTasks.mockResolvedValueOnce(first);
  await show();
  await act(() => vi.advanceTimersByTimeAsync(90_000));
  const answer = deferred<TaskPage>();
  getTasks.mockReturnValueOnce(answer.promise);
  activateButton('Refresh');
  return answer;
}

it('leaves focus where the reader has moved when a Refresh answers', async () => {
  const answer = await refreshing();
  act(() => box('Stuck').focus());
  await act(async () => answer.resolve(pageOf([3])));
  expect(box('Stuck')).toHaveFocus();
});

it('moves focus to the first row when a Refresh answers and nothing else has it', async () => {
  const answer = await refreshing();
  await act(async () => answer.resolve(pageOf([3])));
  expect(screen.getByRole('link', { name: 'Task 3' })).toHaveFocus();
});

it('follows a Retry from the heading to the first row', async () => {
  const answer = deferred<TaskPage>();
  getTasks.mockRejectedValueOnce(down).mockReturnValue(answer.promise);
  await show();
  activateButton('Retry');
  await act(async () => answer.resolve(pageOf([3])));
  expect(screen.getByRole('link', { name: 'Task 3' })).toHaveFocus();
});

it('leaves focus where the reader has moved when Load more answers', async () => {
  const more = deferred<TaskPage>();
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1')).mockReturnValue(more.promise);
  await show();
  activateButton('Load more');
  act(() => box('Stuck').focus());
  await act(async () => more.resolve(pageOf([2])));
  expect(titles()).toEqual(['Task 1', 'Task 2']);
  expect(box('Stuck')).toHaveFocus();
});

const expiredCursor = new ApiError(400, 'INVALID_CURSOR', '');
const reloadButton = () => screen.getByRole('button', { name: 'Reload from the start' });
const moreButton = () => screen.getByRole('button', { name: 'Load more' });

it.each([
  ['Load more', [expiredCursor]],
  ['its Retry', [down, expiredCursor]],
])('focuses Reload from the start when %s finds the cursor invalid', async (_, errors) => {
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1'));
  for (const error of errors) getTasks.mockRejectedValueOnce(error);
  await show();
  activateButton('Load more');
  await flush();
  if (errors.length > 1) {
    activateButton('Retry');
    await flush();
  }
  expect(reloadButton()).toHaveFocus();
});

it('leaves focus where the reader has moved when the cursor is invalid', async () => {
  const more = deferred<TaskPage>();
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1')).mockReturnValue(more.promise);
  await show();
  activateButton('Load more');
  act(() => box('Stuck').focus());
  await act(async () => more.reject(expiredCursor));
  expect(box('Stuck')).toHaveFocus();
});

async function reloading() {
  const answer = deferred<TaskPage>();
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValueOnce(expiredCursor)
    .mockReturnValue(answer.promise);
  await show();
  activateButton('Load more');
  await flush();
  activateButton('Reload from the start');
  return answer;
}

it('keeps focus on Load more while a reload from the start is read, and if it fails', async () => {
  const answer = await reloading();
  expect(moreButton()).toHaveFocus();
  await act(async () => answer.reject(down));
  expect(moreButton()).toHaveFocus();
});

it('moves from Load more to the first row when a reload from the start answers', async () => {
  const answer = await reloading();
  await act(async () => answer.resolve(pageOf([3], 'c2')));
  expect(screen.getByRole('link', { name: 'Task 3' })).toHaveFocus();
});

it('focuses the heading when Load more meets an unknown parameter', async () => {
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockRejectedValue(new ApiError(400, 'UNKNOWN_PARAMETER', ''));
  vi.spyOn(api, 'getHqHealth').mockResolvedValue({ version: '0.9.3' });
  await show();
  activateButton('Load more');
  await flush();
  expect(heading()).toHaveFocus();
});

it('keeps a task whose id another repository also has', async () => {
  getTasks
    .mockResolvedValueOnce(pageOf([1], 'c1'))
    .mockResolvedValue({ items: [task(1, { repo: 'other' })], next: null });
  await show();
  press('Load more');
  await flush();
  expect(titles()).toEqual(['Task 1', 'Task 1']);
});

it('does not take focus for a control the reader had already left', async () => {
  const answer = await refreshing();
  act(() => (document.activeElement as HTMLElement).blur());
  await act(async () => answer.resolve(pageOf([])));
  expect(document.body).toHaveFocus();
});

it('marks the list busy while a Refresh is read', async () => {
  const answer = await refreshing();
  expect(document.querySelector('[aria-busy="true"]')).toContainElement(screen.getByRole('list'));
  await act(async () => answer.resolve(pageOf([3])));
  expect(document.querySelector('[aria-busy="true"]')).toBeNull();
});

it.each([
  ['waiting_on', undefined, 'Waiting on a person'],
  ['human_action', undefined, 'Needs someone'],
  ['blocking_findings', undefined, 'Open blocking findings'],
  ['inactive', undefined, 'No recent activity'],
  ['stalled', 'HQ’s words', 'HQ’s words'],
])('words the reason %s with text %s', (key, text, words) => {
  expect(reasonLabel(key, text)).toBe(words);
});

it('counts one task in the singular, and offers no Clear filters without a filter', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1])).mockResolvedValue(pageOf([]));
  await show();
  expect(screen.getByText('1 task')).toBeInTheDocument();
  cleanup();
  await show();
  expect(screen.getByText(/No task matches/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
});

it('keeps Load more focusable while its page is read', async () => {
  getTasks.mockResolvedValueOnce(pageOf([1], 'c1')).mockReturnValue(deferred<TaskPage>().promise);
  await show();
  press('Load more');
  expect(moreButton()).toHaveAttribute('aria-disabled', 'true');
  expect(moreButton()).toBeEnabled();
});
