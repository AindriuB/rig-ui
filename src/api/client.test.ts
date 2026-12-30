import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, buildQuery, session } from './client';
import { workflowsFixture } from './fixtures/workflows';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });

let fetchMock: ReturnType<typeof vi.fn>;
let redirect: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  redirect = vi.fn();
  session.redirect = redirect as unknown as typeof session.redirect;
  session.redirecting = false;
  window.history.pushState({}, '', '/portal?x=1');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('api client', () => {
  it('calls /api/v1 with same-origin credentials and repeated state', async () => {
    fetchMock.mockResolvedValue(json({ items: [], next: null }));
    await api.getTasks({ state: ['planned', 'reviewed'], limit: 200, team: 't' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/tasks?state=planned&state=reviewed&limit=200&team=t');
    expect(init.credentials).toBe('same-origin');
  });

  it('covers every listed path', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({})));
    await api.getDevelopers();
    await api.getRepos();
    await api.getTeams();
    await api.getTask('t 1', 'r');
    await api.getTaskEvents('t1', 'r', { limit: 5 });
    await api.getEvents({ kind: ['transition', 'external'] });
    await api.getFlowMetrics({ group_by: 'developer' });
    await api.getFlowStates();
    await api.getSummary();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/developers',
      '/api/v1/repos',
      '/api/v1/teams',
      '/api/v1/tasks/t%201?repo=r',
      '/api/v1/tasks/t1/events?repo=r&limit=5',
      '/api/v1/events?kind=transition&kind=external',
      '/api/v1/metrics/flow?group_by=developer',
      '/api/v1/metrics/flow/states',
      '/api/v1/summary',
    ]);
  });

  it('reads the cost of one task in its repo', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api.getTaskCost('t 1', 'a/b');
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/v1/tasks/t%201/cost?repo=a%2Fb');
  });

  it('reads the cost metrics with their filters and grouping', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api.getCostMetrics({
      from: 'f',
      to: 'u',
      team: 't',
      repo: 'r',
      developer: 'ann',
      group_by: 'agent_type',
      bucket: 'week',
    });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      '/api/v1/metrics/cost?from=f&to=u&team=t&repo=r&developer=ann&group_by=agent_type&bucket=week',
    );
  });

  it('reads /v1/flow with repeated repo, developer and state filters', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api.getFlow({
      team: 't',
      repo: ['a', 'b'],
      developer: ['ann', 'ben'],
      state: ['x', 'y'],
      workflow: 'w v2',
    });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      '/api/v1/flow?team=t&repo=a&repo=b&developer=ann&developer=ben&state=x&state=y&workflow=w+v2',
    );
  });

  it('sends the status filters and repeated repo and developer on the task list', async () => {
    fetchMock.mockResolvedValue(json({ items: [], next: null }));
    await api.getTasks({
      status: ['stuck', 'yours'],
      reason: ['inactive'],
      waiting_on: ['ann'],
      workflow: 'w v1',
      with_status: true,
      repo: ['a', 'b'],
      developer: ['ann', 'ben'],
    });
    expect(fetchMock.mock.calls[0]![0]).toBe(
      '/api/v1/tasks?status=stuck&status=yours&reason=inactive&waiting_on=ann&workflow=w+v1' +
        '&with_status=true&repo=a&repo=b&developer=ann&developer=ben',
    );
  });

  it('throws ApiError from problem+json', async () => {
    fetchMock.mockResolvedValue(
      json(
        { status: 403, code: 'FORBIDDEN', detail: 'nope', title: 'x', type: 'about:blank' },
        403,
      ),
    );
    const err = await api.getTeams().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, code: 'FORBIDDEN', detail: 'nope' });
  });

  it('buildQuery skips empty values', () => {
    expect(buildQuery({ a: undefined, b: '', c: 0 })).toBe('?c=0');
  });
});

describe('401 handling', () => {
  const unauth = (code: string) => json({ status: 401, code, detail: 'd' }, 401);

  it('redirects once to login with returnTo', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(unauth('NO_SESSION')));
    await api.getTeams().catch(() => {});
    await api.getRepos().catch(() => {});
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledWith('/auth/login?returnTo=%2Fportal%3Fx%3D1');
  });

  it('redirects on SESSION_EXPIRED', async () => {
    fetchMock.mockResolvedValue(unauth('SESSION_EXPIRED'));
    await api.getTeams().catch(() => {});
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it('does not redirect when already under /auth/', async () => {
    window.history.pushState({}, '', '/auth/login');
    fetchMock.mockResolvedValue(unauth('NO_SESSION'));
    await api.getTeams().catch(() => {});
    expect(redirect).not.toHaveBeenCalled();
  });

  it('ignores other 401 codes', async () => {
    fetchMock.mockResolvedValue(unauth('BAD_TOKEN'));
    await api.getTeams().catch(() => {});
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe('getWorkflows', () => {
  it('returns the server list on 200', async () => {
    fetchMock.mockResolvedValue(json({ items: workflowsFixture }));
    expect(await api.getWorkflows()).toEqual(workflowsFixture);
  });
  it('is unavailable on 404 without the fixture flag', async () => {
    fetchMock.mockResolvedValue(json({ status: 404, code: 'NOT_FOUND', detail: '' }, 404));
    expect(await api.getWorkflows()).toBe('unavailable');
  });
  it('returns the fixture on 404 with the flag', async () => {
    vi.stubEnv('VITE_WORKFLOWS_FIXTURE', '1');
    fetchMock.mockResolvedValue(json({ status: 404, code: 'NOT_FOUND', detail: '' }, 404));
    expect(await api.getWorkflows()).toEqual(workflowsFixture);
  });
  it('rethrows other errors', async () => {
    fetchMock.mockResolvedValue(json({ status: 500, code: 'X', detail: '' }, 500));
    await expect(api.getWorkflows()).rejects.toBeInstanceOf(ApiError);
  });
});
