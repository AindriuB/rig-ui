import { describe, expect, it } from 'vitest';
import { workflowsFixture } from '../api/fixtures/workflows';
import type { WorkflowGraph } from '../api/types';
import { busLayout, toBusInput } from '../features/flow/bus';
import { isFixLoop, orderStates, resolveEdge, startState } from './workflow';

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

const mk = (
  states: [string, boolean?][],
  edges: [string, string][],
  initial?: string,
): WorkflowGraph => ({
  name: 'x',
  version: null,
  ...(initial !== undefined ? { initial } : {}),
  states: states.map(([name, final]) => ({ name, final: final ?? false, count: 0 })),
  edges: edges.map(([from, to]) => ({ from, to, count: 1 })),
});

describe('startState', () => {
  it('uses initial when it names a state, else the derived rule', () => {
    const edges: [string, string][] = [
      ['a', 'b'],
      ['b', 'c'],
    ];
    const st: [string, boolean?][] = [['a'], ['b'], ['c']];
    expect(startState(mk(st, edges, 'b'))).toBe('b');
    expect(startState(mk(st, edges, 'nope'))).toBe('a');
    expect(startState(mk(st, edges))).toBe('a');
  });
  it('skips a root with no plain edge out, then planned, then first root, then first state', () => {
    const st: [string, boolean?][] = [['aaa'], ['planned'], ['b']];
    expect(startState(mk(st, [['aaa', 'aaa']]))).toBe('planned');
    expect(startState(mk([['z'], ['y']], [['z', 'z']]))).toBe('y');
    expect(
      startState(
        mk(
          [['z'], ['y']],
          [
            ['z', 'y'],
            ['y', 'z'],
          ],
        ),
      ),
    ).toBe('z');
    expect(startState(mk([], []))).toBeUndefined();
  });
  it('counts a * edge target as having an incoming edge', () => {
    const g = mk(
      [['a'], ['stopped'], ['b']],
      [
        ['a', 'b'],
        ['*', 'stopped'],
      ],
    );
    expect(startState(g)).toBe('a');
    expect(
      startState(
        mk(
          [['stopped'], ['m'], ['n']],
          [
            ['*', 'stopped'],
            ['m', 'n'],
          ],
        ),
      ),
    ).toBe('m');
  });
});

describe('resolveEdge', () => {
  const g = mk(
    [['a'], ['b'], ['c']],
    [
      ['*', 'b'],
      ['a', 'b'],
    ],
  );
  it('prefers the explicit edge, falls back to the * edge, else null', () => {
    expect(resolveEdge(g, 'a', 'b')).toMatchObject({ from: 'a', to: 'b' });
    expect(resolveEdge(g, 'c', 'b')).toMatchObject({ from: '*', to: 'b' });
    expect(resolveEdge(g, 'a', 'c')).toBeNull();
  });
});

describe('declared graphs', () => {
  const declared = mk(
    [['intake'], ['planned'], ['implementing'], ['reviewed'], ['stopped'], ['merged', true]],
    [
      ['*', 'stopped'],
      ['implementing', 'reviewed'],
      ['intake', 'planned'],
      ['planned', 'implementing'],
      ['planned', 'intake'],
      ['reviewed', 'implementing'],
      ['reviewed', 'merged'],
    ],
    'planned',
  );
  const noInitial = { ...declared, initial: undefined } as WorkflowGraph;
  delete noInitial.initial;
  it('isFixLoop is false for * edges and orderStates never holds *', () => {
    for (const g of [declared, noInitial]) {
      for (const s of g.states) expect(isFixLoop(g, '*', s.name)).toBe(false);
      expect(orderStates(g)).not.toContain('*');
    }
  });
  it('start row, order head and rework agree with startState', () => {
    for (const g of [declared, noInitial, workflowsFixture[0]!]) {
      const l = busLayout(toBusInput(g));
      const start = startState(g)!;
      expect(l.rows.filter((r) => r.start).map((r) => r.state)).toEqual([start]);
      expect(orderStates(g)[0]).toBe(start);
      for (const s of l.spine) expect(s.rework).toBe(isFixLoop(g, s.from, s.to));
      for (const b of l.buses)
        for (const t of b.taps) expect(t.rework).toBe(isFixLoop(g, t.from, b.to));
    }
  });
  it('honours initial over the derived root', () => {
    expect(toBusInput(declared).initial).toBe('planned');
    expect('initial' in toBusInput(noInitial)).toBe(false);
    expect('initial' in toBusInput({ ...declared, initial: 'nope' })).toBe(false);
  });
});
