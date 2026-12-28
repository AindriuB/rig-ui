import { act, renderHook } from '@testing-library/react';
import {
  flowHref,
  parseFilters,
  parseTaskFilters,
  simpleEntry,
  taskHref,
  tasksHref,
  useUrlFilters,
  type PageFilters,
} from './url';

const all = {
  team: 't',
  repos: ['a', 'b'],
  developers: ['ann', 'ben'],
  states: ['x', 'y'],
  workflow: 'w v2',
  statuses: ['stuck', 'yours'],
  reasons: ['human_action:merge', 'inactive'],
  waitingOn: ['ann', 'ben'],
};
const search = (href: string) => href.slice(href.indexOf('?'));

afterEach(() => window.history.replaceState(null, '', '/'));

it('keeps every page filter through href then parse', () => {
  const { statuses, reasons, waitingOn, ...page } = all;
  void [statuses, reasons, waitingOn];
  expect(parseFilters(search(flowHref(all)))).toEqual(page);
  expect(flowHref(parseFilters(''))).toBe('/flow');
});

it('keeps every task filter through href then parse, always as the list view', () => {
  const href = tasksHref(all);
  expect(href.startsWith('/tasks?view=list&')).toBe(true);
  expect(parseTaskFilters(search(href))).toEqual(all);
  expect(tasksHref()).toBe('/tasks?view=list');
});

it('drops empty filter values', () => {
  const search = '?repo=&dev=&state=&status=&reason=&waiting_on=&repo=a';
  expect(parseTaskFilters(search)).toEqual({
    repos: ['a'],
    developers: [],
    states: [],
    statuses: [],
    reasons: [],
    waitingOn: [],
  });
});

it('claims only /flow and the marked task list', () => {
  const at = (path: string) => {
    const url = new URL(path, 'http://x');
    return simpleEntry(url);
  };
  expect(at('/flow?repo=a')).toBe('flow');
  expect(at('/tasks?view=list')).toBe('tasks');
  for (const path of ['/tasks', '/tasks?view=other', '/', '/overview', '/queue', '/dashboard'])
    expect(at(path)).toBeNull();
});

it('links a task to the evidence view', () => {
  const url = new URL(taskHref('a', 't-1'), 'http://x');
  expect(url.pathname).toBe('/overview');
  expect(Object.fromEntries(url.searchParams)).toEqual({ queue: 'all', task: 'a/t-1' });
});

it('pushes a history entry on set and restores on Back', async () => {
  window.history.replaceState(null, '', '/flow?repo=a');
  const { result } = renderHook(() => useUrlFilters(parseFilters, flowHref));
  const next: PageFilters = { repos: ['b'], developers: [], states: [] };
  act(() => result.current[1](next));
  expect(window.location.search).toBe('?repo=b');
  expect(result.current[0].repos).toEqual(['b']);
  await act(async () => {
    const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
    window.history.back();
    await popped;
  });
  expect(result.current[0].repos).toEqual(['a']);
});
