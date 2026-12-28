import { api, ApiError, streamUrl } from '../api/client';
import {
  taskKey,
  isReviewChange,
  type FeedItem,
  type TaskDetail,
  type TaskKey,
  type TaskSummary,
} from '../api/types';
import {
  emitTransition,
  EVENT_CAP,
  useStore,
  type StoredEvent,
  type TransitionEmit,
} from './store';

export const BACKOFF_START_MS = 1000;
export const BACKOFF_CAP_MS = 30_000;
const APPLIED_CAP = 5000;

interface Frame {
  cursor: string;
  item: FeedItem;
}
interface Version {
  seq: number;
  id: string;
}
interface Draft {
  tasks: Map<TaskKey, TaskSummary>;
  stateSince: Map<TaskKey, string>;
  events: StoredEvent[];
  lastEventAt: Map<string, string>;
  lastActor: Map<TaskKey, string>;
  cursor: string | null;
}

let source: EventSource | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let backoff = BACKOFF_START_MS;
let gen = 0;

// Merge state (see the task's "Stream/store merge").
let buffering = false;
let buffer: Frame[] = [];
let openWaiter: (() => void) | null = null;
let reloadHook: (() => void) | null = null;
let taskAddedHook: (() => void) | null = null;
const applied = new Set<string>();
const lastApplied = new Map<TaskKey, Version>();
const pending = new Map<TaskKey, { frames: Frame[] }>();

/** Clear every per-session merge structure. */
export function resetStreamState(): void {
  buffering = false;
  buffer = [];
  openWaiter = null;
  applied.clear();
  lastApplied.clear();
  pending.clear();
}

/** bootstrap registers how to run the load again (merge step 5). */
export function setReloadHook(fn: (() => void) | null): void {
  reloadHook = fn;
}
/** bootstrap registers what to check after a live event adds a task. */
export function setTaskAddedHook(fn: (() => void) | null): void {
  taskAddedHook = fn;
}
/** Reserve the existing stream for a manual snapshot without resetting the cursor. */
export function beginSnapshot(): boolean {
  if (buffering) return false;
  buffering = true;
  return true;
}

export function bufferLength(): number {
  return buffer.length;
}

function clearTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

export function closeStream(): void {
  gen++;
  clearTimer();
  if (source) {
    source.onopen = source.onmessage = source.onerror = null;
    source.close();
    source = null;
  }
}

const isSessionError = (e: unknown) =>
  e instanceof ApiError &&
  e.status === 401 &&
  (e.code === 'NO_SESSION' || e.code === 'SESSION_EXPIRED');

function lastBufferedCursor(): string | null {
  for (let i = buffer.length - 1; i >= 0; i--) if (buffer[i].cursor) return buffer[i].cursor;
  return null;
}

function connect(): void {
  closeStream();
  // While a load buffers, frames have not reached the store: resume from the
  // last buffered cursor so a close mid-load loses nothing (merge step 5).
  const cursor = useStore.getState().cursor ?? (buffering ? lastBufferedCursor() : null);
  const es = new EventSource(streamUrl(cursor));
  source = es;
  es.onopen = () => {
    backoff = BACKOFF_START_MS;
    useStore.setState({ streamStatus: 'live' });
    if (openWaiter) {
      const w = openWaiter;
      openWaiter = null;
      w();
      return;
    }
    // Decide from the live state at open time, not the cursor at creation:
    // a browser auto-reconnect keeps this source after frames moved the store.
    const live = useStore.getState().cursor ?? (buffering ? lastBufferedCursor() : null);
    if (live === null && reloadHook) {
      buffering = true;
      buffer = [];
      reloadHook();
    }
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
    if (es.readyState !== EventSource.CLOSED) return; // the browser retries itself
    source = null;
    const delay = backoff;
    backoff = Math.min(backoff * 2, BACKOFF_CAP_MS);
    clearTimer();
    const mine = gen;
    // One /auth/me probe per backoff step: an expired session must not loop.
    const probe = api.getMe().then(
      () => true,
      (e: unknown) => !isSessionError(e),
    );
    timer = setTimeout(() => {
      void probe.then((ok) => {
        if (ok && mine === gen) connect();
      });
    }, delay);
    void probe.then((ok) => {
      if (!ok && mine === gen) clearTimer();
    });
  };
}

