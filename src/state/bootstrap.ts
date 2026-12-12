import { api, ApiError } from '../api/client';
import type { TaskKey, TaskSummary } from '../api/types';
import {
  abandonBuffer,
  beginSnapshot,
  bufferLength,
  closeStream,
  drain,
  openBuffered,
  resetStreamState,
  setReloadHook,
} from './stream';
import { useStore } from './store';

export const PAGE_LIMIT = 200;
export const TASK_CAP = 5000;

let run = 0;

async function loadTasks(marks: Map<TaskKey, number>) {
  const all: TaskSummary[] = [];
  let cursor: string | undefined;
  do {
    const mark = bufferLength();
    const page = await api.getTasks({ limit: PAGE_LIMIT, cursor });
    for (const t of page.items) marks.set(`${t.repo}/${t.id}`, mark);
    all.push(...page.items);
    cursor = page.next ?? undefined;
  } while (cursor && all.length < TASK_CAP);
  return { items: all, truncated: Boolean(cursor), next: cursor };
}

/** Refresh only task pages. Keep the stream, pause setting and event log intact. */
export async function refreshTasks(): Promise<boolean> {
  if (!beginSnapshot()) return false;
  const token = ++run;
  const marks = new Map<TaskKey, number>();
  let page;
  try {
    page = await loadTasks(marks);
  } catch {
    if (token === run) drain({ tasks: useStore.getState().tasks }, new Map());
    return false;
  }
  if (token !== run) return false;
  const tasks = new Map<TaskKey, TaskSummary>();
  for (const t of page.items) tasks.set(`${t.repo}/${t.id}`, t);
  drain(
    { tasks, tasksLoadedAt: Date.now(), tasksTruncated: page.truncated, tasksNext: page.next },
    marks,
  );
  return true;
}

const version = (h: { version?: string } | undefined) =>
  typeof h?.version === 'string' && h.version ? h.version : null;

const isSessionError = (e: unknown) =>
  e instanceof ApiError &&
  e.status === 401 &&
  (e.code === 'NO_SESSION' || e.code === 'SESSION_EXPIRED');

/** Merge steps 3-4: fetch everything while the stream buffers, then drain. */
async function load(token: number): Promise<void> {
  const marks = new Map<TaskKey, number>();
  const soft = <T>(p: Promise<T>) => p.catch(() => undefined);
  const [tasks, developers, teams, repos, me, workflows, stateAges, ui, hq] =
    await Promise.allSettled([
      loadTasks(marks),
      api.getDevelopers(),
      api.getTeams(),
      api.getRepos(),
      soft(api.getMe()),
      soft(api.getWorkflows()),
      soft(api.getFlowStates()),
      soft(api.getUiHealth()),
      soft(api.getHqHealth()),
    ]);
  if (token !== run) return;

  if (
    tasks.status !== 'fulfilled' ||
    developers.status !== 'fulfilled' ||
    teams.status !== 'fulfilled' ||
    repos.status !== 'fulfilled'
  ) {
    const reasons = [tasks, developers, teams, repos].flatMap((r) =>
      r.status === 'rejected' ? [r.reason as unknown] : [],
    );
    abandonBuffer();
    closeStream();
    if (reasons.some(isSessionError)) return; // AC2 redirects
    const reason = reasons[0];
    useStore.setState({
      loadState: 'error',
      loadError: reason instanceof Error ? reason.message : String(reason),
      streamStatus: 'down',
    });
    return;
  }

  const taskMap = new Map<TaskKey, TaskSummary>();
  for (const t of tasks.value.items) taskMap.set(`${t.repo}/${t.id}`, t);

  const lastEventAt = new Map(useStore.getState().lastEventAt);
  for (const d of developers.value.items) {
    const at = d.lastEventAt ?? d.lastSeen;
    const prev = lastEventAt.get(d.subject);
    if (at && (!prev || Date.parse(at) > Date.parse(prev))) lastEventAt.set(d.subject, at);
  }
  const val = <T>(r: PromiseSettledResult<T | undefined>) =>
    r.status === 'fulfilled' ? r.value : undefined;

  drain(
    {
      tasks: taskMap,
      tasksLoadedAt: Date.now(),
      tasksTruncated: tasks.value.truncated,
      tasksNext: tasks.value.next,
      developers: developers.value.items,
      teams: teams.value.items,
      repos: repos.value.items,
      lastEventAt,
      user: val(me) ?? null,
      workflows: val(workflows) ?? 'unavailable',
      liveEdgeCounts: new Map(),
      stateAges: val(stateAges) ?? { generatedAt: '', states: [] },
      serverInfo: { uiVersion: version(val(ui)), hqVersion: version(val(hq)) },
      loadState: 'ready',
      loadError: null,
    },
    marks,
  );
}

export async function bootstrap(): Promise<void> {
  const token = ++run;
  closeStream();
  resetStreamState();
  setReloadHook(() => {
    // A (re)open with no cursor: same buffer, reload, drain path.
    const t = ++run;
    void load(t);
  });
  useStore.setState({
    loadState: 'loading',
    loadError: null,
    cursor: null,
    events: [],
    lastActor: new Map(),
  });
  await openBuffered();
  if (token !== run) return;
  await load(token);
}
