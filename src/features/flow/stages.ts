import { taskKey, type TaskSummary, type WorkflowGraph } from '../../api/types';
import { startState } from '../../lib';
import { assessment, enteredAt, guidance } from '../queue/attention';

export type Stage = {
  name: string;
  group?: string;
  start: boolean;
  final: boolean;
  tasks: TaskSummary[];
};

export const PAGE_SIZE = 10;
export const PREVIEW = 5;

// A narrow band between entering and leaving the roomy layout prevents
// scrollbars and small splitter movements from repeatedly changing detail.
export function roomy(previous: boolean, width: number, height: number) {
  if (!width || !height) return previous;
  return previous ? width >= 480 && height >= 260 : width >= 560 && height >= 320;
}

export function stages(graph: WorkflowGraph | null, tasks: TaskSummary[]): Stage[] {
  const initial = graph && startState(graph);
  const rows = new Map<string, Stage>();
  const groups = new Map<string, string>();
  if (Array.isArray(graph?.groups))
    for (const group of graph.groups) {
      if (typeof group?.name !== 'string' || !group.name.trim() || !Array.isArray(group.states))
        continue;
      for (const state of group.states)
        if (!groups.has(state)) groups.set(state, group.name.trim());
    }
  for (const state of graph?.states ?? []) {
    const group = (typeof state.group === 'string' && state.group.trim()) || groups.get(state.name);
    rows.set(state.name, {
      name: state.name,
      group,
      final: state.final,
      start: initial === state.name,
      tasks: [],
    });
  }
  // An older definition may omit a current state. Preserve its work.
  for (const task of tasks) {
    if (!rows.has(task.state))
      rows.set(task.state, { name: task.state, start: false, final: false, tasks: [] });
    rows.get(task.state)!.tasks.push(task);
  }
  return [...rows.values()];
}

export function matching(stages: Stage[], query: string, now: number) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  const matches = (value: string) => terms.every((term) => value.toLowerCase().includes(term));
  return stages.flatMap((stage) => {
    const context = [stage.name, stage.group].join(' ');
    if (matches(context)) return [stage];
    const tasks = stage.tasks.filter((t) => {
      const a = assessment(t);
      const g = guidance(t, now);
      return matches(
        [
          context,
          t.id,
          t.short,
          t.slug,
          t.title,
          t.repo,
          t.external,
          ...t.developers,
          a?.waitingOn,
          a?.next,
          a?.reason,
          t.openBlocking ? 'blocking finding' : '',
          g?.action,
          ...(g?.blockers.flatMap((b) => ['blocked', b.reason, b.next]) ?? []),
        ].join(' '),
      );
    });
    return tasks.length ? [{ ...stage, tasks }] : [];
  });
}

export function oldest(tasks: TaskSummary[], now: Date) {
  let first = Infinity;
  for (const t of tasks) {
    const entry = enteredAt(t, now);
    if (entry) first = Math.min(first, Date.parse(entry));
  }
  return first === Infinity ? null : (now.getTime() - first) / 1000;
}

export const keyOf = (t: TaskSummary) => taskKey(t.repo, t.id);
