import type { Page } from '@playwright/test';
import type { WorkflowGraph } from '../../src/api/types';

const st = (name: string, final = false) => ({ name, final, count: 1 });

/** kit-loop as rig-hq serves it: observed edges only, no `initial`, states sorted by name. */
export const kitLoopWorkflow: WorkflowGraph = {
  name: 'kit-loop',
  version: null,
  states: [
    st('changes'),
    st('ci_green'),
    st('implementing'),
    st('intake'),
    st('merged', true),
    st('planned'),
    st('pr_open'),
    st('ready'),
    st('resumed'),
    st('reviewed'),
    st('stopped'),
    st('verified'),
  ],
  edges: [
    { from: 'intake', to: 'planned', count: 12 },
    { from: 'planned', to: 'intake', count: 2 },
    { from: 'planned', to: 'implementing', count: 20 },
    { from: 'implementing', to: 'reviewed', count: 18 },
    { from: 'implementing', to: 'stopped', count: 1 },
    { from: 'reviewed', to: 'verified', count: 14 },
    { from: 'reviewed', to: 'changes', count: 4 },
    { from: 'verified', to: 'pr_open', count: 8 },
    { from: 'verified', to: 'merged', count: 3 },
    { from: 'verified', to: 'changes', count: 1 },
    { from: 'pr_open', to: 'ci_green', count: 7 },
    { from: 'pr_open', to: 'merged', count: 1 },
    { from: 'ci_green', to: 'ready', count: 6 },
    { from: 'ci_green', to: 'merged', count: 1 },
    { from: 'ready', to: 'merged', count: 5 },
    { from: 'ready', to: 'changes', count: 1 },
    { from: 'changes', to: 'implementing', count: 5 },
    { from: 'stopped', to: 'resumed', count: 1 },
    { from: 'resumed', to: 'implementing', count: 1 },
  ],
};

/**
 * kit-loop as rig-hq serves it with a definition: `initial`, `implementing -> stopped`
 * folded into a `*` edge, a declared edge nobody has taken and a state nobody has reached.
 * Edges sort by from then to in byte order, so `*` comes first.
 */
export const kitLoopDeclaredWorkflow: WorkflowGraph = {
  ...kitLoopWorkflow,
  initial: 'planned',
  states: [...kitLoopWorkflow.states, { name: 'parked', final: false, count: 0 }].sort((a, b) =>
    a.name < b.name ? -1 : 1,
  ),
  edges: [
    ...kitLoopWorkflow.edges.filter((e) => !(e.from === 'implementing' && e.to === 'stopped')),
    { from: '*', to: 'stopped', count: 1 },
    { from: 'implementing', to: 'changes', count: 0 },
  ].sort((a, b) => (a.from === b.from ? (a.to < b.to ? -1 : 1) : a.from < b.from ? -1 : 1)),
};

/** An n-state linear workflow: s00 -> s01 -> ... */
export function chainWorkflow(n: number): WorkflowGraph {
  const names = Array.from({ length: n }, (_, i) => `s${String(i).padStart(2, '0')}`);
  return {
    name: `chain-${n}`,
    version: null,
    states: names.map((name, i) => st(name, i === n - 1)),
    edges: names.slice(1).map((to, i) => ({ from: names[i]!, to, count: 1 })),
  };
}

/** Serve `items` for the workflows list, then reload so the page fetches them. */
export async function routeWorkflows(page: Page, items: WorkflowGraph[]): Promise<void> {
  await page.route('**/workflows*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items }),
    }),
  );
  await page.reload();
}
