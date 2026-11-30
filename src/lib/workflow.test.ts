import { describe, expect, it } from 'vitest';
import { workflowsFixture } from '../api/fixtures/workflows';
import type { WorkflowGraph } from '../api/types';
import { isFixLoop, orderStates } from './workflow';

const g = workflowsFixture[0]!;

describe('orderStates', () => {
  it('orders the fixture workflow', () => {
    expect(orderStates(g)).toEqual(['planned', 'implementing', 'reviewed', 'verified', 'merged']);
  });
  it('handles a self-loop and an unreachable state', () => {
    const graph: WorkflowGraph = {
      name: 'x',
      version: null,
      states: [
        { name: 'orphan', final: false, count: 0 },
        { name: 'done', final: true, count: 0 },
        { name: 'a', final: false, count: 0 },
        { name: 'b', final: false, count: 0 },
      ],
      edges: [
        { from: 'a', to: 'a', count: 1 },
        { from: 'a', to: 'done', count: 1 },
        { from: 'a', to: 'b', count: 5 },
        { from: 'orphan', to: 'a', count: 1 },
      ],
    };
    // roots: orphan (no incoming) -> start there; a is reached via orphan.
    expect(orderStates(graph)).toEqual(['orphan', 'a', 'b', 'done']);
    expect(isFixLoop(graph, 'a', 'a')).toBe(true);
    expect(isFixLoop(graph, 'a', 'b')).toBe(false);
  });
  it('lists states unreachable from the start last', () => {
    const graph: WorkflowGraph = {
      name: 'x',
      version: 1,
      states: [
        { name: 'u', final: false, count: 0 },
        { name: 'planned', final: false, count: 0 },
        { name: 'a', final: false, count: 0 },
        { name: 'z', final: false, count: 0 },
      ],
      edges: [
        { from: 'planned', to: 'a', count: 1 },
        { from: 'a', to: 'planned', count: 1 },
        { from: 'u', to: 'z', count: 1 },
        { from: 'z', to: 'u', count: 1 },
      ],
    };
    // No state lacks an incoming edge: start at planned. u/z unreachable.
    expect(orderStates(graph)).toEqual(['planned', 'a', 'u', 'z']);
  });
});

describe('isFixLoop', () => {
  it('is true exactly for the back edges', () => {
    const loops = g.edges.filter((e) => isFixLoop(g, e.from, e.to)).map((e) => `${e.from}→${e.to}`);
    expect(loops.sort()).toEqual(['reviewed→implementing', 'verified→implementing']);
  });
});
