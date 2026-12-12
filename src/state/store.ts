import { create } from 'zustand';
import type {
  Developer,
  FeedItem,
  FlowStates,
  Repo,
  RigEvent,
  TaskKey,
  TaskSummary,
  Team,
  WorkflowGraph,
} from '../api/types';
import { resolveEdge } from '../lib/workflow';
import { edgeId, taskGraph, workflowLabel } from './workflows';
import type { Focus, Landing } from './focus';
import { closeStream, openStream, resetStreamState } from './stream';

export const EVENT_CAP = 500;

export interface StoredEvent {
  cursor: string;
  item: FeedItem;
  event: RigEvent;
}

export interface Filters {
  team?: string;
  repos: string[];
  developers: string[];
  states: string[];
  from?: string;
  to?: string;
}

export type Selection =
  | { kind: 'none' }
  | { kind: 'state'; workflow: string; state: string }
  | { kind: 'task'; key: TaskKey };

export type PortalTab = 'flow' | 'metrics' | 'run' | 'tasks' | 'reports';
export type FlowMode = 'combined' | 'byDeveloper';
export type EventsTab = 'events' | 'audit' | 'findings';
export type StreamStatus = 'connecting' | 'live' | 'paused' | 'down';

export interface MetricsQuery {
  from: string;
  to: string;
  groupBy?: string;
  bucket?: string;
  preset?: number;
}

export interface TransitionEmit {
  key: TaskKey;
  workflow: string;
  from: string;
  to: string;
  developer: string;
  at: string;
  cursor: string;
  seq: number;
  eventId: string;
}

export const queueModes = [
  'blocking',
  'all',
  'attention',
  'mine',
  'blocked',
  'reviews',
  'unknown',
] as const;
export type QueueMode = (typeof queueModes)[number];
export const isQueueMode = (value: unknown): value is QueueMode =>
  queueModes.some((m) => m === value);

export interface AppState {
  groupSteps?: boolean;
  /** Shared exact workflow label for the queue and dashboard. */
  queueWorkflow?: string;
  overviewQueue?: string;
  queueMode?: QueueMode;
  tasksLoadedAt: number;
  tasksTruncated: boolean;
  tasksNext?: string;
  // data
  tasks: Map<TaskKey, TaskSummary>;
  stateSince: Map<TaskKey, string>;
  developers: Developer[];
  teams: Team[];
  repos: Repo[];
  workflows: WorkflowGraph[] | 'unavailable';
  liveEdgeCounts: Map<WorkflowGraph, Map<string, number>>;
  stateAges: FlowStates;
  events: StoredEvent[];
  lastEventAt: Map<string, string>;
  lastActor: Map<TaskKey, string>;
  user: { subject: string; name: string } | null;
  serverInfo: { uiVersion: string | null; hqVersion: string | null };
  loadState: 'loading' | 'ready' | 'error';
  loadError: string | null;
  // stream
  streamStatus: StreamStatus;
  cursor: string | null;
  paused: boolean;
  setPaused: (paused: boolean) => void;
  // view
  filters: Filters;
  setFilters: (partial: Partial<Filters>) => void;
  toggleRepo: (repo: string) => void;
  toggleDeveloper: (developer: string) => void;
  clearFilters: () => void;
  selection: Selection;
  setSelection: (s: Selection) => void;
  focus: Focus;
  setFocus: (f: Focus) => void;
  landing: Landing | null;
  land: (eventId: string) => void;
  portalTab: PortalTab;
  setPortalTab: (t: PortalTab) => void;
  runTask: TaskKey | null;
  setRunTask: (k: TaskKey | null) => void;
  flowMode: FlowMode;
  setFlowMode: (m: FlowMode) => void;

  metricsQuery: MetricsQuery;
  setMetricsQuery: (q: MetricsQuery) => void;
  eventsTab: EventsTab;
  setEventsTab: (t: EventsTab) => void;
  openRun: (key: TaskKey) => void;
}

const emptyFilters = (): Filters => ({
  repos: [],
  developers: [],
  states: [],
});

const toggle = (list: string[], v: string) =>
  list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

const defaultMetricsQuery = (): MetricsQuery => {
  const to = new Date();
  return {
    from: new Date(to.getTime() - 30 * 86_400_000).toISOString(),
    to: to.toISOString(),
    preset: 30,
  };
};

