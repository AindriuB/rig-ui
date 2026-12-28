import bundled from './fixtures/workflows/kit-loop-bundled.json';
import v7 from './fixtures/workflows/kit-loop-v7.json';
import basic from './fixtures/workflows/basic.json';
import grouped from './fixtures/workflows/grouped.json';
import minimal from './fixtures/workflows/minimal.json';
import prGated from './fixtures/workflows/pr-gated.json';
import { deriveRings, mainPath, type Rings, type Workflow } from './rings';

const fixtures = [bundled, v7, basic, grouped, minimal, prGated] as unknown as Workflow[];
const fixture = (value: unknown) => value as Workflow;

/** A declared workflow from `a>b` edges; names ending in `!` are final. */
function workflow(states: string, edges: string, extra: Partial<Workflow> = {}): Workflow {
  const names = states.split(' ');
  return {
    name: 'sample',
    version: 1,
    initial: names[0].replace('!', ''),
    basis: 'declared',
    states: names.map((n) => ({ name: n.replace('!', ''), final: n.endsWith('!') })),
    edges: edges
      .split(' ')
      .filter(Boolean)
      .map((e) => {
        const [from, to] = e.split('>');
        return { from, to };
      }),
    ...extra,
  };
}

const labels = (r: Rings) => r.rings.map((ring) => ring.label);

describe('deriveRings on real definitions', () => {
  it('gives kit-loop version 7 its seven main-path rings and Finished', () => {
    const result = deriveRings(fixture(v7));
    expect(labels(result)).toEqual([
      'planned',
      'implementing',
      'reviewed',
      'verified',
      'pr_open',
      'ci_green',
      'ready',
      'Finished',
    ]);
    expect(result.rings.map((r) => r.kind)).toEqual([
      'initial',
      ...Array<string>(6).fill('stage'),
      'final',
    ]);
    expect(result.rings.at(-1)?.states).toEqual(['approved', 'dropped', 'merged']);
    expect(result.offPath).toEqual([
      'changes',
      'design',
      'design_review',
      'intake',
      'recorded',
      'resumed',
      'stopped',
    ]);
    expect(result.observed).toBe(false);
  });

  it.each([
    ['minimal', minimal, ['open', 'Finished'], []],
    ['basic', basic, ['open', 'active', 'Finished'], ['stopped']],
    ['pr-gated', prGated, ['planned', 'implementing', 'pr_open', 'Finished'], ['stopped']],
    [
      'bundled kit-loop',
      bundled,
      ['planned', 'implementing', 'reviewed', 'verified', 'pr_open', 'ci_green', 'ready', 'merged'],
      ['changes', 'intake', 'resumed', 'stopped'],
    ],
  ])('gives %s its rings', (_name, definition, rings, offPath) => {
    const result = deriveRings(fixture(definition));
    expect(labels(result)).toEqual(rings);
    expect(result.offPath).toEqual(offPath);
  });
});

