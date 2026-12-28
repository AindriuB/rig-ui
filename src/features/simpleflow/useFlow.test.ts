import { act, renderHook } from '@testing-library/react';
import type { MockInstance } from 'vitest';
import { api, ApiError } from '../../api/client';
import { flowFixture } from '../../api/fixtures/flow';
import type { FlowSnapshot } from '../../api/types';
import type { PageFilters } from './url';
import { useFlow } from './useFlow';

const none: PageFilters = { repos: [], developers: [], states: [] };
const snap = (over: Partial<FlowSnapshot> = {}): FlowSnapshot => ({
  ...flowFixture,
  nextExpiry: null,
  ...over,
});
const fail = new ApiError(503, 'X', 'down');

let getFlow: MockInstance<typeof api.getFlow>;
let hidden: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  getFlow = vi.spyOn(api, 'getFlow').mockResolvedValue(snap());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const wait = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
async function start(filters = none) {
  const view = renderHook((f: PageFilters) => useFlow(f), { initialProps: filters });
  await wait();
  return view;
}

it('asks for strips without the state filter only when one is set', async () => {
  const view = await start();
  expect(getFlow).toHaveBeenCalledTimes(1);
  expect(view.result.current.strips).toBe(view.result.current.page!.workflows);

  getFlow.mockClear();
  getFlow.mockImplementation(async (q) => snap(q?.state?.length ? { workflows: [] } : {}));
  view.rerender({ ...none, repos: ['a'], states: ['x'] });
  await wait();
  expect(getFlow.mock.calls.map((c) => c[0])).toEqual([
    { repo: ['a'], developer: [], state: ['x'] },
    { repo: ['a'], developer: [], state: [] },
  ]);
  expect(view.result.current.page!.workflows).toEqual([]);
  expect(view.result.current.strips).toEqual(flowFixture.workflows);
});

it('refetches when the first assessment expires, with the browser clock an hour out', async () => {
  vi.setSystemTime(Date.parse(flowFixture.asOf) + 3_600_000);
  getFlow.mockResolvedValue(snap({ nextExpiry: '2026-11-30T12:00:10.000Z' }));
  await start();
  await wait(9_000);
  expect(getFlow).toHaveBeenCalledTimes(1);
  await wait(1_000);
  expect(getFlow).toHaveBeenCalledTimes(2);
});

it('polls every 30 seconds, but not while the tab is hidden', async () => {
  await start();
  await wait(30_000);
  expect(getFlow).toHaveBeenCalledTimes(2);
  hidden = true;
  await wait(120_000);
  expect(getFlow).toHaveBeenCalledTimes(2);
  hidden = false;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await wait();
  expect(getFlow).toHaveBeenCalledTimes(3);
});

it('keeps the last numbers and marks them old when a refresh fails', async () => {
  const view = await start();
  getFlow.mockRejectedValueOnce(fail);
  await wait(30_000);
  expect(view.result.current).toMatchObject({ phase: 'loaded', stale: true });
  expect(view.result.current.page!.asOf).toBe(flowFixture.asOf);
  await wait(30_000);
  expect(view.result.current.stale).toBe(false);
});

it('raises the epoch for a reader refresh and a filter change only', async () => {
  const view = await start();
  const epoch = () => view.result.current.epoch;
  const first = epoch();
  act(() => view.result.current.refresh('live'));
  await wait(30_000);
  expect(epoch()).toBe(first);
  act(() => view.result.current.refresh('reader'));
  await wait();
  expect(epoch()).toBe(first + 1);
  view.rerender({ ...none, team: 't' });
  await wait();
  expect(epoch()).toBe(first + 2);
});

it('turns live refreshes made during a request into one more', async () => {
  const view = await start();
  let release!: (v: FlowSnapshot) => void;
  getFlow.mockImplementationOnce(() => new Promise((done) => (release = done)));
  act(() => view.result.current.refresh('live'));
  act(() => {
    view.result.current.refresh('live');
    view.result.current.refresh('live');
  });
  // The poll and the return to the tab wait too.
  await wait(60_000);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  expect(getFlow).toHaveBeenCalledTimes(2);
  release(snap());
  await wait();
  expect(getFlow).toHaveBeenCalledTimes(3);
});

const later = '2027-01-01T00:00:00.000Z';

it.each([
  ['Refresh or Retry', none],
  ['a filter change', { ...none, team: 't' }],
])('starts a new read at once for %s while a read stalls', async (_, filters) => {
  const view = await start();
  let release!: (v: FlowSnapshot) => void;
  getFlow.mockImplementationOnce(() => new Promise((done) => (release = done)));
  act(() => view.result.current.refresh('live'));
  getFlow.mockResolvedValue(snap({ asOf: later }));
  if (filters === none) act(() => view.result.current.refresh('reader'));
  else view.rerender(filters);
  await wait();
  expect(getFlow).toHaveBeenCalledTimes(3);
  expect(view.result.current.page!.asOf).toBe(later);
  const epoch = view.result.current.epoch;

  // The older answer is ignored, and leaves neither a second poll nor a re-sort.
  await wait(10_000);
  release(snap({ nextExpiry: '2026-11-30T12:00:01.000Z' }));
  await wait();
  expect(view.result.current.page!.asOf).toBe(later);
  await wait(20_000);
  expect(getFlow).toHaveBeenCalledTimes(4);
  expect(view.result.current.epoch).toBe(epoch);
});

