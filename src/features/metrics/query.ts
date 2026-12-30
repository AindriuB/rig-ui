import type { FlowQuery } from '../../api/client';
import type { Filters, MetricsQuery } from '../../state/store';

export const DEBOUNCE_MS = 250;
export const MAX_WINDOW_DAYS = 366;
const DAY_MS = 86_400_000;

export const FILTER_NOTE = 'Metrics filter by one repo and one developer at a time; showing all';

export interface MappedFilters {
  team?: string;
  repo?: string;
  developer?: string;
  note: boolean;
}

export function mapFilters(f: Filters): MappedFilters {
  return {
    team: f.team || undefined,
    repo: f.repos.length === 1 ? f.repos[0] : undefined,
    developer: f.developers.length === 1 ? f.developers[0] : undefined,
    note: f.repos.length > 1 || f.developers.length > 1,
  };
}

export function toFlowQuery(q: MetricsQuery, m: MappedFilters): FlowQuery {
  return {
    from: q.from,
    to: q.to,
    group_by: q.groupBy || undefined,
    bucket: q.bucket || undefined,
    team: m.team,
    repo: m.repo,
    developer: m.developer,
  };
}

export function presetWindow(days: number, now = new Date()): { from: string; to: string } {
  return {
    from: new Date(now.getTime() - days * DAY_MS).toISOString(),
    to: now.toISOString(),
  };
}

/** Whole days between two RFC 3339 instants (fractional). */
export function windowDays(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / DAY_MS;
}

/** Validate custom `yyyy-mm-dd` dates; returns an error message or the window. */
export function customWindow(
  fromDate: string,
  toDate: string,
): { error: string } | { from: string; to: string } {
  if (!fromDate || !toDate) return { error: 'Choose both dates' };
  const from = new Date(`${fromDate}T00:00:00.000Z`);
  const to = new Date(`${toDate}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return { error: 'Invalid date' };
  if (to.getTime() < from.getTime()) return { error: 'The end date must not be before the start' };
  // The To date counts as a whole day, so the half-open window ends the day after it.
  const end = new Date(to.getTime() + DAY_MS);
  if (windowDays(from.toISOString(), end.toISOString()) > MAX_WINDOW_DAYS) {
    return { error: `The window can be at most ${MAX_WINDOW_DAYS} days` };
  }
  return { from: from.toISOString(), to: end.toISOString() };
}
