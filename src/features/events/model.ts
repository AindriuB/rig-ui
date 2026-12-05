import type { FeedItem, RigEvent, TaskKey, Team } from '../../api/types';
import type { Filters } from '../../state';
import { prNumber } from '../../links/urls';

export type DisplayKind = 'transition' | 'tracker' | 'finding' | 'note' | 'created' | 'other';

const obj = (data: unknown): Record<string, unknown> =>
  data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {};

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The external reference a tracker row points at, when its data carries one. */
export function trackerRef(item: FeedItem): string | null {
  const d = obj(item.event.data);
  return str(d.ref) ?? str(d.external);
}

export function transitionPr(event: RigEvent): unknown {
  if (event.kind !== 'transition') return undefined;
  const pr = event.data.pr;
  return pr === null || pr === undefined ? undefined : pr;
}

/** The from and to states of a plain transition row, else null. */
export function transitionStates(event: RigEvent): { from: string; to: string } | null {
  if (event.kind !== 'transition' || transitionPr(event) !== undefined) return null;
  return { from: String(event.data.from), to: String(event.data.to) };
}

export function displayKind(item: FeedItem): DisplayKind {
  const { event } = item;
  switch (event.kind) {
    case 'transition':
      return transitionPr(event) !== undefined ? 'tracker' : 'transition';
    case 'external':
    case 'tracker-sync':
    case 'tracker-report':
    case 'tracker-push':
      return 'tracker';
    case 'finding':
    case 'finding-status':
      return 'finding';
    case 'note':
      return 'note';
    case 'created':
      return 'created';
    default:
      return 'other';
  }
}

export function describe(item: FeedItem): string {
  const { event } = item;
  const d = obj(event.data);
  switch (event.kind) {
    case 'transition': {
      const pr = transitionPr(event);
      if (pr !== undefined) {
        const n = prNumber(pr as Parameters<typeof prNumber>[0]);
        return n !== null ? `opened PR #${n}` : 'opened PR';
      }
      return `${event.data.from} → ${event.data.to}`;
    }
    case 'external': {
      const ref = str(d.ref);
      const key = ref ? ref.slice(ref.indexOf(':') + 1) : '';
      return key ? `ticket ${key}` : 'ticket';
    }
    case 'tracker-sync':
      return 'tracker sync';
    case 'tracker-report':
      return 'tracker report';
    case 'tracker-push':
      return 'tracker push';
    case 'finding':
      return `finding ${str(d.status) ?? 'open'}`;
    case 'finding-status':
      return `finding ${str(d.status) ?? 'updated'}`;
    case 'note':
      return 'note';
    case 'created':
      return 'task created';
    case 'field':
      return `${event.data.name} set`;
    case 'count':
      return `${event.data.name} = ${event.data.value}`;
    default:
      return (event as RigEvent).kind;
  }
}

export const itemKey = (item: FeedItem): TaskKey | null =>
  item.task ? `${item.repo}/${item.task}` : null;

export function matchesStoreFilters(
  item: FeedItem,
  filters: Pick<Filters, 'team' | 'repos' | 'developers'>,
  teams: readonly Team[],
): boolean {
  if (filters.team) {
    const repos = teams.find((t) => t.name === filters.team)?.repos ?? [];
    if (!repos.includes(item.repo)) return false;
  }
  if (filters.repos.length && !filters.repos.includes(item.repo)) return false;
  if (filters.developers.length && !filters.developers.includes(item.developer)) return false;
  return true;
}

export interface AuditQuery {
  developer: string;
  repo: string;
  from: string;
  to: string;
}

const ms = (s: string): number | null => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
};

export function matchesAudit(item: FeedItem, q: AuditQuery): boolean {
  const dev = q.developer.trim();
  const repo = q.repo.trim();
  if (dev && item.developer !== dev) return false;
  if (repo && item.repo !== repo) return false;
  const from = ms(q.from);
  const to = ms(q.to);
  if (from !== null || to !== null) {
    const t = Date.parse(item.event.time);
    if (Number.isNaN(t)) return false;
    if (from !== null && t < from) return false;
    if (to !== null && t > to) return false;
  }
  return true;
}
