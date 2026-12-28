import type { TaskSummary, WorkflowGraph, WorkflowRef } from '../api/types';

type Identity = Pick<WorkflowGraph, 'name' | 'version'>;
export function workflowLabel(w: Identity) {
  // HQ uses null on graphs and zero on task summaries for unversioned work.
  return w.name + ' v' + (w.version ?? 0);
}
export function sameWorkflow(a: Identity, b: Identity) {
  return a.name === b.name && (a.version ?? 0) === (b.version ?? 0);
}

// Older HQ responses can contain one history for several versions of a name.
// Never reuse that history for an individual version. Keep its tasks reachable.
export function workflowChoices(
  graphs: WorkflowGraph[],
  tasks: Iterable<TaskSummary>,
  truncated = false,
) {
  const choices = new Map<string, WorkflowGraph | null>();
  const missing = new Set<string>();
  // A second version may be outside the loaded page range.
  for (const g of graphs) choices.set(workflowLabel(g), truncated ? null : g);
  for (const t of tasks) {
    const label = workflowLabel(t.workflow);
    if (!choices.has(label)) {
      choices.set(label, null);
      missing.add(t.workflow.name);
    }
  }
  // A repeated name proves HQ counts per version, so each graph is safe to show.
  if (new Set(graphs.map((g) => g.name)).size === graphs.length)
    for (const g of graphs) if (missing.has(g.name)) choices.set(workflowLabel(g), null);
  return choices;
}

export function graphFor(graphs: WorkflowGraph[], label?: string) {
  if (!label) return graphs[0];
  return graphs.find((g) => workflowLabel(g) === label);
}

export function taskGraph(graphs: WorkflowGraph[], ref: WorkflowRef) {
  return graphs.find((g) => sameWorkflow(g, ref));
}

export const edgeId = (from: string, to: string): string => `${from}->${to}`;
