import { api, ApiError } from '../api/client';
import type { TaskSummary, TaskKey } from '../api/types';
import { openStream } from './stream';
import { useStore } from './store';

export const PAGE_LIMIT = 200;
export const TASK_CAP = 5000;

async function loadTasks(): Promise<TaskSummary[]> {
  const all: TaskSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.getTasks({ limit: PAGE_LIMIT, cursor });
    all.push(...page.items);
    cursor = page.next ?? undefined;
  } while (cursor && all.length < TASK_CAP);
  return all;
}

const version = (h: { version?: string } | undefined) =>
  typeof h?.version === 'string' && h.version ? h.version : null;

export async function bootstrap(): Promise<void> {
  useStore.setState({ loadState: 'loading', loadError: null });
  const soft = <T>(p: Promise<T>) => p.catch(() => undefined);
  const [tasks, developers, teams, repos, me, workflows, stateAges, ui, hq] =
    await Promise.allSettled([
      loadTasks(),
      api.getDevelopers(),
      api.getTeams(),
      api.getRepos(),
      soft(api.getMe()),
      soft(api.getWorkflows()),
      soft(api.getFlowStates()),
      soft(api.getUiHealth()),
      soft(api.getHqHealth()),
    ]);

  const required = [tasks, developers, teams, repos];
  const failed = required.find((r) => r.status === 'rejected');
  if (failed && failed.status === 'rejected') {
    const reason: unknown = failed.reason;
    if (reason instanceof ApiError && reason.status === 401) return; // AC2 redirects
    useStore.setState({
      loadState: 'error',
      loadError: reason instanceof Error ? reason.message : String(reason),
    });
    return;
  }
  if (
    tasks.status !== 'fulfilled' ||
    developers.status !== 'fulfilled' ||
    teams.status !== 'fulfilled' ||
    repos.status !== 'fulfilled'
  )
    return;

  const taskMap = new Map<TaskKey, TaskSummary>();
  for (const t of tasks.value) taskMap.set(`${t.repo}/${t.id}`, t);

  const lastEventAt = new Map<string, string>();
  for (const d of developers.value.items) {
    const at = d.lastEventAt ?? d.lastSeen;
    if (at) lastEventAt.set(d.subject, at);
  }
  const val = <T>(r: PromiseSettledResult<T | undefined>) =>
    r.status === 'fulfilled' ? r.value : undefined;

  useStore.setState({
    tasks: taskMap,
    developers: developers.value.items,
    teams: teams.value.items,
    repos: repos.value.items,
    lastEventAt,
    user: val(me) ?? null,
    workflows: val(workflows) ?? 'unavailable',
    stateAges: val(stateAges) ?? { generatedAt: '', states: [] },
    serverInfo: { uiVersion: version(val(ui)), hqVersion: version(val(hq)) },
    loadState: 'ready',
    loadError: null,
  });
  openStream();
}
