import type { AppState, FlowMode, PortalTab } from '../state';

export type RouteState = Pick<AppState, 'portalTab' | 'runTask' | 'flowMode'> & {
  filters: { team?: string; repos: string[]; developers: string[]; states: string[] };
};

const TABS: readonly PortalTab[] = ['metrics', 'tasks', 'reports'];

const safeDecode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** Parse a path-plus-query URL into the store fields the routes table names. */
export function parseRoute(url: string): RouteState {
  const u = new URL(url, 'http://rig-ui.invalid');
  const q = u.searchParams;
  const out: RouteState = {
    portalTab: 'flow',
    runTask: null,
    flowMode: q.get('mode') === 'lanes' ? 'byDeveloper' : 'combined',
    filters: {
      team: q.get('team') || undefined,
      repos: q.getAll('repo').filter(Boolean),
      developers: q.getAll('dev').filter(Boolean),
      states: q.getAll('state').filter(Boolean),
    },
  };
  const segs = u.pathname.split('/').filter(Boolean);
  if (segs.length === 1 && (TABS as readonly string[]).includes(segs[0]!)) {
    out.portalTab = segs[0] as PortalTab;
  } else if (segs.length === 3 && segs[0] === 'run') {
    const repo = safeDecode(segs[1]!);
    const id = safeDecode(segs[2]!);
    if (repo && id) {
      out.portalTab = 'run';
      out.runTask = `${repo}/${id}`;
    }
  }
  return out;
}

export function routePath(s: Pick<RouteState, 'portalTab' | 'runTask'>): string {
  if (s.portalTab === 'run' && s.runTask) {
    const i = s.runTask.lastIndexOf('/');
    if (i > 0) {
      const repo = s.runTask.slice(0, i);
      const id = s.runTask.slice(i + 1);
      return `/run/${encodeURIComponent(repo)}/${encodeURIComponent(id)}`;
    }
  }
  return s.portalTab === 'metrics' || s.portalTab === 'tasks' || s.portalTab === 'reports'
    ? `/${s.portalTab}`
    : '/';
}

/** Inverse of `parseRoute`. */
export function formatRoute(s: RouteState): string {
  const q = new URLSearchParams();
  if (s.filters.team) q.set('team', s.filters.team);
  for (const r of s.filters.repos) q.append('repo', r);
  for (const d of s.filters.developers) q.append('dev', d);
  for (const st of s.filters.states) q.append('state', st);
  if (s.flowMode === ('byDeveloper' satisfies FlowMode)) q.set('mode', 'lanes');
  const qs = q.toString();
  return routePath(s) + (qs ? `?${qs}` : '');
}