describe('main path', () => {
  it('takes the longest route left after back edges, not the walk tree', () => {
    expect(mainPath(workflow('a b c d!', 'a>b a>c c>b b>d'))).toEqual(['a', 'c', 'b', 'd']);
  });

  it('breaks a tie name by name from the start', () => {
    expect(mainPath(workflow('s b c y z f!', 's>c s>b b>z c>y z>f y>f'))).toEqual([
      's',
      'b',
      'z',
      'f',
    ]);
  });

  it.each([
    ['upper case before lower', 'Z', 'a'],
    ['by code point, not code unit', '\uFF01', '\u{1F600}'],
  ])('orders names %s', (_case, first, second) => {
    const tie = workflow(
      `s ${second} ${first} f!`,
      `s>${second} s>${first} ${second}>f ${first}>f`,
    );
    expect(mainPath(tie)).toEqual(['s', first, 'f']);
  });

  it('ignores wildcard, self and unlisted edges', () => {
    const noisy = workflow('a b f!', 'a>a a>b *>f b>$previous ghost>f a>ghost b>f');
    expect(mainPath(noisy)).toEqual(['a', 'b', 'f']);
  });

  it('finishes on 30 densely joined states', () => {
    const names = Array.from({ length: 30 }, (_, i) => `n${String(i).padStart(2, '0')}`);
    const edges = names.flatMap((a) => names.map((b) => `${a}>${b}`));
    const dense = workflow([...names.slice(0, 29), 'n29!'].join(' '), edges.join(' '));
    expect(mainPath(dense)).toEqual(names);
  });

  it.each([
    ['null', null],
    ['unlisted', 'ghost'],
  ])('starts at a state with no incoming edge when initial is %s', (_case, initial) => {
    expect(mainPath(workflow('a m z!', 'm>a a>z', { initial }))).toEqual(['m', 'a', 'z']);
  });

  it('starts past states that only wildcard edges enter when initial is null', () => {
    const result = deriveRings(fixture({ ...basic, initial: null }));
    expect(labels(result)).toEqual(['open', 'active', 'Finished']);
  });

  it.each([
    ['a wildcard edge enters the first name', '*>a a>z m>z'],
    ['the first name has no edge out', 'm>z'],
  ])('starts at m when initial is null and %s', (_case, edges) => {
    expect(mainPath(workflow('a m z!', edges, { initial: null }))).toEqual(['m', 'z']);
  });

  it('does not count a self edge as entering the start state', () => {
    const loop = workflow('a b m', 'm>m m>a a>b b>a', { initial: null });
    expect(mainPath(loop)).toEqual(['m', 'a', 'b']);
  });

  it.each([
    ['version 7', v7],
    ['bundled', bundled],
  ])('starts kit-loop %s at a state that is not final when initial is null', (_case, value) => {
    const definition = fixture({ ...value, initial: null });
    const start = mainPath(definition)[0];
    expect(definition.states.find((s) => s.name === start)?.final).toBe(false);
    expect(deriveRings(definition).rings.length).toBeGreaterThan(1);
  });

  it.each([
    ['takes the longest route to a final state', 'a b c f!', 'a>f a>b b>c c>a', 'b'],
    ['breaks a tie by name', 'a c b f!', 'c>a b>c c>b b>f c>f', 'b'],
    ['does not start at a final state', 'a! b c!', 'a>b b>c c>a', 'b'],
    [
      'does not start at a final state when none has a route to one',
      'cancelled! doing review',
      '*>cancelled doing>review review>doing',
      'doing',
    ],
    [
      'prefers a route to a final state over a longer one',
      'a f! x y z',
      '*>a a>f x>y y>z z>x',
      'a',
    ],
  ])('with every state entered, %s', (_case, states, edges, start) => {
    const entered = workflow(states, edges, { initial: null });
    expect(mainPath(entered)[0]).toBe(start);
  });

  it('starts at the first name when every state has an incoming edge', () => {
    expect(mainPath(workflow('b a', 'a>b b>a', { initial: null }))).toEqual(['a', 'b']);
  });

  it.each([
    ['one state has no edges', 'done!', '', ['done']],
    ['the states enter each other', 'a! b!', 'a>b b>a', ['a', 'b']],
  ])(
    'gives just the final ring when initial is null, all are final and %s',
    (_case, states, edges, last) => {
      const result = deriveRings(workflow(states, edges, { initial: null }));
      expect(result.rings.map((r) => [r.kind, r.states])).toEqual([['final', last]]);
    },
  );
});

