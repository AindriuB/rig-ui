import { assessment } from '../queue/attention';
import { workflowLabel } from '../../state/workflows';
import type { TaskSummary } from '../../api/types';
import { parseExternal, toCsv, type CsvColumn } from '../../lib';
import { prUrl, trackerUrl, type LinkConfig } from '../../links';
import { prNumber } from '../../links/urls';
import { since, type AppState } from '../../state';

export interface TaskRow {
  task: TaskSummary;
  /** Values keyed by column; ticket and PR carry the key only. */
  values: Record<string, string | number>;
  ticketUrl: string;
  prUrl: string;
}

export const TABLE_COLUMNS = [
  { key: 'repo', label: 'Repo' },
  { key: 'id', label: 'ID' },
  { key: 'slug', label: 'Slug' },
  { key: 'title', label: 'Title' },
  { key: 'state', label: 'State' },
  { key: 'workflow', label: 'Workflow' },
  { key: 'waitingOn', label: 'Waiting on' },
  { key: 'ticket', label: 'Ticket' },
  { key: 'pr', label: 'PR' },
  { key: 'rounds', label: 'Rounds' },
  { key: 'openFindings', label: 'Open findings' },
  { key: 'timeInState', label: 'Time in state' },
  { key: 'updated', label: 'Updated' },
] as const;

export const CSV_COLUMNS: CsvColumn[] = [
  { key: 'repo' },
  { key: 'id' },
  { key: 'slug' },
  { key: 'title' },
  { key: 'state' },
  { key: 'workflow' },
  { key: 'owner' },
  { key: 'ticket' },
  { key: 'ticketUrl' },
  { key: 'pr' },
  { key: 'prUrl' },
  { key: 'rounds' },
  { key: 'openFindings' },
  { key: 'timeInState' },
  { key: 'updated' },
  { key: 'waitingOn' },
];

const rfc3339 = (iso: string): string => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toISOString();
};

export function buildRows(
  state: Pick<AppState, 'lastActor' | 'tasks' | 'stateSince'>,
  tasks: readonly TaskSummary[],
  config: LinkConfig,
  now: Date,
): TaskRow[] {
  return tasks.map((task) => {
    const ext = parseExternal(task.external);
    const pr = task.pr as Parameters<typeof prNumber>[0];
    const s = since(state as AppState, task);
    const seconds = Math.max(0, Math.floor((now.getTime() - Date.parse(s)) / 1000));
    return {
      task,
      ticketUrl: trackerUrl(task.external, config) ?? '',
      prUrl: prUrl(task.repo, pr, config) ?? '',
      values: {
        repo: task.repo,
        id: task.id,
        slug: task.slug,
        title: task.title,
        state: task.state,
        workflow: workflowLabel(task.workflow),
        // Keep the legacy CSV column. HQ does not supply an owner.
        owner: '',
        waitingOn: assessment(task)?.waitingOn ?? '',
        ticket: ext?.key ?? '',
        pr: prNumber(pr) ?? '',
        rounds: task.rounds,
        openFindings: task.openFindings,
        timeInState: Number.isNaN(seconds) ? '' : seconds,
        updated: rfc3339(task.updated),
      },
    };
  });
}

/** Neutralise spreadsheet formulas: only strings are touched, numbers pass through. */
const safe = (v: unknown): unknown =>
  typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;

export const csvOf = (rows: readonly TaskRow[]): string =>
  toCsv(
    rows.map((r) =>
      Object.fromEntries(
        Object.entries({ ...r.values, ticketUrl: r.ticketUrl, prUrl: r.prUrl }).map(([k, v]) => [
          k,
          safe(v),
        ]),
      ),
    ),
    CSV_COLUMNS,
  );

export function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'view'
  );
}

export const csvFilename = (now: Date, viewName?: string): string =>
  `rig-ui-${viewName === undefined ? 'tasks' : slugify(viewName)}-${stamp(now)}.csv`;

export function downloadCsv(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
