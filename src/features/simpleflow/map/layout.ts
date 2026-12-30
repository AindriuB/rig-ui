import { mainPath } from '../rings';

export interface MapVersion {
  version: number;
  basis: 'declared' | 'observed';
  initial: string | null;
  states: readonly {
    name: string;
    declared: boolean;
    final: boolean;
    open: number;
    finished: number;
  }[];
  edges: readonly { from: string; to: string }[];
  moves: readonly { from: string; to: string; count: number }[];
}

export interface WorkflowMap {
  name: string;
  versions: readonly MapVersion[];
}

export type Level = number | 'bottom';

export interface Circle {
  key: string;
  stages: string[];
  level: Level;
  order: number;
  fold?: boolean;
}

export interface SideCircle extends Circle {
  fromAnywhere: boolean;
  wayOut: { stage: string; back: boolean } | null;
}

export interface LastCircle extends Circle {
  older: string[];
  stillOpen: { stage: string; count: number }[];
}

export interface Route {
  from: string;
  to: string;
}

/** Routes, moves and the three kinds of line pair are all in real stage names. */
export interface Layout {
  basedOnActivity: boolean;
  version: number | null;
  main: Circle[];
  last: LastCircle | null;
  side: SideCircle[];
  unused: string[];
  moves: (Route & { count: number })[];
  routes: Route[];
  spine: Route[];
  placedBy: Route[];
}

export interface Line {
  from: string;
  to: string;
  count: number | null;
  back: boolean;
  chosen: boolean;
}

export interface Neighbour {
  stage: string;
  count: number | null;
}

export interface FoldRule {
  limit: number;
  countLast: boolean;
}

export const FLOW_FOLD: FoldRule = { limit: 9, countLast: true };
export const MAP_FOLD: FoldRule = { limit: 10, countLast: false };

const LAST = 'last';
const WILDCARD = '*';

// Code point order, so every browser gives the same result.
function byName(a: string, b: string): number {
  const left = Array.from(a, (c) => c.codePointAt(0)!);
  const right = Array.from(b, (c) => c.codePointAt(0)!);
  const differs = left.findIndex((point, i) => point !== right[i]);
  if (differs === -1) return left.length - right.length;
  return differs < right.length ? left[differs] - right[differs] : 1;
}

const byRoute = (a: Route, b: Route) => byName(a.from, b.from) || byName(a.to, b.to);
const routeKey = ({ from, to }: Route) => JSON.stringify([from, to]);

/** Each route between two known stages once, in name order. */
function distinct(edges: readonly Route[], known: ReadonlyMap<string, boolean>): Route[] {
  const found = new Map<string, Route>();
  for (const { from, to } of edges) {
    if (from !== to && known.has(from) && known.has(to)) {
      found.set(routeKey({ from, to }), { from, to });
    }
  }
  return [...found.values()].sort(byRoute);
}

const wildcardTargets = (edges: readonly Route[]) =>
  new Set(edges.filter((e) => e.from === WILDCARD).map((e) => e.to));

/**
 * Joins side stages: two units become one when the first's only route goes to the second and
 * the second's only way in is the first. Routes inside a unit do not count.
 */