export function openStream(): void {
  backoff = BACKOFF_START_MS;
  useStore.setState({ streamStatus: 'connecting' });
  connect();
}

/** Open a buffering stream with no cursor; resolves on its first open. */
export function openBuffered(): Promise<void> {
  buffering = true;
  buffer = [];
  return new Promise<void>((resolve) => {
    openWaiter = resolve;
    openStream();
  });
}

/** Stop buffering without draining (a failed load). */
export function abandonBuffer(): void {
  buffering = false;
  buffer = [];
  openWaiter = null;
}

const ts = (s: string) => {
  const n = Date.parse(s);
  return Number.isNaN(n) ? 0 : n;
};
const newer = (a: Version, b: Version) =>
  a.seq !== b.seq ? a.seq - b.seq : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

function makeDraft(base: {
  tasks: Map<TaskKey, TaskSummary>;
  stateSince: Map<TaskKey, string>;
  events: StoredEvent[];
  lastEventAt: Map<string, string>;
  lastActor: Map<TaskKey, string>;
  cursor: string | null;
}): Draft {
  return {
    tasks: new Map(base.tasks),
    stateSince: new Map(base.stateSince),
    events: [...base.events],
    lastEventAt: new Map(base.lastEventAt),
    lastActor: new Map(base.lastActor),
    cursor: base.cursor,
  };
}

const commit = (d: Draft) =>
  useStore.setState({
    tasks: d.tasks,
    stateSince: d.stateSince,
    events: d.events.slice(0, EVENT_CAP),
    lastEventAt: d.lastEventAt,
    lastActor: d.lastActor,
    cursor: d.cursor,
  });

const emitAll = (emits: TransitionEmit[]) => {
  for (const e of emits) emitTransition(e);
};

function remember(cursor: string): boolean {
  if (!cursor) return true;
  if (applied.has(cursor)) return false;
  applied.add(cursor);
  if (applied.size > APPLIED_CAP) applied.delete(applied.values().next().value as string);
  return true;
}

function bump(key: TaskKey, v: Version) {
  const cur = lastApplied.get(key);
  if (!cur || newer(v, cur) > 0) lastApplied.set(key, v);
}

/** Ingest one frame into a draft. `belowMark`: the snapshot already covers it. */
function ingest(
  d: Draft,
  frame: Frame,
  belowMark: (key: TaskKey) => boolean,
  emits: TransitionEmit[],
): void {
  const { cursor, item } = frame;
  if (!remember(cursor)) return;
  const { event } = item;
  const key = item.task ? taskKey(item.repo, item.task) : null;
  const at = event.time || item.receivedAt;

  d.cursor = cursor || d.cursor;
  d.events.unshift({ cursor, item, event });
  const prev = d.lastEventAt.get(item.developer);
  if (!prev || ts(at) >= ts(prev)) d.lastEventAt.set(item.developer, at);
  if (!key) return;
  d.lastActor.set(key, item.developer);

  const pend = pending.get(key);
  if (pend) {
    pend.frames.push(frame);
    return;
  }
  if (!d.tasks.has(key)) {
    startPending(key, item);
    return;
  }
  const cur: Version = { seq: event.seq, id: event.id };
  if (belowMark(key)) {
    bump(key, cur);
    return;
  }
  const la = lastApplied.get(key);
  if (event.kind === 'transition' && la && newer(cur, la) < 0) {
    startPending(key, item);
    return;
  }
  bump(key, cur);
  applyTransition(d, key, frame, emits);
}

// Unlike object identity, this token survives a concurrent observation
// refresh or note. A new review change or transition supersedes it.
const reviewRead = Symbol('reviewRead');
type PendingSummary = TaskSummary & { [reviewRead]?: symbol };

