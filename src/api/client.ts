import type {
  DeveloperList,
  OverviewPage,
  FeedPage,
  FlowMetrics,
  FlowSnapshot,
  FlowStates,
  Healthz,
  Me,
  CostMetrics,
  TaskCost,
  Problem,
  RepoList,
  Summary,
  TaskDetail,
  TaskEventsPage,
  TaskPage,
  TeamList,
  WorkflowList,
} from './types';
import { onWorkflowsNotFound, type WorkflowsResult } from './workflows';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  constructor(status: number, code: string, detail: string) {
    super(`${status} ${code}: ${detail}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export const API_BASE = '/api/v1';

type Param = string | number | boolean | undefined | null | readonly string[];
export type Query = Record<string, Param>;

export function buildQuery(query: Query = {}): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      for (const item of v as readonly string[]) sp.append(k, item);
    } else {
      sp.append(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/** Replaceable so tests (and nothing else) can observe the redirect. */
export const session = {
  redirect: (url: string): void => {
    window.location.assign(url);
  },
  redirecting: false,
};

function handleUnauthorized(err: ApiError): void {
  if (err.status !== 401) return;
  if (err.code !== 'NO_SESSION' && err.code !== 'SESSION_EXPIRED') return;
  if (session.redirecting) return;
  const { pathname, search } = window.location;
  if (pathname.startsWith('/auth/')) return;
  session.redirecting = true;
  session.redirect(`/auth/login?returnTo=${encodeURIComponent(pathname + search)}`);
}

async function toApiError(res: Response): Promise<ApiError> {
  let body: Partial<Problem> = {};
  try {
    body = (await res.json()) as Partial<Problem>;
  } catch {
    /* not JSON */
  }
  return new ApiError(res.status, body.code ?? 'UNKNOWN', body.detail ?? res.statusText);
}

async function request<T>(path: string, query?: Query): Promise<T> {
  const res = await fetch(path + buildQuery(query), {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  });
  if (!res.ok) {
    const err = await toApiError(res);
    handleUnauthorized(err);
    throw err;
  }
  return (await res.json()) as T;
}

const get = <T>(path: string, query?: Query): Promise<T> => request<T>(API_BASE + path, query);

export interface TaskQuery {
  team?: string;
  developer?: string | readonly string[];
  repo?: string | readonly string[];
  state?: readonly string[];
  external?: string;
  updated_since?: string;
  with_checks?: boolean;
  limit?: number;
  cursor?: string;
  status?: readonly string[];
  reason?: readonly string[];
  waiting_on?: readonly string[];
  workflow?: string;
  with_status?: boolean;
}

export interface FlowReadQuery {
  team?: string;
  repo?: readonly string[];
  developer?: readonly string[];
  state?: readonly string[];
  workflow?: string;
}

export interface FlowQuery {
  from?: string;
  to?: string;
  group_by?: string;
  team?: string;
  repo?: string;
  developer?: string;
  bucket?: string;
}

export interface CostQuery {
  from?: string;
  to?: string;
  team?: string;
  repo?: string;
  developer?: string;
  group_by?: 'repo' | 'model' | 'agent_type';
  bucket?: 'day' | 'week';
}

export const api = {
  getOverview: (q: Query) => get<OverviewPage>('/overview', q),
  getDevelopers: () => get<DeveloperList>('/developers'),
  getRepos: () => get<RepoList>('/repos'),
  getTeams: () => get<TeamList>('/teams'),
  getTasks: (q: TaskQuery = {}) => get<TaskPage>('/tasks', { ...q }),
  getFlow: (q: FlowReadQuery = {}) => get<FlowSnapshot>('/flow', { ...q }),
  getTask: (id: string, repo: string) =>
    get<TaskDetail>(`/tasks/${encodeURIComponent(id)}`, { repo }),
  getTaskEvents: (id: string, repo: string, q: { limit?: number; cursor?: string } = {}) =>
    get<TaskEventsPage>(`/tasks/${encodeURIComponent(id)}/events`, {
      repo,
      ...q,
    }),
  getTaskCost: (id: string, repo: string) =>
    get<TaskCost>(`/tasks/${encodeURIComponent(id)}/cost`, { repo }),
  getCostMetrics: (q: CostQuery = {}) => get<CostMetrics>('/metrics/cost', { ...q }),
  getEvents: (q: { since?: string; kind?: readonly string[]; limit?: number } = {}) =>
    get<FeedPage>('/events', { ...q }),
  getFlowMetrics: (q: FlowQuery = {}) => get<FlowMetrics>('/metrics/flow', { ...q }),
  getFlowStates: (q: { team?: string; repo?: string; developer?: string } = {}) =>
    get<FlowStates>('/metrics/flow/states', { ...q }),
  getSummary: (q: { team?: string } = {}) => get<Summary>('/summary', { ...q }),
  async getWorkflows(): Promise<WorkflowsResult> {
    try {
      return (await get<WorkflowList>('/workflows')).items;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return onWorkflowsNotFound();
      throw e;
    }
  },
  getMe: () => request<Me>('/auth/me'),
  getHqHealth: () => request<Healthz>('/api/healthz'),
  getUiHealth: () => request<Healthz>('/healthz'),
};

export function streamUrl(since?: string | null): string {
  return `${API_BASE}/events/stream${buildQuery({ since })}`;
}
