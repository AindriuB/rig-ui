import type { WorkflowGraph } from '../types';

export const workflowsFixture: WorkflowGraph[] = [
  {
    name: 'default',
    version: 1,
    states: [
      { name: 'planned', final: false, count: 4 },
      { name: 'implementing', final: false, count: 5 },
      { name: 'reviewed', final: false, count: 4 },
      { name: 'verified', final: false, count: 3 },
      { name: 'merged', final: true, count: 4 },
    ],
    edges: [
      { from: 'planned', to: 'implementing', count: 20 },
      { from: 'implementing', to: 'reviewed', count: 18 },
      { from: 'reviewed', to: 'verified', count: 14 },
      { from: 'reviewed', to: 'implementing', count: 4 },
      { from: 'verified', to: 'merged', count: 12 },
      { from: 'verified', to: 'implementing', count: 2 },
    ],
  },
];
