export interface Workflow {
  name: string;
  version: number;
  initial: string | null;
  basis: 'declared' | 'observed';
  states: readonly { name: string; final: boolean }[];
  edges: readonly { from: string; to: string }[];
  groups?: readonly { name: string; states: readonly string[] }[];
}

export interface Ring {
  key: string;
  label: string;
  states: string[];
  kind: 'initial' | 'stage' | 'final';
}

export interface Rings {
  rings: Ring[];
  offPath: string[];
  observed: boolean;
}

// Code point order, so every browser gives the same result.
function byName(a: string, b: string): number {
  const left = Array.from(a, (c) => c.codePointAt(0)!);
  const right = Array.from(b, (c) => c.codePointAt(0)!);
  const differs = left.findIndex((point, i) => point !== right[i]);
  if (differs === -1) return left.length - right.length;
  return differs < right.length ? left[differs] - right[differs] : 1;
}

// Compares two routes name by name from the start.
function byRoute(a: string[], b: string[]): number {
  for (let i = 0; i < a.length && i < b.length; i++) {
    const order = byName(a[i], b[i]);
    if (order !== 0) return order;
  }
  return a.length - b.length;
}

const better = (a: string[], b: string[] | undefined) =>
  !b || a.length > b.length || (a.length === b.length && byRoute(a, b) < 0);

function startState(workflow: Workflow, names: string[], next: Map<string, string[]>): string {
  if (workflow.initial !== null && next.has(workflow.initial)) return workflow.initial;
  // `next` holds plain edges only; a wildcard source still enters its target.
  const entered = new Set([...next.values()].flat());
  for (const { from, to } of workflow.edges) if (from === '*') entered.add(to);
  return names.find((name) => !entered.has(name) && next.get(name)!.length > 0) ?? names[0];
}

export function mainPath(workflow: Workflow): string[] {
  const names = [...new Set(workflow.states.map((s) => s.name))].sort(byName);
  if (names.length === 0) return [];
  const next = new Map<string, string[]>(names.map((name) => [name, []]));
  for (const { from, to } of workflow.edges) {
    // Wildcard sources and targets such as "$previous" are not listed states.
    if (from !== to && next.has(to)) next.get(from)?.push(to);
  }
  const finals = new Set(workflow.states.filter((s) => s.final).map((s) => s.name));

  // Longest routes are built as the depth-first walk unwinds. A successor still on the walk's
  // stack is a back edge. One longest route per state is enough, so routes are not enumerated.
  const open = new Set<string>();
  const done = new Map<string, { toFinal?: string[]; any: string[] }>();
  const visit = (state: string) => {
    open.add(state);
    let toFinal = finals.has(state) ? [state] : undefined;
    let any = [state];
    for (const successor of next.get(state)!.sort(byName)) {
      if (!done.has(successor) && !open.has(successor)) visit(successor);
      const tail = done.get(successor);
      if (!tail) continue;
      if (tail.toFinal && better([state, ...tail.toFinal], toFinal)) {
        toFinal = [state, ...tail.toFinal];
      }
      if (better([state, ...tail.any], any)) any = [state, ...tail.any];
    }
    open.delete(state);
    done.set(state, { toFinal, any });
  };
  const start = startState(workflow, names, next);
  visit(start);
  const { toFinal, any } = done.get(start)!;
  return toFinal ?? any;
}

export function deriveRings(workflow: Workflow): Rings {
  const path = mainPath(workflow);
  const names = [...new Set(workflow.states.map((s) => s.name))].sort(byName);
  const finals = new Set(workflow.states.filter((s) => s.final).map((s) => s.name));

  // A state listed in two groups goes to the first group by name.
  const groupOf = new Map<string, string>();
  for (const group of [...(workflow.groups ?? [])].sort((a, b) => byName(a.name, b.name))) {
    for (const state of group.states) {
      if (!groupOf.has(state) && !finals.has(state)) groupOf.set(state, group.name);
    }
  }

  // Walking the main path places each ring at its earliest main-path state.
  const rings: Ring[] = [];
  for (const state of path) {
    if (finals.has(state)) continue;
    const group = groupOf.get(state);
    const key = group === undefined ? `state:${state}` : `group:${group}`;
    if (rings.some((ring) => ring.key === key)) continue;
    const states = group === undefined ? [state] : names.filter((n) => groupOf.get(n) === group);
    const kind = states.includes(path[0]) ? 'initial' : 'stage';
    rings.push({ key, label: group ?? state, states, kind });
  }

  const last = names.filter((name) => finals.has(name));
  if (last.length > 0) {
    const label = last.length === 1 ? last[0] : 'Finished';
    rings.push({ key: 'final', label, states: last, kind: 'final' });
  }

  const placed = new Set(rings.flatMap((ring) => ring.states));
  return {
    rings,
    offPath: names.filter((name) => !placed.has(name)),
    observed: workflow.basis === 'observed',
  };
}