function applyTransition(d: Draft, key: TaskKey, frame: Frame, emits: TransitionEmit[]): void {
  const { item, cursor } = frame;
  const { event } = item;
  const original = d.tasks.get(key);
  if (!original) return;
  const task = original.guidance === undefined ? original : { ...original, guidance: null };
  if (task !== original) d.tasks.set(key, task);
  // A decision for an earlier snapshot must not reappear after a retry.
  // Notes are history only and do not reset a review wait.
  if (event.kind === 'note') return;
  // The subject match is private to the viewer. Re-read it from HQ, never
  // from the raw field payload. Drop late responses after another change.
  const review =
    typeof task.attention === 'object' &&
    task.attention !== null &&
    'reviewRevision' in task.attention;
  if (isReviewChange(event) || (event.kind === 'eval' && (review || task.attention === null))) {
    const token = Symbol();
    const invalidated = { ...task, attention: null, [reviewRead]: token };
    d.tasks.set(key, invalidated);
    void api.getTask(task.id, task.repo).then(
      (detail) => {
        const s = useStore.getState();
        const current = s.tasks.get(key) as PendingSummary | undefined;
        if (current?.[reviewRead] !== token || detail.state !== current.state) return;
        const next = { ...current, attention: detail.attention };
        delete next[reviewRead];
        useStore.setState({ tasks: new Map(s.tasks).set(key, next) });
      },
      () => {
        /* keep unavailable until refresh */
      },
    );
    return;
  }
  if ((review || task.attention === null) && event.kind !== 'transition') return;
  const snapshot = task.attention === undefined ? task : { ...task, attention: null };
  if (event.kind !== 'transition') {
    if (snapshot !== task) d.tasks.set(key, snapshot);
    return;
  }
  const { from, to } = event.data;
  const transitioned: PendingSummary = { ...snapshot };
  delete transitioned[reviewRead];
  d.tasks.set(key, {
    ...transitioned,
    state: to,
    previous: from,
    stateEnteredAt: event.time,
    updated: event.time,
  });
  d.stateSince.set(key, event.time);
  emits.push({
    key,
    workflow: task.workflow.name,
    from,
    to,
    developer: item.developer,
    at: event.time,
    cursor,
    seq: event.seq,
    eventId: event.id,
  });
}

function startPending(key: TaskKey, item: FeedItem): void {
  const entry = { frames: [] as Frame[] };
  pending.set(key, entry);
  const id = item.task as string;
  api.getTask(id, item.repo).then(
    (detail) => {
      if (pending.get(key) !== entry) return;
      pending.delete(key);
      const d = makeDraft(useStore.getState());
      d.tasks.set(key, pickSummary(detail));
      const emits: TransitionEmit[] = [];
      for (const f of entry.frames) {
        bump(key, { seq: f.item.event.seq, id: f.item.event.id });
        applyTransition(d, key, f, emits);
      }
      commit(d);
      emitAll(emits);
      taskAddedHook?.();
    },
    () => {
      if (pending.get(key) === entry) pending.delete(key); // the next frame retries
    },
  );
}

/** Apply one feed frame (or buffer it while a load is running). */
export function applyFrame(cursor: string, item: FeedItem): void {
  if (buffering) {
    buffer.push({ cursor, item });
    return;
  }
  const d = makeDraft(useStore.getState());
  const emits: TransitionEmit[] = [];
  ingest(d, { cursor, item }, () => false, emits);
  commit(d);
  emitAll(emits);
}

/**
 * Merge step 4: install the loaded snapshot and replay the buffered frames in
 * one setState. `marks` is the buffer length when each task's page was sent.
 */
export function drain(
  loaded: Partial<ReturnType<typeof useStore.getState>> & { tasks: Map<TaskKey, TaskSummary> },
  marks: Map<TaskKey, number>,
): void {
  const frames = buffer;
  buffer = [];
  buffering = false;
  const base = { ...useStore.getState(), ...loaded };
  const d = makeDraft(base);
  const emits: TransitionEmit[] = [];
  frames.forEach((f, i) => {
    ingest(d, f, (key) => i < (marks.get(key) ?? 0), emits);
  });
  useStore.setState({
    ...loaded,
    tasks: d.tasks,
    stateSince: d.stateSince,
    events: d.events.slice(0, EVENT_CAP),
    lastEventAt: d.lastEventAt,
    lastActor: d.lastActor,
    cursor: d.cursor,
  });
  emitAll(emits);
}

function pickSummary(d: TaskDetail): TaskSummary {
  const copy: Partial<TaskDetail> = { ...d };
  delete copy.task;
  delete copy.findings;
  delete copy.notes;
  delete copy.children;
  return copy as TaskSummary;
}