function join(pool: string[], routes: Route[], wildcards: Set<string>): string[][] {
  let units = pool.map((stage) => [stage]);
  for (;;) {
    const unitOf = new Map(units.flatMap((unit) => unit.map((stage) => [stage, unit] as const)));
    const out = new Map(units.map((unit) => [unit, new Set<string | string[]>()]));
    const into = new Map(units.map((unit) => [unit, new Set<string | string[]>()]));
    for (const { from, to } of routes) {
      const a = unitOf.get(from);
      const b = unitOf.get(to);
      if (a === b) continue;
      if (a) out.get(a)!.add(b ?? to);
      if (b) into.get(b)!.add(a ?? from);
    }

    const next = new Map<string[], string[]>();
    for (const unit of units) {
      const [only, second] = out.get(unit)!;
      if (Array.isArray(only) && second === undefined && into.get(only)!.size === 1) {
        next.set(unit, only);
      }
    }
    if (next.size === 0) return units;

    const followers = new Set(next.values());
    // Heads of open chains first. What is left is closed, and starts at a stage a wildcard
    // leads into, else at the first name.
    const first = (unit: string[]) => [...unit].sort(byName)[0];
    const rank = (unit: string[]) => (unit.some((s) => wildcards.has(s)) ? 0 : 1);
    const starts = [
      ...units.filter((unit) => !followers.has(unit)),
      ...[...units].sort((a, b) => rank(a) - rank(b) || byName(first(a), first(b))),
    ];
    const taken = new Set<string[]>();
    const joined: string[][] = [];
    for (const start of starts) {
      const chain: string[] = [];
      for (let u: string[] | undefined = start; u && !taken.has(u); u = next.get(u)) {
        taken.add(u);
        chain.push(...u);
      }
      if (chain.length > 0) joined.push(chain);
    }
    units = joined;
  }
}

interface Placed {
  stages: string[];
  level: Level;
  /** The declared route that put the circle there. */
  by?: Route;
  routes: Route[];
  wildcards: Set<string>;
}

/** Places one set of side circles, beside the main path and then outward from those placed. */
function place(
  units: string[][],
  routes: Route[],
  wildcards: Set<string>,
  mainLevel: ReadonlyMap<string, number>,
  bottom: number,
  before: Placed[],
): Placed[] {
  const placed = [...before];
  const number = (level: Level) => (level === 'bottom' ? bottom : level);
  const add = (stages: string[], level: Level, by?: Route) =>
    placed.push({ stages, level, by, routes, wildcards });

  let waiting: string[][] = [];
  for (const unit of units) {
    const nearest = (near: 'from' | 'to', far: 'from' | 'to') =>
      routes
        .filter((r) => unit.includes(r[far]) && mainLevel.has(r[near]))
        .sort((a, b) => mainLevel.get(a[near])! - mainLevel.get(b[near])! || byRoute(a, b))[0];
    const fromMain = nearest('from', 'to');
    const by = fromMain ?? nearest('to', 'from');
    if (by) add(unit, mainLevel.get(fromMain ? by.from : by.to)!, by);
    else waiting.push(unit);
  }

  while (waiting.length > 0) {
    const holder = new Map(placed.flatMap((p) => p.stages.map((s) => [s, p] as const)));
    const step = waiting.flatMap((unit) => {
      const by = routes
        .filter((r) => unit.includes(r.to) && holder.has(r.from))
        .sort((a, b) => {
          const [left, right] = [holder.get(a.from)!, holder.get(b.from)!];
          return (
            number(left.level) - number(right.level) ||
            byName(left.stages[0], right.stages[0]) ||
            byRoute(a, b)
          );
        })[0];
      return by ? [{ unit, by, level: holder.get(by.from)!.level }] : [];
    });
    if (step.length === 0) break;
    for (const { unit, by, level } of step) add(unit, level, by);
    waiting = waiting.filter((unit) => !step.some((s) => s.unit === unit));
  }
  for (const unit of waiting) add(unit, 'bottom');
  return placed;
}

/** The way out a circle's note names: a main stage, else a final one, else a side stage. */
function wayOut(
  circle: Placed,
  mainLevel: ReadonlyMap<string, number>,
  finals: ReadonlySet<string>,
  sideLevel: ReadonlyMap<string, number>,
  own: number,
): SideCircle['wayOut'] {
  const targets = circle.routes
    .filter((r) => circle.stages.includes(r.from) && !circle.stages.includes(r.to))
    .map((r) => r.to);
  const main = targets
    .filter((t) => mainLevel.has(t) && !finals.has(t))
    .sort((a, b) => mainLevel.get(a)! - mainLevel.get(b)!)[0];
  if (main !== undefined) return { stage: main, back: mainLevel.get(main)! <= own };
  const final = targets.filter((t) => finals.has(t)).sort(byName)[0];
  if (final !== undefined) return { stage: final, back: false };
  const away = (stage: string) => Math.abs(sideLevel.get(stage)! - own);
  const side = targets.sort(
    (a, b) => away(a) - away(b) || sideLevel.get(a)! - sideLevel.get(b)! || byName(a, b),
  )[0];
  return side === undefined ? null : { stage: side, back: sideLevel.get(side)! <= own };
}

