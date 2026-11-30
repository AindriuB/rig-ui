import type { Developer, Repo, TaskKey, TaskSummary, Team } from '../../api/types';
import { taskKey } from '../../api/types';
import { parseExternal } from '../../lib/format';

export const MAX_ITEMS = 50;

export type PaletteGroup = 'Tasks' | 'Tickets' | 'Repos' | 'Developers' | 'Teams';
export const GROUP_ORDER: PaletteGroup[] = ['Tasks', 'Tickets', 'Repos', 'Developers', 'Teams'];

export type PaletteItem =
  | {
      kind: 'best';
      group: 'Best match';
      value: string;
      key: TaskKey;
      task: TaskSummary;
      matched: string;
    }
  | { kind: 'task'; group: 'Tasks'; value: string; key: TaskKey; task: TaskSummary }
  | {
      kind: 'ticket';
      group: 'Tickets';
      value: string;
      key: TaskKey;
      task: TaskSummary;
      ticket: string;
    }
  | { kind: 'repo'; group: 'Repos'; value: string; repo: string }
  | { kind: 'developer'; group: 'Developers'; value: string; developer: string }
  | { kind: 'team'; group: 'Teams'; value: string; team: string };

export interface SearchSource {
  tasks: Map<TaskKey, TaskSummary>;
  repos: Repo[];
  developers: Developer[];
  teams: Team[];
}

interface Hit<T> {
  item: T;
  exact: boolean;
}

/** Exact matches first; otherwise the input order is kept. */
function rank<T>(hits: Hit<T>[]): T[] {
  return [...hits.filter((h) => h.exact), ...hits.filter((h) => !h.exact)].map((h) => h.item);
}

export function searchItems(query: string, store: SearchSource): PaletteItem[] {
  const q = query.trim().toLowerCase();
  const has = (s: string | null | undefined) => !!s && s.toLowerCase().includes(q);

  let best: TaskSummary | null = null;
  let bestMatched = '';
  const tasks: Hit<PaletteItem>[] = [];
  const tickets: Hit<PaletteItem>[] = [];
  if (q) {
    for (const task of store.tasks.values()) {
      const key = taskKey(task.repo, task.id);
      const ext = parseExternal(task.external);
      const exactTask = [task.short, task.id].some((s) => s.toLowerCase() === q);
      if ((exactTask || ext?.key.toLowerCase() === q) && (!best || task.updated > best.updated)) {
        best = task;
        bestMatched = exactTask
          ? [task.short, task.id].find((s) => s.toLowerCase() === q)!
          : ext!.key;
      }
      if ([task.short, task.id, task.slug, task.title].some(has)) {
        tasks.push({
          item: { kind: 'task', group: 'Tasks', value: `task:${key}`, key, task },
          exact: exactTask,
        });
      }
      if (ext && has(ext.key)) {
        tickets.push({
          item: {
            kind: 'ticket',
            group: 'Tickets',
            value: `ticket:${key}`,
            key,
            task,
            ticket: ext.key,
          },
          exact: ext.key.toLowerCase() === q,
        });
      }
    }
  }
  const repos = store.repos
    .filter((r) => has(r.key))
    .map<Hit<PaletteItem>>((r) => ({
      item: { kind: 'repo', group: 'Repos', value: `repo:${r.key}`, repo: r.key },
      exact: r.key.toLowerCase() === q,
    }));
  const developers = store.developers
    .filter((d) => has(d.subject))
    .map<Hit<PaletteItem>>((d) => ({
      item: {
        kind: 'developer',
        group: 'Developers',
        value: `developer:${d.subject}`,
        developer: d.subject,
      },
      exact: d.subject.toLowerCase() === q,
    }));
  const teams = store.teams
    .filter((t) => has(t.name))
    .map<Hit<PaletteItem>>((t) => ({
      item: { kind: 'team', group: 'Teams', value: `team:${t.name}`, team: t.name },
      exact: t.name.toLowerCase() === q,
    }));

  const bestKey = best ? taskKey(best.repo, best.id) : null;
  const bestItem: PaletteItem[] = best
    ? [
        {
          kind: 'best',
          group: 'Best match',
          value: `best:${bestKey}`,
          key: bestKey!,
          task: best,
          matched: bestMatched,
        },
      ]
    : [];
  const rest = [tasks, tickets, repos, developers, teams].flatMap(rank);
  return [...bestItem, ...rest].slice(0, MAX_ITEMS);
}
