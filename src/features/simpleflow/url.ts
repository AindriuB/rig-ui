import { useCallback, useEffect, useState } from 'react';

export interface PageFilters {
  team?: string;
  repos: string[];
  developers: string[];
  states: string[];
  workflow?: string;
}

export interface TaskFilters extends PageFilters {
  statuses: string[];
  reasons: string[];
  waitingOn: string[];
}

/** The filters under HQ's query names. The request URL follows this key order. */
export function filterQuery(filters: PageFilters) {
  return {
    team: filters.team,
    repo: filters.repos,
    developer: filters.developers,
    state: filters.states,
    workflow: filters.workflow,
  };
}

// An empty value is no filter, as on the dashboard.
const values = (params: URLSearchParams, name: string) => params.getAll(name).filter(Boolean);

export function parseFilters(search: string): PageFilters {
  const params = new URLSearchParams(search);
  const team = params.get('team');
  const workflow = params.get('workflow');
  return {
    ...(team ? { team } : {}),
    repos: values(params, 'repo'),
    developers: values(params, 'dev'),
    states: values(params, 'state'),
    ...(workflow ? { workflow } : {}),
  };
}

export function parseTaskFilters(search: string): TaskFilters {
  const params = new URLSearchParams(search);
  return {
    ...parseFilters(search),
    statuses: values(params, 'status'),
    reasons: values(params, 'reason'),
    waitingOn: values(params, 'waiting_on'),
  };
}

function pageParams(filters: Partial<PageFilters>, params = new URLSearchParams()) {
  if (filters.team) params.set('team', filters.team);
  for (const repo of filters.repos ?? []) params.append('repo', repo);
  for (const dev of filters.developers ?? []) params.append('dev', dev);
  for (const state of filters.states ?? []) params.append('state', state);
  if (filters.workflow) params.set('workflow', filters.workflow);
  return params;
}

const withQuery = (path: string, params: URLSearchParams) =>
  params.size ? `${path}?${params}` : path;

export const flowHref = (filters: Partial<PageFilters> = {}) =>
  withQuery('/flow', pageParams(filters));

export function tasksHref(filters: Partial<TaskFilters> = {}): string {
  // `view=list` tells the new page from the dashboard's Tasks tab.
  const params = pageParams(filters, new URLSearchParams({ view: 'list' }));
  for (const status of filters.statuses ?? []) params.append('status', status);
  for (const reason of filters.reasons ?? []) params.append('reason', reason);
  for (const subject of filters.waitingOn ?? []) params.append('waiting_on', subject);
  return withQuery('/tasks', params);
}

export const taskHref = (repo: string, id: string) =>
  withQuery('/overview', new URLSearchParams({ queue: 'all', task: `${repo}/${id}` }));

export function simpleEntry(url: Pick<Location, 'pathname' | 'search'>): 'flow' | 'tasks' | null {
  if (url.pathname === '/flow') return 'flow';
  if (url.pathname === '/tasks' && new URLSearchParams(url.search).get('view') === 'list')
    return 'tasks';
  return null;
}

/** Filters held in the URL. `parse` and `href` must be stable functions. */
export function useUrlFilters<T>(
  parse: (search: string) => T,
  href: (filters: T) => string,
): [T, (next: T) => void] {
  const [filters, setState] = useState(() => parse(window.location.search));
  useEffect(() => {
    const pop = () => setState(parse(window.location.search));
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [parse]);
  const setFilters = useCallback(
    (next: T) => {
      window.history.pushState(null, '', href(next));
      setState(parse(window.location.search));
    },
    [parse, href],
  );
  return [filters, setFilters];
}