const levelNumber = (of: { main: unknown[] }, level: Level) =>
  level === 'bottom' ? of.main.length + 1 : level;

/** Side circles top down, those of one level in name order. */
function stacked(main: Circle[], side: SideCircle[]): SideCircle[] {
  const sorted = [...side].sort(
    (a, b) =>
      levelNumber({ main }, a.level) - levelNumber({ main }, b.level) ||
      byName(a.stages[0], b.stages[0]),
  );
  return numbered(sorted);
}

/** Numbers each level's circles from 0, in the order given. */
function numbered(sorted: SideCircle[]): SideCircle[] {
  return sorted.map((circle) => ({
    ...circle,
    order: sorted.filter((c) => c.level === circle.level).indexOf(circle),
  }));
}

/** The layout of all versions, or of one version alone. Counts never decide a place. */
export function layout(map: WorkflowMap, only?: number): Layout {
  const versions = map.versions
    .filter((v) => only === undefined || v.version === only)
    .sort((a, b) => a.version - b.version);
  const newest = versions.filter((v) => v.basis === 'declared').at(-1);

  // The newest definition that declares a stage says whether it is final, else the newest
  // version without a definition that lists it.
  const final = new Map<string, boolean>();
  const open = new Map<string, number>();
  const definitionsLast = [...versions].sort(
    (a, b) => Number(a.basis === 'declared') - Number(b.basis === 'declared'),
  );
  for (const v of definitionsLast) {
    for (const s of v.states) {
      if (s.declared || v.basis === 'observed') final.set(s.name, s.final);
      else if (!final.has(s.name)) final.set(s.name, false);
    }
  }
  for (const s of versions.flatMap((v) => v.states)) {
    open.set(s.name, (open.get(s.name) ?? 0) + s.open);
  }
  const names = [...final.keys()].sort(byName);

  const counted = new Map<string, Layout['moves'][number]>();
  for (const { from, to, count } of versions.flatMap((v) => v.moves)) {
    if (!final.has(from) || !final.has(to)) continue;
    const key = routeKey({ from, to });
    counted.set(key, { from, to, count: count + (counted.get(key)?.count ?? 0) });
  }
  const moves = [...counted.values()].sort(byRoute);

  // Without any definition, recorded moves stand in for declared routes.
  const own = new Set(newest ? newest.states.filter((s) => s.declared).map((s) => s.name) : names);
  const edges = newest ? newest.edges : distinct(moves, final);
  const routes = distinct(edges, final);
  const initial = newest
    ? newest.initial
    : (versions.filter((v) => v.initial !== null).at(-1)?.initial ?? null);
  const path = mainPath({
    name: map.name,
    version: newest?.version ?? 0,
    initial,
    basis: newest ? 'declared' : 'observed',
    states: names.filter((n) => own.has(n)).map((name) => ({ name, final: final.get(name)! })),
    edges,
  });

  const mainStages = path.filter((stage) => !final.get(stage));
  const main: Circle[] = mainStages.map((stage, i) => ({
    key: `s:${stage}`,
    stages: [stage],
    level: i,
    order: 0,
  }));
  const finals = new Set(names.filter((n) => final.get(n)));
  const mainLevel = new Map([
    ...mainStages.map((stage, i) => [stage, i] as const),
    ...[...finals].map((stage) => [stage, mainStages.length] as const),
  ]);
  const bottom = mainStages.length + 1;

  // Newest first, older after, so that an older version never changes a newest circle.
  const pool = names.filter((n) => !mainLevel.has(n));
  const rest = versions.filter((v) => v !== newest && v.basis === 'declared');
  const olderEdges = rest.flatMap((v) => v.edges);
  const olderRoutes = distinct(olderEdges, final);
  let placed: Placed[] = [];
  for (const [stages, pass, wildcards] of [
    [pool.filter((n) => own.has(n)), routes, wildcardTargets(edges)],
    [pool.filter((n) => !own.has(n)), olderRoutes, wildcardTargets(olderEdges)],
  ] as const) {
    const units = join(stages, pass, wildcards);
    placed = place(units, pass, wildcards, mainLevel, bottom, placed);
  }

  const sideLevel = new Map(
    placed.flatMap((p) =>
      p.stages.map((s) => [s, p.level === 'bottom' ? bottom : p.level] as const),
    ),
  );
  const touched = new Set(moves.flatMap((m) => [m.from, m.to]));
  const used = (stage: string) => touched.has(stage) || (open.get(stage) ?? 0) > 0;
  const shown = placed.filter((p) => moves.length === 0 || p.stages.some(used));
  const side = shown.map((circle) => ({
    key: `s:${circle.stages[0]}`,
    stages: circle.stages,
    level: circle.level,
    order: 0,
    fromAnywhere:
      circle.stages.some((s) => circle.wildcards.has(s)) &&
      !circle.routes.some((r) => circle.stages.includes(r.to) && !circle.stages.includes(r.from)),
    wayOut: wayOut(circle, mainLevel, finals, sideLevel, sideLevel.get(circle.stages[0])!),
  }));

  const ownFinals = [...finals].filter((n) => own.has(n));
  const otherFinals = [...finals].filter((n) => !own.has(n));
  const last: LastCircle | null =
    finals.size === 0
      ? null
      : {
          key: LAST,
          stages: ownFinals.length > 0 ? ownFinals : otherFinals,
          older: ownFinals.length > 0 ? otherFinals : [],
          level: main.length,
          order: 0,
          stillOpen: [...finals].flatMap((stage) => {
            const count = open.get(stage) ?? 0;
            return count > 0 ? [{ stage, count }] : [];
          }),
        };

  return {
    basedOnActivity: !newest,
    version: newest?.version ?? null,
    main,
    last,
    side: stacked(main, side),
    unused: placed
      .filter((p) => !shown.includes(p))
      .flatMap((p) => p.stages)
      .sort(byName),
    moves,
    routes: distinct(
      [...routes, ...olderRoutes.filter((r) => !own.has(r.from) || !own.has(r.to))],
      final,
    ),
    spine: path.slice(1).map((to, i) => ({ from: path[i], to })),
    placedBy: shown.flatMap((p) => (p.by ? [p.by] : [])),
  };
}