it('keeps live refreshes waiting when a superseded read answers first', async () => {
  const view = await start();
  const releases: ((v: FlowSnapshot) => void)[] = [];
  getFlow.mockImplementation(() => new Promise((done) => releases.push(done)));
  act(() => view.result.current.refresh('live'));
  act(() => view.result.current.refresh('reader'));
  releases[0]!(snap());
  await wait();
  act(() => view.result.current.refresh('live'));
  expect(getFlow).toHaveBeenCalledTimes(3);
});

it('shows loading, not the old alert, on a filter change after a failed first read', async () => {
  getFlow.mockRejectedValueOnce(fail);
  const view = await start();
  getFlow.mockImplementation(() => new Promise(() => {}));
  view.rerender({ ...none, team: 't' });
  expect(view.result.current.phase).toBe('loading');
});

it('waits at least a second before reading again, however soon the expiry', async () => {
  getFlow.mockResolvedValue(snap({ nextExpiry: flowFixture.asOf }));
  await start();
  await wait(999);
  expect(getFlow).toHaveBeenCalledTimes(1);
  await wait(1);
  expect(getFlow).toHaveBeenCalledTimes(2);
});

it('still re-sorts on the next answer when a reader refresh fails', async () => {
  const view = await start();
  const first = view.result.current.epoch;
  getFlow.mockRejectedValueOnce(fail);
  act(() => view.result.current.refresh('reader'));
  await wait();
  expect(view.result.current.epoch).toBe(first);
  await wait(30_000);
  expect(view.result.current.epoch).toBe(first + 1);
});

it('never shows an answer or numbers that belong to earlier filters', async () => {
  let release!: (v: FlowSnapshot) => void;
  getFlow.mockImplementationOnce(() => new Promise((done) => (release = done)));
  const view = await start();
  getFlow.mockRejectedValue(fail);
  view.rerender({ ...none, team: 't' });
  release(snap());
  await wait();
  expect(view.result.current).toMatchObject({ phase: 'failed', page: undefined });

  getFlow.mockResolvedValue(snap());
  view.rerender(none);
  await wait();
  getFlow.mockRejectedValue(fail);
  view.rerender({ ...none, team: 'u' });
  await wait();
  expect(view.result.current).toMatchObject({ phase: 'failed', page: undefined });

  // Back before the answer arrives: it is dropped, though no failure clears the page.
  getFlow.mockResolvedValue(snap());
  view.rerender(none);
  await wait();
  getFlow.mockImplementationOnce(() => new Promise((done) => (release = done)));
  view.rerender({ ...none, team: 'b' });
  view.rerender(none);
  getFlow.mockImplementation(() => new Promise(() => {}));
  release(snap({ asOf: '2027-01-01T00:00:00.000Z' }));
  await wait();
  expect(view.result.current.page!.asOf).toBe(flowFixture.asOf);
  expect(view.result.current.shown).toEqual(none);
});

it('keeps one poll chain however often Refresh is pressed', async () => {
  const view = await start();
  for (let press = 0; press < 3; press++) {
    act(() => view.result.current.refresh('reader'));
    await wait();
  }
  getFlow.mockClear();
  await wait(30_000);
  expect(getFlow).toHaveBeenCalledTimes(1);
});

it('reports a failed first read, and Retry loads', async () => {
  getFlow.mockRejectedValueOnce(fail);
  const view = await start();
  expect(view.result.current.phase).toBe('failed');
  act(() => view.result.current.refresh('reader'));
  await wait();
  expect(view.result.current.phase).toBe('loaded');
});

it('says HQ is too old on a 404, with its version when health answers', async () => {
  getFlow.mockRejectedValue(new ApiError(404, 'NOT_FOUND', ''));
  const health = vi.spyOn(api, 'getHqHealth').mockResolvedValue({ version: '0.9.0' });
  const view = await start();
  expect(view.result.current).toMatchObject({ phase: 'too-old', hqVersion: '0.9.0' });
  view.unmount();

  health.mockRejectedValue(fail);
  const other = await start();
  expect(other.result.current).toMatchObject({ phase: 'too-old', hqVersion: undefined });
});

it('says which filters the page was read with until the new answer arrives', async () => {
  const view = await start();
  let release!: (v: FlowSnapshot) => void;
  getFlow.mockImplementationOnce(() => new Promise((done) => (release = done)));
  const next = { ...none, developers: ['ann'] };
  view.rerender(next);
  await wait(20_000);
  expect(view.result.current.shown).toEqual(none);
  release(snap());
  await wait();
  expect(view.result.current.shown).toEqual(next);
});

it('refetches at the earlier expiry of the filtered and unfiltered reads', async () => {
  getFlow.mockImplementation(async (q) =>
    snap(q?.state?.length ? {} : { nextExpiry: '2026-11-30T12:00:10.000Z' }),
  );
  await start({ ...none, states: ['x'] });
  await wait(9_000);
  expect(getFlow).toHaveBeenCalledTimes(2);
  await wait(1_000);
  expect(getFlow).toHaveBeenCalledTimes(4);
});

it('raises the epoch when the reader comes back to a hidden tab', async () => {
  const view = await start();
  const first = view.result.current.epoch;
  hidden = true;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await wait();
  expect(view.result.current.epoch).toBe(first);
  hidden = false;
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await wait();
  expect(view.result.current.epoch).toBe(first + 1);
});
