import type { WorkflowGraph } from '../api/types';

interface Walk {
  order: string[];
  back: Set<string>;
}

const edgeId = (from: string, to: string) => `${from}\u0000${to}`;

/**
 * The one start rule. `graph.initial` when it names a state; else, in order:
 * the first root by name (no incoming edge, a `*` edge's target counts as
 * having one) with a plain edge out to another state; `planned`, if it is a
 * state; the first root; the first state.
 */
export function startState(graph: WorkflowGraph): string | undefined {
  const names = graph.states.map((s) => s.name);
  if (graph.initial !== undefined && names.includes(graph.initial)) return graph.initial;
  const incoming = new Set(graph.edges.map((e) => e.to));
  const roots = names.filter((n) => !incoming.has(n)).sort();
  const live = roots.find((n) => graph.edges.some((e) => e.from === n && e.to !== n));
  if (live !== undefined) return live;
  if (names.includes('planned')) return 'planned';
  return roots[0] ?? names[0];
}

/** Expand wildcard routes for display while preserving the original edge and its shared count. */
export function outgoingRoutes(graph: WorkflowGraph) {
  type Edge = WorkflowGraph['edges'][number];
  const routes = new Map(graph.states.map(({ name }) => [name, new Map<string, Edge>()]));
  for (const edge of graph.edges) {
    if (edge.from !== '*') routes.get(edge.from)?.set(edge.to, edge);
  }
  for (const edge of graph.edges) {
    if (edge.from !== '*') continue;
    for (const { name, final } of graph.states) {
      const targets = routes.get(name)!;
      if (!final && name !== edge.to && !targets.has(edge.to)) targets.set(edge.to, edge);
    }
  }
  return routes;
}

/** The explicit (from, to) edge, else the `*` edge to `to`, else null. */
export function resolveEdge(
  graph: WorkflowGraph,
  from: string,
  to: string,
): WorkflowGraph['edges'][number] | null {
  return (
    graph.edges.find((e) => e.from === from && e.to === to) ??
    graph.edges.find((e) => e.from === '*' && e.to === to) ??
    null
  );
}

function walk(graph: WorkflowGraph): Walk {
  const names = graph.states.map((s) => s.name);
  const start = startState(graph);

  const succ = new Map<string, { to: string; count: number }[]>();
  for (const e of graph.edges) {
    if (e.from === '*') continue;
    const list = succ.get(e.from) ?? [];
    list.push({ to: e.to, count: e.count });
    succ.set(e.from, list);
  }
  for (const list of succ.values()) {
    list.sort((a, b) => b.count - a.count || a.to.localeCompare(b.to));
  }

  const visited = new Set<string>();
  const stack = new Set<string>();
  const pre: string[] = [];
  const back = new Set<string>();

  const visit = (u: string, record: boolean) => {
    visited.add(u);
    if (record) pre.push(u);
    stack.add(u);
    for (const { to } of succ.get(u) ?? []) {
      if (stack.has(to)) back.add(edgeId(u, to));
      else if (!visited.has(to)) visit(to, record);
    }
    stack.delete(u);
  };

  if (start !== undefined) visit(start, true);
  const reached = new Set(pre);
  // Edges out of unreachable states still get their back edges classified.
  for (const n of names) if (!visited.has(n)) visit(n, false);

  const final = new Set(graph.states.filter((s) => s.final).map((s) => s.name));
  const order = [
    ...pre.filter((n) => !final.has(n)),
    ...pre.filter((n) => final.has(n)),
    ...names.filter((n) => !reached.has(n)),
  ];
  return { order, back };
}

export function orderStates(graph: WorkflowGraph): string[] {
  return walk(graph).order;
}

export function isFixLoop(graph: WorkflowGraph, from: string, to: string): boolean {
  return from === to || (from !== '*' && walk(graph).back.has(edgeId(from, to)));
}