/**
 * Folds runs of 3 or more empty main-path stages when the line is over the limit. The start,
 * a kept stage and the last circle never fold.
 */
export function fold(
  of: Layout,
  {
    empty,
    keep = new Set(),
    limit,
    countLast,
  }: FoldRule & { empty: ReadonlySet<string>; keep?: ReadonlySet<string> },
): Layout {
  if (of.main.length + (countLast && of.last ? 1 : 0) <= limit) return of;
  const foldable = (circle: Circle, i: number) =>
    i > 0 && empty.has(circle.stages[0]) && !keep.has(circle.stages[0]);

  const main: Circle[] = [];
  const moved: number[] = [];
  for (let i = 0; i < of.main.length;) {
    let end = i;
    while (end < of.main.length && foldable(of.main[end], end)) end++;
    const folded = end - i >= 3;
    const stages = of.main.slice(i, folded ? end : i + 1).flatMap((c) => c.stages);
    for (let j = 0; j < stages.length; j++) moved[i + j] = main.length;
    main.push({ ...of.main[i], stages, level: main.length, ...(folded && { fold: true }) });
    i += stages.length;
  }
  const level = (was: Level): Level =>
    was === 'bottom' ? was : was === of.main.length ? main.length : moved[was];
  return {
    ...of,
    main,
    last: of.last && { ...of.last, level: main.length },
    // Not re-sorted where rows meet: traffic decides what folds, never the order.
    side: numbered(of.side.map((c) => ({ ...c, level: level(c.level) }))),
  };
}

