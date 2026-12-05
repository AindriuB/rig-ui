import { useMemo } from 'react';
import type { TaskKey, TaskSummary, WorkflowGraph } from '../api/types';
import { taskKey } from '../api/types';
import { isFixLoop, resolveEdge } from '../lib/workflow';
import type { AppState, StoredEvent } from './store';
import { useStore } from './store';

export type Focus =
  | { kind: 'none' }
  | { kind: 'state'; state: string }
  | { kind: 'edge'; from: string; to: string }
  | { kind: 'bus'; to: string; from: string[] }
  | { kind: 'wildcard'; to: string; from: string[] }
  | { kind: 'developer'; subject: string }
  | { kind: 'repo'; key: string }
  | { kind: 'team'; name: string }
  | { kind: 'task'; key: TaskKey }
  | { kind: 'event'; eventId: string }
  | { kind: 'kpi'; kpi: 'in-progress' | 'fix-loop' };

export interface Landing {
  eventId: string;
  at: number;
}

export interface Lit {
  active: boolean;
  primary: string | null;
  states: Set<string>;
  edges: Set<string>;
  tasks: Set<TaskKey>;
  developers: Set<string>;
  repos: Set<string>;
  events: Set<string>;
  counts: Map<string, number> | null;
  avatars: boolean;
}

export const edgeId = (from: string, to: string): string => `${from}->${to}`;

const emptyLit = (active: boolean): Lit => ({
  active,
  primary: null,
  states: new Set(),
  edges: new Set(),
  tasks: new Set(),
  developers: new Set(),
  repos: new Set(),
  events: new Set(),
  counts: null,
  avatars: false,
});

interface Ev {
  id: string;
  seq: number;
  repo: string;
  key: TaskKey | null;
  developer: string;
  from: string | null;
  to: string | null;
}

function toEv(e: StoredEvent): Ev {
  const { item, event } = e;
  const t = event.kind === 'transition' ? event.data : null;
  return {
    id: event.id,
    seq: event.seq,
    repo: item.repo,
    key: item.task ? taskKey(item.repo, item.task) : null,
    developer: item.developer,
    from: t ? t.from : null,
    to: t ? t.to : null,
  };
}

