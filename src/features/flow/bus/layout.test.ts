import { describe, expect, it } from 'vitest';
import { workflowsFixture } from '../../../api/fixtures/workflows';
import { isFixLoop } from '../../../lib/workflow';
import type { WorkflowGraph } from '../../../api/types';
import { kitLoopEdgelessIntakeFixture, kitLoopFixture, kitLoopWildcardFixture } from './fixtures';
import { busLayout, edgeId, toBusInput, type BusInput } from './layout';

const KIT_ORDER = [
  'intake',
  'planned',
  'implementing',
  'reviewed',
  'verified',
  'pr_open',
  'ci_green',
  'ready',
  'merged',
  'changes',
  'stopped',
  'resumed',
];

const asGraph = (i: BusInput): WorkflowGraph => ({
  name: i.name,
  version: null,
  ...(i.initial !== undefined ? { initial: i.initial } : {}),
  states: i.states.map((s) => ({ name: s.name, final: s.final, count: 0 })),
  edges: i.edges,
});

const kit = busLayout(kitLoopFixture);
const wild = busLayout(kitLoopWildcardFixture);
const rowIdx = (l: typeof kit, s: string) => l.rows.findIndex((r) => r.state === s);

describe('busLayout', () => {
  it('AC1 orders rows for kit-loop and the default fixture', () => {
    expect(kit.rows.map((r) => r.state)).toEqual(KIT_ORDER);
    expect(kit.rows.filter((r) => r.start).map((r) => r.state)).toEqual(['planned']);
    const def = busLayout(toBusInput(workflowsFixture[0]!));
    expect(def.rows.map((r) => r.state)).toEqual([
      'planned',
      'implementing',
      'reviewed',
      'verified',
      'merged',
    ]);
    expect(def.rows[0]!.start).toBe(true);
    expect(def.rows.filter((r) => r.start)).toHaveLength(1);
  });

  it('AC2 puts adjacent edges on the spine and the rest on one bus per destination', () => {
    for (const l of [kit, wild]) {
      const input = l === kit ? kitLoopFixture : kitLoopWildcardFixture;
      const nonSelf = input.edges.filter((e) => e.from !== '*' && e.from !== e.to);
      const adjacent = nonSelf.filter((e) => Math.abs(rowIdx(l, e.from) - rowIdx(l, e.to)) === 1);
      expect(l.spine.map((s) => s.id).sort()).toEqual(
        adjacent.map((e) => edgeId(e.from, e.to)).sort(),
      );
      const tapped = l.buses.flatMap((b) => b.taps.map((t) => edgeId(t.from, b.to)));
      const others = nonSelf.filter((e) => !adjacent.includes(e)).map((e) => edgeId(e.from, e.to));
      expect(tapped.sort()).toEqual(others.sort());
      expect(new Set(l.buses.map((b) => b.id)).size).toBe(l.buses.length);
    }
  });

  it('AC3 a bus is left iff every source is below its destination', () => {
    for (const b of kit.buses) {
      const below = b.taps.every((t) => rowIdx(kit, t.from) > rowIdx(kit, b.to));
      expect(b.side === 'left').toBe(below);
    }
    expect(kit.buses.find((b) => b.to === 'implementing')!.side).toBe('left');
    expect(kit.buses.find((b) => b.to === 'merged')!.side).toBe('right');
  });

  it('AC4 numbers lanes by span ascending, lane 0 nearest the rows', () => {
    for (const side of ['left', 'right'] as const) {
      const bs = kit.buses.filter((b) => b.side === side).sort((a, b) => a.lane - b.lane);
      expect(bs.map((b) => b.lane)).toEqual(bs.map((_, i) => i));
      for (let i = 1; i < bs.length; i++) {
        expect(bs[i]!.y1 - bs[i]!.y0).toBeGreaterThanOrEqual(bs[i - 1]!.y1 - bs[i - 1]!.y0);
      }
      const xs = bs.map((b) => b.x);
      expect(xs).toEqual([...xs].sort((a, b) => (side === 'left' ? b - a : a - b)));
    }
    const right = kit.buses.filter((b) => b.side === 'right');
    expect(right.find((b) => b.to === 'merged')!.lane).toBeLessThan(
      right.find((b) => b.to === 'changes')!.lane,
    );
  });

  it('AC5 emits gaps exactly where a tap lies strictly inside an inner lane', () => {
    const expected: string[] = [];
    for (const b of kit.buses)
      for (const o of kit.buses) {
        if (o === b || o.side !== b.side || o.lane >= b.lane) continue;
        for (const t of b.taps) if (t.y > o.y0 && t.y < o.y1) expected.push(`${o.id}@${t.y}`);
      }
    expect(kit.gaps.map((g) => `${g.bus}@${g.y}`).sort()).toEqual(expected.sort());
    expect(kit.gaps.length).toBeGreaterThan(0);
    for (const g of kit.gaps) {
      const o = kit.buses.find((b) => b.id === g.bus)!;
      expect(g.x).toBe(o.x);
      expect(g.y).toBeGreaterThan(o.y0);
      expect(g.y).toBeLessThan(o.y1);
    }
  });

  it('AC6 turns a * edge into one stub and no taps', () => {
    expect(wild.stubs).toHaveLength(1);
    const stub = wild.stubs[0]!;
    expect(stub.to).toBe('stopped');
    expect(stub.from).toEqual(KIT_ORDER.filter((s) => s !== 'merged' && s !== 'stopped'));
    expect(stub.gate).toBe('decide');
    expect(wild.buses.flatMap((b) => b.taps).some((t) => t.from === '*')).toBe(false);
    expect(wild.buses.some((b) => b.to === 'stopped')).toBe(false);
    expect(wild.spine.some((s) => s.from === '*')).toBe(false);
    expect(kit.stubs).toEqual([]);
  });

  it('AC7 rework equals isFixLoop on every spine edge and tap', () => {
    for (const [l, input] of [
      [kit, kitLoopFixture],
      [wild, kitLoopWildcardFixture],
    ] as const) {
      const g = asGraph(input);
      for (const s of l.spine) expect(s.rework).toBe(isFixLoop(g, s.from, s.to));
      for (const b of l.buses)
        for (const t of b.taps) expect(t.rework).toBe(isFixLoop(g, t.from, b.to));
    }
    expect(kit.buses.find((b) => b.to === 'implementing')!.taps.every((t) => t.rework)).toBe(true);
  });

  it('AC8 has a route per non-self edge, from the source to the destination arrow', () => {
    for (const l of [kit, wild]) {
      const input = l === kit ? kitLoopFixture : kitLoopWildcardFixture;
      for (const e of input.edges) {
        if (e.from === e.to) continue;
        const d = l.routes.get(edgeId(e.from, e.to));
        expect(d, edgeId(e.from, e.to)).toBeDefined();
        if (e.from === '*') continue;
        const nums = (d as string).match(/-?\d+(\.\d+)?/g)!.map(Number);
        const y = (s: string) => l.rows[rowIdx(l, s)]!.y;
        const sy = nums[1]!;
        const adj = Math.abs(rowIdx(l, e.from) - rowIdx(l, e.to)) === 1;
        const ey = adj ? nums[nums.length - 1]! : nums[nums.length - 2]!;
        expect(Math.abs(sy - y(e.from))).toBeLessThanOrEqual(10);
        if (Math.abs(rowIdx(l, e.from) - rowIdx(l, e.to)) === 1) {
          expect(Math.abs(ey - y(e.to))).toBeLessThanOrEqual(11);
        } else {
          expect(sy).toBe(y(e.from));
          expect(ey).toBe(y(e.to));
        }
      }
      expect(l.routes.size).toBe(input.edges.filter((e) => e.from !== e.to).length);
    }
  });

  it('AC9 fixtures model observed edges and a * variant', () => {
    expect(kitLoopFixture.edges.some((e) => e.from === '*')).toBe(false);
    expect(kitLoopFixture.edges).toContainEqual(
      expect.objectContaining({ from: 'implementing', to: 'stopped' }),
    );
    expect(kitLoopWildcardFixture.edges.some((e) => e.from === '*')).toBe(true);
    expect(kitLoopWildcardFixture.edges.some((e) => e.gate)).toBe(true);
    expect(kitLoopWildcardFixture.states.some((s) => s.action)).toBe(true);
    expect(wild.rows.map((r) => r.state)).toEqual(KIT_ORDER);
    expect(wild.rows.find((r) => r.state === 'planned')!.action).toBe('fanout');
  });

  it('is deterministic, lists self-loops and marks two-way spine pairs', () => {
    expect(busLayout(kitLoopFixture)).toEqual(busLayout(structuredClone(kitLoopFixture)));
    const l = busLayout({
      name: 'x',
      states: [
        { name: 'a', final: false },
        { name: 'b', final: true },
      ],
      edges: [
        { from: 'a', to: 'b', count: 3 },
        { from: 'b', to: 'a', count: 1 },
        { from: 'a', to: 'a', count: 2 },
      ],
    });
    expect(l.loops).toEqual([{ state: 'a', count: 2 }]);
    expect(l.spine.map((s) => [s.dir, s.offset]).sort()).toEqual([
      ['down', 1],
      ['up', -1],
    ]);
    expect(l.routes.has(edgeId('a', 'a'))).toBe(false);
  });

  describe('row order follows rig', () => {
    const mk = (names: string[], edges: [string, string][], fin: string[] = []): BusInput => ({
      name: 't',
      states: names.map((name) => ({ name, final: fin.includes(name) })),
      edges: edges.map(([from, to]) => ({ from, to, count: 1 })),
    });
    const order = (i: BusInput) => busLayout(i).rows.map((r) => r.state);

    it('puts a sink-ending longest path on the spine even when a shortcut has a higher count', () => {
      const i = mk(
        ['a', 'b', 'c', 'd'],
        [
          ['a', 'b'],
          ['b', 'c'],
          ['c', 'd'],
          ['a', 'd'],
        ],
        ['d'],
      );
      i.edges[3]!.count = 9;
      expect(order(i)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('hoists only a state with edges both to and from the initial state', () => {
      const i = mk(
        ['planned', 'implementing', 'merged', 'stopped', 'resumed'],
        [
          ['planned', 'implementing'],
          ['implementing', 'merged'],
          ['implementing', 'stopped'],
          ['stopped', 'resumed'],
          ['resumed', 'planned'],
        ],
        ['merged'],
      );
      expect(order(i)[0]).toBe('planned');
      const j = mk(
        ['a', 'b', 'c'],
        [
          ['a', 'b'],
          ['b', 'c'],
          ['c', 'a'],
          ['a', 'c'],
        ],
      );
      expect(order(j)[0]).toBe('a');
    });

    it('does not treat a state reached only from * as the start', () => {
      const { initial: _drop, ...rest } = kitLoopWildcardFixture;
      void _drop;
      expect(busLayout(rest).rows.find((r) => r.start)?.state).toBe('planned');
    });

    describe('start state guard (no input.initial)', () => {
      const start = (i: BusInput) => busLayout(i).rows.find((r) => r.start)?.state;

      it('AC1 skips an edgeless intake for planned', () => {
        const l = busLayout(kitLoopEdgelessIntakeFixture);
        expect(l.rows[0]!.state).toBe('planned');
        expect(l.rows.find((r) => r.state === 'intake')?.start).toBeFalsy();
        expect(l.spine.length).toBeGreaterThanOrEqual(5);
      });

      it('AC2 prefers the root with an out-edge', () => {
        const i = mk(['alpha', 'beta', 'gamma'], [['beta', 'gamma']]);
        expect(start(i)).toBe('beta');
      });

      it('AC3 falls back to planned when no root has an out-edge', () => {
        const i = mk(
          ['alpha', 'planned', 'b'],
          [
            ['planned', 'b'],
            ['b', 'planned'],
          ],
        );
        expect(start(i)).toBe('planned');
      });

      it('AC4 keeps the old rule without planned', () => {
        expect(
          start(
            mk(
              ['zeta', 'alpha', 'b', 'c'],
              [
                ['b', 'c'],
                ['c', 'b'],
              ],
            ),
          ),
        ).toBe('alpha');
        expect(
          start(
            mk(
              ['x', 'y'],
              [
                ['x', 'y'],
                ['y', 'x'],
              ],
            ),
          ),
        ).toBe('x');
      });

      it('AC5 keeps input.initial even when edgeless', () => {
        const i = { ...mk(['alpha', 'beta', 'gamma'], [['beta', 'gamma']]), initial: 'alpha' };
        expect(start(i)).toBe('alpha');
      });
    });
  });

  describe('row pitch and bar height', () => {
    it('AC1 places rows rowPitch apart and sizes everything from the options', () => {
      const def = busLayout(kitLoopFixture);
      const c = busLayout(kitLoopFixture, { rowPitch: 40, barHeight: 28 });
      expect(c.rows.map((r) => r.state)).toEqual(def.rows.map((r) => r.state));
      c.rows.forEach((r, i) => expect(r.y).toBe(34 + i * 40 + 14));
      expect(c.height).toBe(34 + c.rows.length * 40 - 12 + 10);
      expect(c.width).toBe(def.width);
      const last = c.rows[c.rows.length - 1]!.y;
      for (const b of c.buses) {
        expect(b.y0).toBe(c.rows[Math.round((b.y0 - 48) / 40)]!.y);
        expect(b.y1).toBeLessThanOrEqual(last);
      }
      for (const [id, d] of def.routes) expect(c.routes.get(id)).not.toBe(d);
      expect(c.routes.size).toBe(def.routes.size);
    });

    it('AC1 defaults to 60 and 34', () => {
      const d = busLayout(kitLoopFixture);
      const e = busLayout(kitLoopFixture, { rowPitch: 60, barHeight: 34 });
      expect(e).toEqual(d);
      expect(d.rows[1]!.y - d.rows[0]!.y).toBe(60);
    });
  });
});

describe('main path search budget', () => {
  const chain = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => prefix + i);
  const links = (names: string[]) =>
    names.slice(1).map((to, i) => ({ from: names[i]!, to, count: 1 }));
  it('keeps a linear path and a cycle with a return from every step intact', () => {
    const names = chain('s', 100);
    const states = names.map((name) => ({ name, final: false }));
    for (const returns of [[], names.slice(1).map((from) => ({ from, to: 's0', count: 0 }))]) {
      const edges = [...links(names), ...returns];
      const layout = busLayout({ name: 'feedback', initial: 's0', states, edges });
      expect(layout.rows.map((r) => r.state)).toEqual(names);
      expect(new Set(layout.routes.keys())).toEqual(
        new Set(edges.map((e) => edgeId(e.from, e.to))),
      );
    }
  });

  it('stops before the longer late branch but retains its routes and disconnected states', () => {
    // Advancing by one or two gives over 20,000 possible walks before the second branch.
    const first = chain('a', 24);
    const late = chain('b', 25);
    const states = ['root', ...first, ...late, 'unused'].map((name) => ({
      name,
      final: name === 'a23' || name === 'b24',
    }));
    const edges = [
      ...links(['root', ...first]),
      ...first.slice(2).map((to, i) => ({ from: first[i]!, to, count: 0 })),
      ...links(['root', ...late]),
    ];
    const layout = busLayout({ name: 'branching', initial: 'root', states, edges });
    expect(layout.rows.map((r) => r.state)).toEqual(states.map((s) => s.name));
    expect(layout.rows.filter((r) => r.final).map((r) => r.state)).toEqual(['a23', 'b24']);
    expect(new Set(layout.routes.keys())).toEqual(new Set(edges.map((e) => edgeId(e.from, e.to))));
  });
});