const initialData = () => ({
  tasksLoadedAt: 0,
  tasksTruncated: false,
  tasksNext: undefined,
  tasks: new Map<TaskKey, TaskSummary>(),
  stateSince: new Map<TaskKey, string>(),
  developers: [] as Developer[],
  teams: [] as Team[],
  repos: [] as Repo[],
  liveEdgeCounts: new Map<WorkflowGraph, Map<string, number>>(),
  workflows: 'unavailable' as WorkflowGraph[] | 'unavailable',
  stateAges: { generatedAt: '', states: [] } as FlowStates,
  events: [] as StoredEvent[],
  lastEventAt: new Map<string, string>(),
  lastActor: new Map<TaskKey, string>(),
  user: null as AppState['user'],
  serverInfo: { uiVersion: null, hqVersion: null } as AppState['serverInfo'],
  loadState: 'loading' as AppState['loadState'],
  loadError: null as string | null,
  streamStatus: 'connecting' as StreamStatus,
  cursor: null as string | null,
  paused: false,
});

const initialView = () => ({
  queueWorkflow: undefined,
  overviewQueue: undefined,
  groupSteps: undefined,
  queueMode: undefined,
  filters: emptyFilters(),
  selection: { kind: 'none' } as Selection,
  focus: { kind: 'none' } as Focus,
  landing: null as Landing | null,
  portalTab: 'flow' as PortalTab,
  runTask: null as TaskKey | null,
  flowMode: 'combined' as FlowMode,

  metricsQuery: defaultMetricsQuery(),
  eventsTab: 'events' as EventsTab,
});

// A selection from a different workflow cannot describe the newly scoped view.
export function workflowScope(state: AppState, queueWorkflow?: string) {
  // The global palette can open a task without changing the current scope.
  const { selection, tasks } = state;
  if (state.queueWorkflow === queueWorkflow) {
    if (!queueWorkflow || selection.kind === 'none') return { queueWorkflow };
    if (selection.kind === 'state' && selection.workflow === queueWorkflow)
      return { queueWorkflow };
    if (selection.kind === 'task') {
      const task = tasks.get(selection.key);
      if (task && workflowLabel(task.workflow) === queueWorkflow) return { queueWorkflow };
    }
  }
  return { queueWorkflow, selection: { kind: 'none' } as const, focus: { kind: 'none' } as const };
}

export const useStore = create<AppState>()((set) => ({
  ...initialData(),
  ...initialView(),
  setPaused: (paused) => {
    if (paused) {
      closeStream();
      set({ paused: true, streamStatus: 'paused' });
    } else {
      set({ paused: false, streamStatus: 'connecting' });
      openStream();
    }
  },
  setFilters: (partial) => set((s) => ({ filters: { ...s.filters, ...partial } })),
  toggleRepo: (repo) =>
    set((s) => ({
      filters: { ...s.filters, repos: toggle(s.filters.repos, repo) },
    })),
  toggleDeveloper: (d) =>
    set((s) => ({
      filters: { ...s.filters, developers: toggle(s.filters.developers, d) },
    })),
  clearFilters: () => set((s) => ({ filters: emptyFilters(), ...workflowScope(s) })),
  setSelection: (selection) => set({ selection }),
  setFocus: (focus) => set({ focus }),
  land: (eventId) => set({ landing: { eventId, at: Date.now() } }),
  setPortalTab: (portalTab) => set({ portalTab }),
  setRunTask: (runTask) => set({ runTask }),
  setFlowMode: (flowMode) => set({ flowMode }),

  setMetricsQuery: (metricsQuery) => set({ metricsQuery }),
  setEventsTab: (eventsTab) => set({ eventsTab }),
  openRun: (key) => {
    set({ runTask: key, selection: { kind: 'task', key }, portalTab: 'run' });
  },
}));

/** Test helper: back to a pristine store. */
export function resetStore(): void {
  resetStreamState();
  useStore.setState({ ...initialData(), ...initialView() });
}

type Listener = (t: TransitionEmit) => void;
const listeners = new Set<Listener>();

export const transitions$ = {
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};

export function emitTransition(t: TransitionEmit): void {
  // The stream has deduplicated and applied this transition. Count it once
  // per graph snapshot, regardless of which maps are currently mounted.
  const { tasks, workflows, liveEdgeCounts } = useStore.getState();
  const task = tasks.get(t.key);
  if (workflows !== 'unavailable' && task?.workflow.name === t.workflow) {
    const graph = taskGraph(workflows, task.workflow);
    const edge = graph && resolveEdge(graph, t.from, t.to);
    if (graph && edge) {
      const counts = new Map(liveEdgeCounts.get(graph));
      const id = edgeId(edge.from, edge.to);
      counts.set(id, (counts.get(id) ?? 0) + 1);
      useStore.setState({ liveEdgeCounts: new Map(liveEdgeCounts).set(graph, counts) });
    }
  }
  for (const fn of [...listeners]) fn(t);
}