export function selectLit(state: AppState, graph: WorkflowGraph | null): Lit {
  const f = state.focus;
  const r = emptyLit(f.kind !== 'none');
  if (!r.active) return r;

  const wf = graph?.name ?? null;
  const tasks: TaskSummary[] = [...state.tasks.values()].filter(
    (t) => wf === null || t.workflow.name === wf,
  );
  const taskByKey = new Map(tasks.map((t) => [taskKey(t.repo, t.id), t]));
  const finals = new Set(graph?.states.filter((s) => s.final).map((s) => s.name) ?? []);
  const isFinal = (s: string) => finals.has(s);
  // A transition with no explicit edge resolves to the `*` edge to its target.
  const resolve = (from: string, to: string) =>
    graph === null ? { from, to } : resolveEdge(graph, from, to);
  const edgeExists = (from: string, to: string) => resolve(from, to) !== null;
  // Events of tasks in another workflow are out; events of unknown tasks stay.
  const allTasks = state.tasks;
  const events = state.events
    .map(toEv)
    .filter((e) => !(wf !== null && e.key && allTasks.has(e.key) && !taskByKey.has(e.key)));

  const addTasks = (ts: TaskSummary[]) => {
    for (const t of ts) {
      r.tasks.add(taskKey(t.repo, t.id));
      t.developers.forEach((d) => r.developers.add(d));
      r.repos.add(t.repo);
    }
  };
  const addEdge = (from: string, to: string) => {
    const e = resolve(from, to);
    if (e === null) return false;
    r.edges.add(edgeId(e.from, e.to));
    if (from !== '*') r.states.add(from);
    if (to !== '*') r.states.add(to);
    return true;
  };
  const evIds = (pred: (e: Ev) => boolean) => {
    for (const e of events) if (pred(e)) r.events.add(e.id);
  };
  const countBy = (pred: (t: TaskSummary) => boolean) => {
    r.counts = new Map((graph?.states ?? []).map((s) => [s.name, 0]));
    for (const t of tasks) {
      if (pred(t)) r.counts.set(t.state, (r.counts.get(t.state) ?? 0) + 1);
    }
  };
  const lightEventEdges = () => {
    for (const e of events) {
      if (!r.events.has(e.id) || e.from === null || e.to === null) continue;
      const edge = resolve(e.from, e.to);
      if (edge !== null) r.edges.add(edgeId(edge.from, edge.to));
    }
  };
  const touches = (s: string) => (e: Ev) => e.from === s || e.to === s;

  switch (f.kind) {
    case 'state': {
      r.primary = f.state;
      r.states.add(f.state);
      for (const e of graph?.edges ?? []) {
        if (e.from === f.state || e.to === f.state) addEdge(e.from, e.to);
      }
      addTasks(tasks.filter((t) => t.state === f.state));
      evIds(touches(f.state));
      break;
    }
    case 'edge': {
      addEdge(f.from, f.to);
      evIds((e) => {
        if (e.from === null || e.to === null) return false;
        const edge = resolve(e.from, e.to);
        return edge !== null && edge.from === f.from && edge.to === f.to;
      });
      for (const e of events) {
        if (!r.events.has(e.id)) continue;
        const t = e.key ? taskByKey.get(e.key) : undefined;
        if (t) r.tasks.add(taskKey(t.repo, t.id));
        r.developers.add(e.developer);
      }
      break;
    }
    case 'bus': {
      for (const from of f.from) addEdge(from, f.to);
      r.primary = f.to;
      evIds((e) => e.to === f.to);
      break;
    }
    case 'wildcard': {
      for (const from of f.from) addEdge(from, f.to);
      for (const s of graph?.states ?? []) if (!s.final) r.states.add(s.name);
      r.primary = f.to;
      evIds((e) => e.to === f.to && e.from !== null && f.from.includes(e.from));
      break;
    }
    case 'developer':
    case 'repo':
    case 'team': {
      let repos: string[] = [];
      let pred: (t: TaskSummary) => boolean;
      if (f.kind === 'developer') {
        pred = (t) => t.developers.includes(f.subject);
      } else {
        repos =
          f.kind === 'repo' ? [f.key] : (state.teams.find((t) => t.name === f.name)?.repos ?? []);
        pred = (t) => repos.includes(t.repo);
      }
      const ts = tasks.filter(pred);
      addTasks(ts);
      ts.forEach((t) => r.states.add(t.state));
      countBy(pred);
      if (f.kind === 'developer') {
        r.developers = new Set([f.subject]);
        r.avatars = true;
        evIds((e) => e.developer === f.subject);
      } else {
        repos.forEach((x) => r.repos.add(x));
        evIds((e) => repos.includes(e.repo));
      }
      lightEventEdges();
      break;
    }
    case 'task': {
      const t = taskByKey.get(f.key);
      if (!t) break;
      r.primary = t.state;
      r.states.add(t.state);
      const trail = events
        .filter((e) => e.key === f.key && e.from !== null && e.to !== null)
        .sort((a, b) => a.seq - b.seq);
      if (trail.length) for (const e of trail) addEdge(e.from!, e.to!);
      else if (t.previous) addEdge(t.previous, t.state);
      addTasks([t]);
      r.avatars = true;
      evIds((e) => e.key === f.key);
      break;
    }
    case 'event': {
      // The Events panel is not workflow-scoped: resolve from unfiltered events.
      const found = state.events.find((x) => x.event.id === f.eventId);
      if (!found) break;
      const e = toEv(found);
      r.events.add(e.id);
      const foreign = wf !== null && e.key !== null && allTasks.has(e.key) && !taskByKey.has(e.key);
      if (!foreign) {
        const inGraph = (n: string) => graph === null || graph.states.some((x) => x.name === n);
        if (e.from && inGraph(e.from)) r.states.add(e.from);
        if (e.to && inGraph(e.to)) {
          r.states.add(e.to);
          r.primary = e.to;
        }
        if (e.from !== null && e.to !== null) addEdge(e.from, e.to);
      }
      if (e.key) r.tasks.add(e.key);
      r.developers.add(e.developer);
      r.repos.add(e.repo);
      r.avatars = true;
      break;
    }
    case 'kpi': {
      if (f.kpi === 'fix-loop') {
        const g = graph;
        const loop = (from: string, to: string) => g !== null && isFixLoop(g, from, to);
        for (const e of graph?.edges ?? []) if (loop(e.from, e.to)) addEdge(e.from, e.to);
        const pred = (t: TaskSummary) => t.rounds > 1 && !isFinal(t.state);
        addTasks(tasks.filter(pred));
        countBy(pred);
        evIds(
          (e) => e.from !== null && e.to !== null && edgeExists(e.from, e.to) && loop(e.from, e.to),
        );
      } else {
        for (const s of graph?.states ?? []) if (!s.final) r.states.add(s.name);
        for (const e of graph?.edges ?? []) {
          if (!isFinal(e.to) && !isFixLoop(graph!, e.from, e.to)) r.edges.add(edgeId(e.from, e.to));
        }
        addTasks(tasks.filter((t) => !isFinal(t.state)));
      }
      break;
    }
  }
  return r;
}

/** Lit set for the current workflow (store `workflow`, else the first). */
export function useLit(): Lit {
  const focus = useStore((s) => s.focus);
  const tasks = useStore((s) => s.tasks);
  const events = useStore((s) => s.events);
  const teams = useStore((s) => s.teams);
  const workflows = useStore((s) => s.workflows);
  const selected = useStore((s) => s.workflow);
  return useMemo(() => {
    const graph =
      workflows === 'unavailable'
        ? null
        : (workflows.find((w) => w.name === selected) ?? workflows[0] ?? null);
    return selectLit(useStore.getState(), graph);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, tasks, events, teams, workflows, selected]);
}
