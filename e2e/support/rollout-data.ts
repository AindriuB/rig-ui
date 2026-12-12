import { taskDetailFixture as base } from '../../src/api/fixtures';

// Keep the wait and history fixed while renewing the simulated head observation.
export function rolloutData(start: number, resolved: boolean, now = Date.now()) {
  const iso = (offset: number) => new Date(now + offset).toISOString();
  const sha = 'a'.repeat(40);
  const tasks = Array.from({ length: 600 }, (_, i) => ({
    ...base,
    updated: new Date(start - 60000).toISOString(),
    repo: 'org/project-' + (i % 5),
    workflow: { name: 'delivery', version: (i % 2) + 1 },
    developers: [i % 3 === 0 ? 'Sam' : 'Ada'],
    id: 'T' + i,
    short: 't-' + i,
    title: 'Change ' + i,
    openBlocking: 0,
    openFindings: 0,
    state: 'review',
  }));
  const request = {
    v: 1,
    state: 'review',
    status: 'waiting',
    waitingOn: 'Sam',
    waitingOnViewer: false,
    reason: 'Review requested',
    waitingSince: new Date(start - 7200000).toISOString(),
    reviewRevision: sha,
    checks: [{ stage: 'Tests', status: 'pass', evalId: 'result' }],
    freshness: 'stale',
    head: 'b'.repeat(40),
    headObservedAt: iso(-500),
    headExpiresAt: iso(89500),
  };
  const check = {
    state: 'review',
    who: 'agent',
    action: 'review',
    expiresAt: iso(90000),
    partial: false,
    blockers: [{ to: 'approved', reason: 'Missing code review', next: 'Run code-review' }],
  };

  const target = {
    ...tasks[1]!,
    title: 'Verify new checkout',
    updated: new Date(start - 1000).toISOString(),
    attention: resolved ? undefined : request,
    guidance: resolved ? { ...check, blockers: [] } : check,
  };
  const items = [
    target,
    ...tasks
      .filter((t) => t.id !== target.id)
      .map((t) => ({ ...t, guidance: check, attention: undefined })),
    {
      ...tasks[2]!,
      repo: 'org/archive',
      id: 'T600',
      short: 't-600',
      title: 'Check archive',
      guidance: undefined,
      attention: undefined,
    },
  ];
  const history = [
    {
      v: 1,
      id: 'event',
      kind: 'eval',
      time: new Date(start - 7600000).toISOString(),
      seq: 1,
      actor: 'tester',
      data: {
        id: 'result',
        stage: 'Tests',
        sha,
        verdict: 'pass',
        evidence: ['reports/checkout.txt'],
      },
    },
    {
      v: 1,
      id: 'note',
      kind: 'note',
      time: new Date(start - 1000).toISOString(),
      seq: 2,
      actor: 'Ada',
      data: { text: 'Any news?' },
    },
  ];
  function overview(q: URLSearchParams) {
    const matches = (key: string, value: string) => !q.has(key) || q.getAll(key).includes(value);
    const scope = items.filter(
      (t) =>
        matches('team', 'pilot') &&
        matches('repo', t.repo) &&
        matches('state', t.state) &&
        matches('developer', t.developers[0]!) &&
        matches('workflow', 'delivery v' + t.workflow.version),
    );
    const blocked = (t: (typeof items)[number]) => !!t.guidance?.blockers.length;
    const groups = [1, 2].flatMap((version) => {
      const rows = scope.filter((t) => t.workflow.version === version);
      if (!rows.length) return [];
      const active = rows.filter(blocked);
      return [
        {
          name: 'delivery',
          version,
          all: rows.length,
          blocked: active.length,
          attention: active.length,
          unknown: rows.filter((t) => !t.guidance).length,
          mine: 0,
          blocking: 0,
          oldest: active.includes(target) ? request.waitingSince : null,
          firstRepo: active[0]?.repo,
          firstId: active[0]?.id,
        },
      ];
    });
    const mode = q.get('queue') ?? 'attention';
    const rows = scope.filter(
      (t) =>
        mode === 'all' ||
        (mode === 'unknown'
          ? !t.guidance
          : (mode === 'blocked' || mode === 'attention') && blocked(t)),
    );
    const offset = Number(q.get('cursor') || 0);
    const end = offset + Number(q.get('limit') || 40);
    return {
      groups,
      items: rows.slice(offset, end),
      next: end < rows.length ? String(end) : null,
      asOf: iso(0),
      revision: resolved ? '2' : '1',
    };
  }
  function read(url: URL) {
    if (url.pathname === '/api/v1/workflows') {
      return {
        items: [1, 2].map((version) => ({
          name: 'delivery',
          version,
          states: [
            {
              name: 'review',
              final: false,
              count: items.filter((t) => t.workflow.version === version).length,
            },
            { name: 'approved', final: true, count: 0 },
          ],
          edges: [{ from: 'review', to: 'approved', count: 0 }],
        })),
      };
    }
    const q = url.searchParams;
    if (url.pathname === '/api/v1/overview') return overview(q);
    const match = url.pathname.match(/^[/]api[/]v1[/]tasks[/](T[0-9]+)([/]events)?$/);
    const task = items.find((t) => t.id === match?.[1] && t.repo === q.get('repo'));
    if (!task) return;
    if (!match?.[2]) return task;
    return {
      next: null,
      items:
        task === target
          ? history
          : task.id === 'T0'
            ? [
                {
                  v: 1,
                  id: 'update',
                  kind: 'note',
                  seq: 1,
                  time: task.updated,
                  actor: 'Sam',
                  data: { text: 'Updated the estimate.' },
                },
              ]
            : [],
    };
  }
  return { read, target };
}