describe('ring rules', () => {
  it('labels a single final ring with its name', () => {
    expect(labels(deriveRings(workflow('a done!', 'a>done')))).toEqual(['a', 'done']);
  });

  it('keeps an unreachable final in the last ring and other unreachable states off path', () => {
    const result = deriveRings(workflow('a f! lost gone!', 'a>f lost>f'));
    expect(result.rings.at(-1)?.states).toEqual(['f', 'gone']);
    expect(result.offPath).toEqual(['lost']);
  });

  it('drops the back edge of a cycle', () => {
    expect(labels(deriveRings(workflow('a b c f!', 'a>b b>c c>a c>f')))).toEqual([
      'a',
      'b',
      'c',
      'f',
    ]);
  });

  it('uses the longest route when no final state can be reached', () => {
    const result = deriveRings(workflow('a b c d', 'a>b a>c c>d'));
    expect(result.rings.map((r) => [r.label, r.kind])).toEqual([
      ['a', 'initial'],
      ['c', 'stage'],
      ['d', 'stage'],
    ]);
    expect(result.offPath).toEqual(['b']);
  });

  it('puts an initial final state in the final ring', () => {
    const result = deriveRings(workflow('a! b c!', 'a>b b>c'));
    expect(result.rings.map((r) => r.kind)).toEqual(['stage', 'final']);
  });

  it('gives an observed workflow with no definition the same rules', () => {
    const seen = workflow('a b f!', 'a>b b>f', { basis: 'observed', initial: null });
    const result = deriveRings(seen);
    expect(labels(result)).toEqual(['a', 'b', 'f']);
    expect(result.observed).toBe(true);
  });

  it('makes one ring per declared group, placed at its earliest main-path state', () => {
    const result = deriveRings(fixture(grouped));
    expect(result.rings.map((r) => [r.label, r.kind, r.states])).toEqual([
      ['Authoring', 'initial', ['composing', 'sketching']],
      ['Production', 'stage', ['proofreading', 'typesetting']],
      ['published', 'final', ['published']],
    ]);
    expect(result.offPath).toEqual(['shelved']);
  });

  it('sends a group with no main-path state off path and leaves finals in the last ring', () => {
    const result = deriveRings(
      workflow('a b x y f!', 'a>b b>f', {
        groups: [
          { name: 'side', states: ['x', 'y'] },
          { name: 'end', states: ['b', 'f', 'ghost'] },
        ],
      }),
    );
    expect(result.rings.map((r) => r.states)).toEqual([['a'], ['b'], ['f']]);
    expect(result.offPath).toEqual(['x', 'y']);
  });

  it('keeps ring keys unique when a group is named like a state', () => {
    const result = deriveRings(
      workflow('a b c f!', 'a>b b>c c>f', { groups: [{ name: 'a', states: ['b', 'c'] }] }),
    );
    expect(result.rings.map((r) => r.states)).toEqual([['a'], ['b', 'c'], ['f']]);
    expect(new Set(result.rings.map((r) => r.key)).size).toBe(result.rings.length);
  });

  it('gives an empty definition no rings and nothing off path', () => {
    const empty = { ...workflow('a', ''), initial: null, states: [] };
    expect(deriveRings(empty)).toMatchObject({ rings: [], offPath: [] });
  });
});

describe('stability', () => {
  const reordered = (w: Workflow): Workflow => ({
    ...w,
    states: [...w.states].reverse().map((s, i) => ({ ...s, open: i * 7, finished: 99 - i })),
    edges: [...w.edges].reverse().map((e, i) => ({ ...e, count: i })),
    groups: w.groups?.map((g) => ({ ...g, states: [...g.states].reverse() })).reverse(),
  });
  const overlapping = workflow('a b c f!', 'a>b b>c c>f', {
    groups: [
      { name: 'two', states: ['b', 'c'] },
      { name: 'one', states: ['a', 'b'] },
    ],
  });

  // The back edge between a and b depends on which successor the walk takes first.
  const twoWay = workflow('s a b f!', 's>a s>b a>b b>a a>f b>f');

  it('gives a state in two groups to the first group by name', () => {
    expect(deriveRings(overlapping).rings.map((r) => r.states)).toEqual([['a', 'b'], ['c'], ['f']]);
  });

  it('breaks a two-way cycle by name order', () => {
    expect(deriveRings(twoWay).rings.map((r) => r.states)).toEqual([['s'], ['a'], ['b'], ['f']]);
  });

  it.each([...fixtures, overlapping, twoWay])(
    'ignores input order and counts for $name version $version',
    (w) => {
      expect(deriveRings(reordered(w))).toEqual(deriveRings(w));
    },
  );

  it.each([...fixtures, overlapping, twoWay])(
    'places every state of $name version $version exactly once',
    (w) => {
      const { rings, offPath } = deriveRings(w);
      const placed = [...rings.flatMap((r) => r.states), ...offPath];
      expect(placed.sort()).toEqual(w.states.map((s) => s.name).sort());
    },
  );
});