const circles = (of: Layout): Circle[] => [...of.main, ...of.side, ...(of.last ? [of.last] : [])];

function holders(of: Layout): Map<string, Circle> {
  const found = new Map(circles(of).flatMap((c) => c.stages.map((s) => [s, c] as const)));
  for (const stage of of.last?.older ?? []) found.set(stage, of.last!);
  return found;
}

export function circleOf(of: Layout, stage: string): Circle | undefined {
  return holders(of).get(stage);
}

interface Pair {
  a: Circle;
  b: Circle;
  count: number;
}

/** The lines to draw with `chosen` as the key of the chosen circle, or none. */
export function linesFor(of: Layout, chosen: string | null): Line[] {
  const holder = holders(of);
  const pairOf = ({ from, to }: Route, count: number): Pair | undefined => {
    const [a, b] = [holder.get(from), holder.get(to)];
    return a && b && a !== b ? { a, b, count } : undefined;
  };
  const key = ({ a, b }: Pair) => routeKey({ from: a.key, to: b.key });

  const recorded = new Map<string, Pair>();
  for (const move of of.moves) {
    const pair = pairOf(move, move.count);
    if (!pair) continue;
    pair.count += recorded.get(key(pair))?.count ?? 0;
    recorded.set(key(pair), pair);
  }

  const counted = of.moves.length > 0;
  const drawn = new Map<string, Pair>();
  const draw = (pair: Pair | undefined) => {
    if (pair) drawn.set(key(pair), recorded.get(key(pair)) ?? pair);
  };
  for (const route of counted ? of.spine : [...of.spine, ...of.placedBy]) draw(pairOf(route, 0));

  const pairs = [...recorded.values()];
  for (const circle of of.side) {
    draw(
      pairs
        .filter((p) => p.b.key === circle.key)
        .sort((x, y) => y.count - x.count || byName(x.a.stages[0], y.a.stages[0]))[0],
    );
  }
  const busiest = pairs.reduce((most, p) => Math.max(most, p.count), 0);
  for (const pair of pairs) {
    const touches = pair.a.key === chosen || pair.b.key === chosen;
    if (touches || pair.count * 100 >= busiest * 12) draw(pair);
  }

  const isSide = (circle: Circle) => of.side.some((c) => c.key === circle.key);
  return [...drawn.values()]
    .sort((x, y) => byName(x.a.stages[0], y.a.stages[0]) || byName(x.b.stages[0], y.b.stages[0]))
    .map(({ a, b, count }) => {
      const [start, end] = [levelNumber(of, a.level), levelNumber(of, b.level)];
      return {
        from: a.key,
        to: b.key,
        count: counted ? count : null,
        back: b.key !== LAST && (end < start || (end === start && isSide(a) && !isSide(b))),
        chosen: a.key === chosen || b.key === chosen,
      };
    });
}

/** "Came from" and "Went to" for a circle: real stages, most moves first, then by name. */
export function neighbours(
  of: Layout,
  key: string,
): { cameFrom: Neighbour[]; wentTo: Neighbour[] } {
  const holder = holders(of);
  const counted = of.moves.length > 0;
  const list = (near: 'from' | 'to', far: 'from' | 'to'): Neighbour[] => {
    const found = new Map<string, number>();
    for (const route of counted ? of.moves : of.routes) {
      const other = holder.get(route[far]);
      if (holder.get(route[near])?.key !== key || !other || other.key === key) continue;
      const count = 'count' in route ? (route.count as number) : 0;
      found.set(route[far], (found.get(route[far]) ?? 0) + count);
    }
    return [...found]
      .sort(([a, x], [b, y]) => y - x || byName(a, b))
      .map(([stage, count]) => ({ stage, count: counted ? count : null }));
  };
  return { cameFrom: list('to', 'from'), wentTo: list('from', 'to') };
}
