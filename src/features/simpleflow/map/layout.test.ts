/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  circleOf,
  fold,
  FLOW_FOLD,
  layout,
  linesFor,
  MAP_FOLD,
  neighbours,
  type Layout,
  type MapVersion,
  type WorkflowMap,
} from './layout';

const dir = join(process.cwd(), 'src/features/simpleflow/fixtures/maps');
const fixtures = readdirSync(dir).map((file) => file.replace(/\.json$/, ''));
const load = (name: string): WorkflowMap =>
  JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as WorkflowMap;

/** Where everything lands, in stage names. */
function places(of: Layout) {
  const beside = (level: number | 'bottom') =>
    level === 'bottom' ? 'bottom' : (of.main[level]?.stages[0] ?? 'the end');
  return {
    main: of.main.map((c) => c.stages.join(' ')),
    last: of.last?.stages ?? [],
    side: of.side.map((c) => `${c.stages.join(' ')} @ ${beside(c.level)} #${c.order}`),
    unused: of.unused,
  };
}

/**
 * A one-version map: stages end in `*` when final, then `?` when the version does not declare
 * them. Routes and moves are `a>b`.
 */
function version(
  stages: string,
  edges: string,
  moves: Record<string, number> = {},
  extra: Partial<MapVersion> & { waiting?: Record<string, number> } = {},
): MapVersion {
  const pair = (route: string) => route.split('>') as [string, string];
  const { waiting = {}, ...rest } = extra;
  return {
    version: 1,
    basis: 'declared',
    initial: stages.split(' ')[0],
    states: stages.split(' ').map((s) => {
      const name = s.replace(/[*?]/g, '');
      const declared = rest.basis !== 'observed' && !s.endsWith('?');
      return { name, declared, final: s.includes('*'), open: waiting[name] ?? 0, finished: 0 };
    }),
    edges: edges
      .split(' ')
      .filter(Boolean)
      .map((e) => ({ from: pair(e)[0], to: pair(e)[1] })),
    moves: Object.entries(moves).map(([route, count]) => ({
      from: pair(route)[0],
      to: pair(route)[1],
      count,
    })),
    ...rest,
  };
}
const flow = (...versions: MapVersion[]): WorkflowMap => ({ name: 'sample', versions });

const loop = {
  main: ['planned', 'implementing', 'reviewed', 'verified', 'pr_open', 'ci_green', 'ready'],
  unused: [],
};
const v7 = {
  ...loop,
  last: ['approved', 'dropped', 'merged'],
  side: [
    'design design_review @ planned #0',
    'intake @ planned #1',
    'changes @ implementing #0',
    'stopped resumed @ implementing #1',
    'recorded @ verified #0',
  ],
};
const steps = Array.from({ length: 22 }, (_, i) => `step-${String(i + 1).padStart(2, '0')}`);

const expected: Record<string, ReturnType<typeof places>> = {
  minimal: { main: ['open'], last: ['done', 'dropped'], side: [], unused: [] },
  basic: {
    main: ['open', 'active'],
    last: ['done', 'dropped'],
    side: ['stopped @ bottom #0'],
    unused: [],
  },
  'pr-gated': {
    main: ['planned', 'implementing', 'pr_open'],
    last: ['dropped', 'merged'],
    side: ['stopped @ bottom #0'],
    unused: [],
  },
  'kit-loop-bundled': {
    ...loop,
    last: ['merged'],
    side: ['intake @ planned #0', 'changes @ implementing #0', 'stopped resumed @ implementing #1'],
  },
  'kit-loop-v7': v7,
  'kit-loop-all': v7,
  'several-finals': {
    main: ['drafting', 'scoring', 'panel'],
    last: ['declined', 'funded', 'withdrawn'],
    side: ['revising @ panel #0'],
    unused: [],
  },
  'long-chain': { main: steps, last: ['crated'], side: ['rework-bay @ step-15 #0'], unused: [] },
  'dead-end': {
    main: ['triage', 'fixing'],
    last: ['closed'],
    side: ['parked @ fixing #0'],
    unused: [],
  },
  'side-loop': {
    main: ['briefing', 'making'],
    last: ['shipped'],
    side: ['probing @ bottom #0', 'soaking @ bottom #1', 'tuning @ bottom #2'],
    unused: [],
  },
  'no-moves': {
    main: ['invited', 'signing', 'equipping'],
    last: ['settled-in'],
    side: ['chasing @ signing #0'],
    unused: [],
  },
  reopened: {
    main: ['writing', 'editing', 'printed'],
    last: ['archived', 'shelved'],
    side: ['faxing @ editing #0'],
    unused: [],
  },
  'no-definition': {
    main: ['noticed', 'sizing', 'mending'],
    last: ['closed_out'],
    side: ['parts-on-order @ mending #0'],
    unused: [],
  },
};

