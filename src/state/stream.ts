import { api, streamUrl } from '../api/client';
import {
  taskKey,
  type FeedItem,
  type TaskDetail,
  type TaskKey,
  type TaskSummary,
} from '../api/types';
import { emitTransition, EVENT_CAP, useStore } from './store';

export const BACKOFF_START_MS = 1000;
export const BACKOFF_CAP_MS = 30_000;

let source: EventSource | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let backoff = BACKOFF_START_MS;
const requested = new Set<TaskKey>();

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

export function closeStream(): void {
  clearTimer();
  if (source) {
    source.onopen = source.onmessage = source.onerror = null;
    source.close();
    source = null;
  }
}

function connect(): void {
  closeStream();
  const { cursor } = useStore.getState();
  const es = new EventSource(streamUrl(cursor));
  source = es;
  es.onopen = () => {
    backoff = BACKOFF_START_MS;
    useStore.setState({ streamStatus: 'live' });
  };
  es.onmessage = (m: MessageEvent<string>) => {
    useStore.setState({ streamStatus: 'live' });
    let item: FeedItem;
    try {
      item = JSON.parse(m.data) as FeedItem;
    } catch {
      return;
    }
    applyFrame(m.lastEventId, item);
  };
  es.onerror = () => {
    if (useStore.getState().paused) return;
    useStore.setState({ streamStatus: 'down' });
    if (es.readyState === EventSource.CLOSED) {
      // The browser gave up; resume from the cursor ourselves.
      source = null;
      const delay = backoff;
      backoff = Math.min(backoff * 2, BACKOFF_CAP_MS);
      clearTimer();
      timer = setTimeout(connect, delay);
    }
  };
}

export function openStream(): void {
  backoff = BACKOFF_START_MS;
  useStore.setState({ streamStatus: 'connecting' });
  connect();
}

async function ensureTask(repo: string, id: string): Promise<void> {
  const key = taskKey(repo, id);
  if (useStore.getState().tasks.has(key) || requested.has(key)) return;
  requested.add(key);
  try {
    const detail = await api.getTask(id, repo);
    const summary = pickSummary(detail);
    useStore.setState((s) => ({
      tasks: new Map(s.tasks).set(key, summary),
    }));
  } catch {
    /* the task stays unknown; the next load will pick it up */
  }
}

/** Apply one feed frame. Idempotent on `cursor`. */
export function applyFrame(cursor: string, item: FeedItem): void {
  const state = useStore.getState();
  if (cursor && state.events.some((e) => e.cursor === cursor)) return;
  const { event } = item;
  const key = item.task ? taskKey(item.repo, item.task) : null;
  const at = event.time || item.receivedAt;

  const lastEventAt = new Map(state.lastEventAt).set(item.developer, at);
  const lastActor = key ? new Map(state.lastActor).set(key, item.developer) : state.lastActor;
  useStore.setState({
    cursor: cursor || state.cursor,
    events: [{ cursor, item, event }, ...state.events].slice(0, EVENT_CAP),
    lastEventAt,
    lastActor,
  });

  if (!key || !item.task) return;
  const known = state.tasks.has(key);
  const id = item.task;
  const finish = () => applyTaskEffects(key, item);
  if (known) finish();
  else void ensureTask(item.repo, id).then(finish);
}

function applyTaskEffects(key: TaskKey, item: FeedItem): void {
  const { event } = item;
  if (event.kind !== 'transition') return;
  const task = useStore.getState().tasks.get(key);
  if (!task) return;
  const { from, to } = event.data;
  useStore.setState((s) => ({
    tasks: new Map(s.tasks).set(key, {
      ...task,
      state: to,
      previous: from,
      updated: event.time,
    }),
    stateSince: new Map(s.stateSince).set(key, event.time),
  }));
  emitTransition({
    key,
    workflow: task.workflow.name,
    from,
    to,
    developer: item.developer,
    at: event.time,
  });
}

function pickSummary(d: TaskDetail): TaskSummary {
  const copy: Partial<TaskDetail> = { ...d };
  delete copy.task;
  delete copy.findings;
  delete copy.notes;
  delete copy.children;
  return copy as TaskSummary;
}
