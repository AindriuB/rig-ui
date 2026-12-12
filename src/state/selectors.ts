import { workflowLabel, taskGraph } from './workflows';
import type { TaskKey, TaskSummary, Team } from '../api/types';
import type { AppState, Filters } from './store';

export const FALLBACK_FINAL = ['merged', 'done'];
export const ACTIVE_WINDOW_MS = 5 * 60_000;

export function filterTasks(
  tasks: Iterable<TaskSummary>,
  filters: Filters,
  teams: readonly Team[],
): TaskSummary[] {
  const teamRepos = filters.team
    ? new Set(teams.find((t) => t.name === filters.team)?.repos ?? [])
    : null;
  const out: TaskSummary[] = [];
  for (const t of tasks) {
    if (teamRepos && !teamRepos.has(t.repo)) continue;
    if (filters.repos.length && !filters.repos.includes(t.repo)) continue;
    if (filters.developers.length && !t.developers.some((d) => filters.developers.includes(d)))
      continue;
    if (filters.states.length && !filters.states.includes(t.state)) continue;
    out.push(t);
  }
  return out;
}

export const visibleTasks = (s: AppState): TaskSummary[] =>
  filterTasks(s.tasks.values(), s.filters, s.teams);

export function finalStates(s: AppState): string[] {
  if (s.workflows === 'unavailable') return FALLBACK_FINAL;
  const out = new Set<string>();
  for (const w of s.workflows) for (const st of w.states) if (st.final) out.add(st.name);
  return [...out];
}

export const inFlight = (s: Pick<AppState, 'workflows'>, task: TaskSummary): boolean =>
  task.state !== 'stopped' &&
  !(s.workflows !== 'unavailable'
    ? (taskGraph(s.workflows, task.workflow)?.states.find((st) => st.name === task.state)?.final ??
      FALLBACK_FINAL.includes(task.state))
    : FALLBACK_FINAL.includes(task.state));

function openTasks(s: AppState): TaskSummary[] {
  return [...s.tasks.values()].filter((t) => inFlight(s, t));
}

export function openCountByRepo(s: AppState): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of openTasks(s)) out.set(t.repo, (out.get(t.repo) ?? 0) + 1);
  return out;
}

export function openCountByTeam(s: AppState): Map<string, number> {
  const out = new Map<string, number>();
  const open = openCountByRepo(s);
  for (const team of s.teams) {
    out.set(
      team.name,
      team.repos.reduce((n, r) => n + (open.get(r) ?? 0), 0),
    );
  }
  return out;
}

export const since = (s: AppState, t: TaskSummary): string =>
  t.stateEnteredAt ?? s.stateSince.get(`${t.repo}/${t.id}`) ?? t.updated;

/** Visible tasks in a state, longest wait first. */
export function tasksInState(s: AppState, workflow: string, state: string): TaskSummary[] {
  return visibleTasks(s)
    .filter((t) => workflowLabel(t.workflow) === workflow && t.state === state)
    .sort((a, b) => Date.parse(since(s, a)) - Date.parse(since(s, b)));
}

export function activityContributor(s: AppState, key: TaskKey): string {
  return s.lastActor.get(key) ?? s.tasks.get(key)?.developers.at(-1) ?? 'unknown';
}

export type Presence = 'active' | 'idle';

export function presence(s: AppState, subject: string, now: Date): Presence {
  const at = s.lastEventAt.get(subject);
  if (!at) return 'idle';
  const t = Date.parse(at);
  return !Number.isNaN(t) && now.getTime() - t <= ACTIVE_WINDOW_MS ? 'active' : 'idle';
}

export function wipCount(s: AppState, subject: string): number {
  return openTasks(s).filter(
    (t) => t.state !== 'planned' && activityContributor(s, `${t.repo}/${t.id}`) === subject,
  ).length;
}

export function activeDeveloperCount(s: AppState, now: Date): number {
  return s.developers.filter((d) => presence(s, d.subject, now) === 'active').length;
}