describe('places', () => {
  it('has expected places for every fixture', () => {
    expect(Object.keys(expected).sort()).toEqual([...fixtures].sort());
  });

  it.each(Object.keys(expected))('places %s', (name) => {
    expect(places(layout(load(name)))).toEqual(expected[name]);
  });

  it('says what the layout is based on', () => {
    expect(layout(load('kit-loop-all'))).toMatchObject({ version: 7, basedOnActivity: false });
    expect(layout(load('kit-loop-all'), 1)).toMatchObject({ version: 1 });
    expect(layout(load('no-definition'))).toMatchObject({ version: null, basedOnActivity: true });
  });
});

/** A fixed reordering, so that a failure repeats. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  const out = [...items];
  let state = seed;
  for (let i = out.length - 1; i > 0; i--) {
    state = (state * 48271) % 2147483647;
    const j = state % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

describe.each(fixtures)('%s', (name) => {
  const map = load(name);

  it('ignores the order of the input', () => {
    for (const seed of [3, 11, 29]) {
      const other = {
        ...map,
        versions: shuffled(map.versions, seed).map((v) => ({
          ...v,
          states: shuffled(v.states, seed + 1),
          edges: shuffled(v.edges, seed + 2),
          moves: shuffled(v.moves, seed + 3),
        })),
      };
      expect(layout(other)).toEqual(layout(map));
    }
  });

  it('keeps order and neighbours whatever the counts', () => {
    for (const seed of [5, 17]) {
      const other = {
        ...map,
        versions: map.versions.map((v) => ({
          ...v,
          states: v.states.map((s, i) => ({ ...s, open: s.open && 1 + ((i * seed) % 13) })),
          moves: v.moves.map((m, i) => ({ ...m, count: 1 + ((i * seed * 7) % 101) })),
        })),
      };
      expect(places(layout(other))).toEqual(places(layout(map)));
    }
  });

  it('keeps the order of side circles when folded', () => {
    const of = layout(map);
    const empty = new Set(of.main.flatMap((c) => c.stages));
    const folded = fold(of, { limit: 0, countLast: false, empty });
    expect(folded.side.map((c) => c.stages)).toEqual(of.side.map((c) => c.stages));
  });

  it('puts each stage in one circle or the unused list', () => {
    const of = layout(map);
    const held = [
      ...[...of.main, ...of.side].flatMap((c) => c.stages),
      ...(of.last ? [...of.last.stages, ...of.last.older] : []),
      ...of.unused,
    ];
    const all = new Set(map.versions.flatMap((v) => v.states.map((s) => s.name)));
    expect(held.sort()).toEqual([...all].sort());
  });

  it('keeps the newest circles when older versions are added', () => {
    const newest = Math.max(...map.versions.map((v) => v.version));
    const alone = places(layout(map, newest));
    const full = places(layout(map));
    const unnumbered = (side: string[]) => side.map((s) => s.replace(/ #\d+$/, ''));
    expect(full.main).toEqual(alone.main);
    expect(full.last).toEqual(alone.last);
    expect(unnumbered(full.side)).toEqual(expect.arrayContaining(unnumbered(alone.side)));
  });
});

const side = (of: Layout, stage: string) => of.side.find((c) => c.stages.includes(stage))!;

describe('joining', () => {
  it('joins a chain into one circle, in order', () => {
    const of = layout(flow(version('a b z* n m k', 'a>b b>z a>n n>m m>k k>a')));
    expect(of.side.map((c) => c.stages)).toEqual([['n', 'm', 'k']]);
  });

  it('does not join across a second way in', () => {
    const of = layout(flow(version('a b z* n m', 'a>b b>z a>n n>m a>m m>a')));
    expect(of.side.map((c) => c.stages)).toEqual([['m'], ['n']]);
  });

  it('starts a closed chain at the stage a wildcard leads into', () => {
    const of = layout(flow(version('a z* m n o', 'a>z m>n n>o o>m *>o')));
    expect(of.side.map((c) => c.stages)).toEqual([['o', 'm', 'n']]);
  });

  it('starts a closed chain at the first name otherwise', () => {
    const of = layout(flow(version('a z* o n m', 'a>z o>n n>m m>o')));
    expect(of.side.map((c) => c.stages)).toEqual([['m', 'o', 'n']]);
  });

  it('starts a chain at the stage the main path leads into', () => {
    const of = layout(flow(version('a b z* m n', 'a>b b>z a>n n>m m>n')));
    expect(of.side.map((c) => c.stages)).toEqual([['n', 'm']]);
  });

  it('does not join a stage whose second way out goes back to the path', () => {
    const of = layout(flow(version('a b z* n m', 'a>b b>z a>n n>a n>m m>a')));
    expect(of.side.map((c) => c.stages)).toEqual([['m'], ['n']]);
  });

  it('does not count a wildcard as a second way in', () => {
    const of = layout(flow(version('a z* n m', 'a>z a>n n>m m>a *>m')));
    expect(of.side.map((c) => c.stages)).toEqual([['n', 'm']]);
  });
});

describe('side stages', () => {
  it('sit level with the first main stage they lead to', () => {
    const of = layout(flow(version('a b c z* n', 'a>b b>c c>z *>n n>c n>b')));
    expect(places(of).side).toEqual(['n @ b #0']);
  });

  it('stack at one level in code-point order', () => {
    const of = layout(flow(version('a z* b B', 'a>z a>b a>B')));
    expect(places(of).side).toEqual(['B @ a #0', 'b @ a #1']);
  });
});

describe('older versions', () => {
  it('never join an older stage into a newest circle', () => {
    const of = layout(
      flow(
        version('a z* n old', 'a>z a>n n>old old>a'),
        version('a z* n', 'a>z a>n n>a', {}, { version: 2 }),
      ),
    );
    expect(of.side.map((c) => [c.stages, c.level])).toEqual([
      [['n'], 0],
      [['old'], 0],
    ]);
  });

  it('counts a stage that is only final in an older version in the last circle', () => {
    const of = layout(
      flow(version('a z* gone*', 'a>z a>gone'), version('a z*', 'a>z', {}, { version: 2 })),
    );
    expect(of.last).toMatchObject({ stages: ['z'], older: ['gone'] });
    expect(circleOf(of, 'gone')).toBe(of.last);
  });

  it('places a stage the newest version does not declare by the older routes', () => {
    const of = layout(
      flow(
        version('a b z* old', 'a>b b>z b>old old>b'),
        version('a b z* old?', 'a>b b>z', { 'b>old': 1 }, { version: 2 }),
      ),
    );
    expect(places(of).side).toEqual(['old @ b #0']);
  });

  it('says an older stage that only an older wildcard enters is from any stage', () => {
    const of = layout(
      flow(version('a z* old', 'a>z *>old'), version('a z*', 'a>z', {}, { version: 2 })),
    );
    expect(side(of, 'old').fromAnywhere).toBe(true);
  });

  it('places an older stage beside the newest side stage that leads to it', () => {
    const of = layout(
      flow(
        version('a b z* n old', 'a>b b>z b>n n>old n>b'),
        version('a b z* n', 'a>b b>z b>n n>b', {}, { version: 2 }),
      ),
    );
    expect(places(of).side).toEqual(['n @ b #0', 'old @ b #1']);
  });

  it('keeps a final stage the newest version does not declare in the last circle', () => {
    const of = layout(
      flow(version('a z* gone*', 'a>z a>gone'), version('a z* gone?', 'a>z', {}, { version: 2 })),
    );
    expect(of.last).toMatchObject({ stages: ['z'], older: ['gone'] });
  });

  // `done` is named only by the tasks of a version that has no definition.
  it.each<Record<string, number>>([{}, { 'a>z': 1 }])(
    'keeps a final stage only a version without a definition knows in the last circle (moves %o)',
    (moves) => {
      const of = layout(
        flow(
          version('a done*', '', {}, { basis: 'observed' }),
          version('a z*', 'a>z', moves, { version: 2 }),
        ),
      );
      expect(of.last).toMatchObject({ stages: ['z'], older: ['done'] });
      expect(of.side).toEqual([]);
      expect(of.unused).toEqual([]);
    },
  );

  it.each([1, 3])(
    'takes final from a definition over version %i, which has none',
    (without: number) => {
      const marked = (mine: string, other: string) =>
        layout(
          flow(
            version(`a z* ${mine}`, 'a>z a>x', {}, { version: 2 }),
            version(`a ${other}`, '', {}, { version: without, basis: 'observed' }),
          ),
        );
      expect(circleOf(marked('x*', 'x'), 'x')?.key).toBe('last');
      expect(circleOf(marked('x', 'x*'), 'x')?.key).toBe('s:x');
    },
  );

  it.each([
    ['x*', 'x', 's:x'],
    ['x', 'x*', 'last'],
  ])('takes final from the newest definition that declares it: %s then %s', (was, is, key) => {
    const of = layout(
      flow(
        version(`a z* ${was}`, 'a>z a>x'),
        version(`a z* ${is}`, 'a>z a>x', {}, { version: 2 }),
        version('a z* x?', 'a>z', {}, { version: 3 }),
      ),
    );
    expect(circleOf(of, 'x')?.key).toBe(key);
  });

  it.each([
    ['x*', 'x', 's:x'],
    ['x', 'x*', 'last'],
  ])('takes final from the newest version without a definition: %s then %s', (was, is, key) => {
    const of = layout(
      flow(
        version(`a ${was}`, '', {}, { basis: 'observed' }),
        version(`a ${is}`, '', {}, { version: 2, basis: 'observed' }),
        version('a z*', 'a>z', {}, { version: 3 }),
      ),
    );
    expect(circleOf(of, 'x')?.key).toBe(key);
  });

  it('counts every final stage once across versions with and without a definition', () => {
    const finals = ['binned', 'shelved', 'shipped'];
    const finished = (v: MapVersion): MapVersion => ({
      ...v,
      states: v.states.map((s) => ({ ...s, finished: finals.includes(s.name) ? 3 : 0 })),
    });
    const versions = [
      version('a binned* shelved*', '', {}, { basis: 'observed' }),
      version('a shipped*', '', {}, { version: 3, basis: 'observed' }),
      version('a b shipped* shelved?', 'a>b b>shipped', {}, { version: 5 }),
      version('a b shipped*', 'a>b b>shipped', {}, { version: 6 }),
      version('a b shipped* binned*', 'a>b b>shipped a>binned', { 'a>b': 1 }, { version: 7 }),
    ];
    const of = layout(flow(...versions.map(finished)));
    expect([...of.last!.stages, ...of.last!.older].sort()).toEqual(finals);
    expect(of.side).toEqual([]);
    expect(of.unused).toEqual([]);
  });

  it('draws a stage no version declares beside the path, never as final', () => {
    const of = layout(
      flow(version('a z* stray*?', 'a>z', { 'a>z': 1 }, { waiting: { stray: 2 } })),
    );
    expect(places(of)).toMatchObject({
      last: ['z'],
      side: ['stray @ bottom #0'],
      unused: [],
    });
  });

  it('takes the newest declared version over a newer observed one', () => {
    const of = layout(
      flow(
        version('a b z*', 'a>b b>z'),
        version('b a z*', '', {}, { version: 2, basis: 'observed' }),
      ),
    );
    expect(of).toMatchObject({ version: 1, basedOnActivity: false });
  });

  it('adds up the same move across versions', () => {
    const of = layout(
      flow(
        version('a b z*', 'a>b b>z', { 'a>b': 2 }),
        version('a b z*', 'a>b b>z', { 'a>b': 3 }, { version: 2 }),
      ),
    );
    expect(of.moves).toEqual([{ from: 'a', to: 'b', count: 5 }]);
  });

  it('starts at the initial stage an observed version names', () => {
    const moves = { 'a>b': 1, 'b>a': 1, 'a>z': 1, 'b>z': 1 };
    const of = layout(flow(version('b a z*', '', moves, { basis: 'observed' })));
    expect(of.main[0].stages).toEqual(['b']);
  });

  it('fills the last circle from older versions when the newest has no final stage', () => {
    const of = layout(flow(version('a z*', 'a>z'), version('a b', 'a>b', {}, { version: 2 })));
    expect(of.last).toMatchObject({ stages: ['z'], older: [] });
  });

  it('never places a newest stage by a route only an older version declares', () => {
    const of = layout(
      flow(
        version('a b z* n', 'a>b b>z a>n n>a'),
        version('a b z* n', 'a>b b>z b>n n>b', {}, { version: 2 }),
      ),
    );
    expect(places(of).side).toEqual(['n @ b #0']);
  });

  it('starts at the newest initial stage observed versions name', () => {
    const moves = { 'a>b': 1, 'b>a': 1, 'a>z': 1, 'b>z': 1 };
    const of = layout(
      flow(
        version('a b z*', '', moves, { basis: 'observed' }),
        version('b a z*', '', moves, { version: 2, basis: 'observed' }),
      ),
    );
    expect(of.main[0].stages).toEqual(['b']);
  });

  it('lists the routes only an older version declares', () => {
    const of = layout(
      flow(version('a z* old', 'a>z a>old old>z'), version('a z*', 'a>z', {}, { version: 2 })),
    );
    expect(neighbours(of, 's:old')).toEqual({
      cameFrom: [{ stage: 'a', count: null }],
      wentTo: [{ stage: 'z', count: null }],
    });
  });

  it('keeps recorded moves off the main path', () => {
    const of = layout(flow(version('a b c z*', 'a>b b>z a>c c>z', { 'a>c': 99, 'c>b': 99 })));
    expect(of.main.map((c) => c.stages[0])).toEqual(['a', 'b']);
  });
});

describe('unused stages', () => {
  const stages = 'a z* idle parked held n m';
  const edges = 'a>z a>idle a>parked a>held a>n n>m m>a';

  it('leaves out a side stage with no open task and no recorded move, and names it', () => {
    const of = layout(
      flow(version(stages, edges, { 'a>parked': 1, 'a>n': 1 }, { waiting: { held: 2 } })),
    );
    expect(of.unused).toEqual(['idle']);
    expect(of.side.map((c) => [c.stages.join(' '), c.order])).toEqual([
      ['held', 0],
      ['n m', 1],
      ['parked', 2],
    ]);
  });

  it('shows every stage when nothing has moved', () => {
    expect(layout(flow(version(stages, edges))).unused).toEqual([]);
  });
});

describe('notes', () => {
  const note = (stages: string, edges: string, stage: string) => {
    const { fromAnywhere, wayOut } = side(layout(flow(version(stages, edges))), stage);
    return { fromAnywhere, wayOut };
  };

  it('says when only a wildcard enters', () => {
    expect(note('a z* n', 'a>z *>n a>a', 'n')).toEqual({ fromAnywhere: true, wayOut: null });
    expect(note('a z* n', 'a>z *>n a>n', 'n').fromAnywhere).toBe(false);
  });

  it('says so of a joined pair that only a wildcard enters', () => {
    expect(note('a z* s r', 'a>z *>s s>r r>s', 's').fromAnywhere).toBe(true);
  });

  it('goes back to a level or higher main stage, else on', () => {
    const stages = 'a b c z* n';
    expect(note(stages, 'a>b b>c c>z b>n n>b', 'n').wayOut).toEqual({ stage: 'b', back: true });
    expect(note(stages, 'a>b b>c c>z a>n n>c', 'n').wayOut).toEqual({ stage: 'c', back: false });
  });

  it('names the highest main stage of several ways out', () => {
    expect(note('a b c z* n', 'a>b b>c c>z b>n n>b n>a n>z', 'n').wayOut).toEqual({
      stage: 'a',
      back: true,
    });
  });

  it('names a final stage it leads to, before a side stage, and never as back', () => {
    expect(note('a b z* n o', 'a>b b>z a>n n>z n>o a>o', 'n').wayOut).toEqual({
      stage: 'z',
      back: false,
    });
    expect(note('a z* n', 'a>z *>n n>z', 'n').wayOut).toEqual({ stage: 'z', back: false });
  });

  it('names the nearest side stage by level, then name, when no other way out', () => {
    const stages = 'a b c z* n far near';
    const edges = 'a>b b>c c>z b>n a>far b>near n>far n>near far>a near>b';
    expect(note(stages, edges, 'n').wayOut).toEqual({ stage: 'near', back: false });
  });

  it('goes back to a side stage only when that stage is higher, else on', () => {
    expect(note('a z* n k m', 'a>z a>n n>k n>m', 'n').wayOut).toEqual({ stage: 'k', back: false });
    const pair = 'a>z a>n a>o n>o o>n';
    expect(note('a z* n o', pair, 'n').wayOut).toEqual({ stage: 'o', back: false });
    expect(note('a z* n o', pair, 'o').wayOut).toEqual({ stage: 'n', back: false });
    expect(note('a b z* n k', 'a>b b>z a>k b>n n>k', 'n').wayOut).toEqual({
      stage: 'k',
      back: true,
    });
  });

  it('places a stage beside the highest of the side stages that lead to it', () => {
    const of = layout(flow(version('a b c z* y m q', 'a>b b>c c>z a>y y>a b>m m>b y>q m>q')));
    expect(side(of, 'q').level).toBe(0);
  });

  it('places every stage a step reaches before taking the next step', () => {
    const routes = 'a>b b>z a>y y>a b>m m>b y>q m>r q>r';
    const of = layout(flow(version('a b z* y m q r', routes)));
    expect(side(of, 'r').level).toBe(1);
  });

  it('counts open tasks in stages that are now final', () => {
    expect(layout(load('reopened')).last?.stillOpen).toEqual([{ stage: 'shelved', count: 1 }]);
  });
});

describe('folding', () => {
  // A main path of `length` stages, m00 onwards, with a side stage beside m05.
  const long = (length: number) => {
    const names = Array.from({ length }, (_, i) => `m${String(i).padStart(2, '0')}`);
    const edges = names.map((n, i) => `${n}>${names[i + 1] ?? 'z'}`).join(' ');
    return layout(flow(version(`${names.join(' ')} z* n`, `${edges} m05>n n>m03`)));
  };
  const shown = (of: Layout) => of.main.map((c) => (c.fold ? c.stages : c.stages[0]));
  const names = (...ids: number[]) => ids.map((i) => `m${String(i).padStart(2, '0')}`);

  it('folds 3 or more empty stages, never the start or a kept one, and leaves 2', () => {
    // Empty: 0 to 3, 5 and 6, 8 to 11 (9 kept).
    const empty = new Set(names(0, 1, 2, 3, 5, 6, 8, 9, 10, 11));
    const of = fold(long(13), { ...MAP_FOLD, empty, keep: new Set(names(9)) });
    expect(shown(of)).toEqual(['m00', names(1, 2, 3), ...names(4, 5, 6, 7, 8, 9, 10, 11, 12)]);
  });

  it('moves side circles and lines with the folded rows', () => {
    const of = fold(long(13), { ...MAP_FOLD, empty: new Set(names(1, 2, 3, 4, 5)) });
    expect(side(of, 'n').level).toBe(1);
    expect(circleOf(of, 'm03')?.stages).toEqual(names(1, 2, 3, 4, 5));
    expect(linesFor(of, null).map((l) => `${l.from}>${l.to}`)).toContain('s:m00>s:m01');
  });

  it('keeps the last circle, and what is beside it, under the folded path', () => {
    const route = names(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10);
    const edges = route.map((n, i) => `${n}>${route[i + 1] ?? 'z'}`).join(' ');
    const long = layout(flow(version(`${route.join(' ')} z* n`, `${edges} z>n`)));
    const of = fold(long, { ...MAP_FOLD, empty: new Set(names(1, 2, 3)) });
    expect(of.main).toHaveLength(9);
    expect(of.last?.level).toBe(9);
    expect(side(of, 'n').level).toBe(9);
  });

  it.each([
    ['empty', [1, 2, 3], ['x #0', 'b #1']],
    ['busy', [], ['x #0', 'b #0']],
  ])('keeps the order of side circles when the rows between are %s', (_, ids, order) => {
    const route = names(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11);
    const edges = route.map((n, i) => `${n}>${route[i + 1] ?? 'z'}`).join(' ');
    const beside = 'm01>x x>m01 m02>b b>m02';
    const long = layout(flow(version(`${route.join(' ')} z* x b`, `${edges} ${beside}`)));
    const of = fold(long, { ...MAP_FOLD, empty: new Set(names(...ids)) });
    expect(of.side.map((c) => `${c.stages[0]} #${c.order}`)).toEqual(order);
  });

  it('folds the Map only past 10 stages', () => {
    const empty = new Set(names(1, 2, 3));
    expect(fold(long(10), { ...MAP_FOLD, empty }).main).toHaveLength(10);
    expect(fold(long(11), { ...MAP_FOLD, empty }).main).toHaveLength(9);
  });

  it('does not count a last circle that is not there', () => {
    const route = names(0, 1, 2, 3, 4, 5, 6, 7, 8);
    const edges = route.slice(1).map((n, i) => `${route[i]}>${n}`);
    const of = layout(flow(version(route.join(' '), edges.join(' '))));
    expect(of.last).toBeNull();
    expect(fold(of, { ...FLOW_FOLD, empty: new Set(names(1, 2, 3)) }).main).toHaveLength(9);
  });

  it('folds Flow past 9 circles, the last one included', () => {
    const empty = new Set(names(1, 2, 3));
    expect(fold(long(8), { ...FLOW_FOLD, empty }).main).toHaveLength(8);
    expect(fold(long(9), { ...FLOW_FOLD, empty }).main).toHaveLength(7);
  });
});

const drawn = (of: Layout, chosen: string | null = null) => {
  const stage = (key: string) => (key === 'last' ? of.last!.stages[0] : key.slice(2));
  return linesFor(of, chosen).map(
    (l) =>
      `${stage(l.from)}>${stage(l.to)} ${l.count}${l.back ? ' back' : ''}${l.chosen ? ' chosen' : ''}`,
  );
};

describe('lines', () => {
  const stages = 'a b c z* n';
  const edges = 'a>b b>c c>z a>n n>a';

  it('always draws the main path, with 0 where nobody has been', () => {
    const of = layout(flow(version(stages, edges, { 'a>b': 4 })));
    expect(drawn(of)).toEqual(['a>b 4', 'b>c 0', 'c>z 0']);
  });

  it('draws the busiest way into each side circle, however quiet', () => {
    const of = layout(flow(version(stages, edges, { 'a>b': 1000, 'a>n': 2, 'c>n': 3 })));
    expect(drawn(of)).toContain('c>n 3 back');
    expect(drawn(of).join()).not.toContain('a>n');
  });

  it('breaks a tie for the busiest way in by name', () => {
    const of = layout(
      flow(version('a b z* n', 'a>b b>z a>n', { 'a>b': 1000, 'b>n': 2, 'a>n': 2 })),
    );
    expect(drawn(of)).toEqual(['a>b 1000', 'a>n 2', 'b>z 0']);
  });

  it('does not send a line back between two side circles on one level', () => {
    const of = layout(flow(version('a z* m n', 'a>z a>m a>n', { 'm>n': 5, 'n>m': 5 })));
    expect(drawn(of)).toEqual(['a>z 0', 'm>n 5', 'n>m 5']);
  });

  it('draws any route with at least 12% of the busiest, and no less', () => {
    const of = layout(flow(version(stages, edges, { 'a>b': 1000, 'b>a': 120, 'c>a': 119 })));
    expect(drawn(of)).toContain('b>a 120 back');
    expect(drawn(of).join()).not.toContain('c>a');
  });

  it('draws the rest, marked, when an end is chosen', () => {
    const of = layout(flow(version(stages, edges, { 'a>b': 1000, 'c>a': 2 })));
    expect(drawn(of, 's:c')).toEqual([
      'a>b 1000',
      'b>c 0 chosen',
      'c>a 2 back chosen',
      'c>z 0 chosen',
    ]);
  });

  it('draws a move only a wildcard allowed between its real stages, never the wildcard', () => {
    const of = layout(flow(version(stages, `${edges} *>n`, { 'a>b': 5, 'c>n': 5, '*>n': 9 })));
    expect(drawn(of)).toEqual(['a>b 5', 'b>c 0', 'c>n 5 back', 'c>z 0']);
  });

  it('draws nothing for a move inside one circle or onto itself', () => {
    const of = layout(flow(version('a z* n m', 'a>z a>n n>m m>a', { 'n>m': 9, 'a>a': 9 })));
    expect(drawn(of, 's:n')).toEqual(['a>z 0']);
  });

  it('draws the path and the placing routes, without counts, when nothing has moved', () => {
    const of = layout(flow(version('a b z* n o p', 'a>b b>z a>n n>a a>o p>b')));
    expect(drawn(of)).toEqual(['a>b null', 'a>n null', 'a>o null', 'b>z null', 'p>b null back']);
  });

  it('draws the route that placed a circle step by step outward', () => {
    const of = layout(flow(version('a z* n o p', 'a>z a>n n>o n>p')));
    expect(drawn(of)).toEqual(['a>n null', 'a>z null', 'n>o null', 'n>p null']);
  });

  it('lines go back when they end higher, or level from a side circle', () => {
    const of = layout(flow(version(stages, edges, { 'a>n': 5, 'n>a': 5 })));
    expect(drawn(of)).toEqual(expect.arrayContaining(['a>n 5', 'n>a 5 back']));
  });

  it.each([
    ['level with it', 'a>z *>n n>z', 1],
    ['at the bottom', 'a>z *>n', 'bottom'],
  ])('never sends a line into the last circle back, from %s', (_, routes, level) => {
    const of = layout(flow(version('a z* n', routes, { 'a>n': 5, 'n>z': 5 })));
    expect(side(of, 'n').level).toBe(level);
    expect(drawn(of)).toContain('n>z 5');
  });
});

describe('came from and went to', () => {
  it('lists real stages, most first, then by name', () => {
    const of = layout(
      flow(
        version('a b c z* n m', 'a>b b>c c>z a>n n>m m>a', {
          'b>n': 2,
          'a>n': 2,
          'c>m': 7,
          'n>m': 50,
          'm>c': 1,
        }),
      ),
    );
    expect(neighbours(of, 's:n')).toEqual({
      cameFrom: [
        { stage: 'c', count: 7 },
        { stage: 'a', count: 2 },
        { stage: 'b', count: 2 },
      ],
      wentTo: [{ stage: 'c', count: 1 }],
    });
  });

  it('lists declared routes when nothing has moved, and no wildcard', () => {
    const of = layout(flow(version('a b z* n', 'a>b b>z a>n n>b *>n')));
    expect(neighbours(of, 's:b')).toEqual({
      cameFrom: [
        { stage: 'a', count: null },
        { stage: 'n', count: null },
      ],
      wentTo: [{ stage: 'z', count: null }],
    });
    expect(neighbours(of, 's:n').cameFrom).toEqual([{ stage: 'a', count: null }]);
  });
});
