import type { WorkflowGraph } from '../../../api/types';
import { isFixLoop, startState } from '../../../lib/workflow';

/** Geometry constants, ported from the design mockup's `layout()`. */
export const ROW = 60;
export const BH = 34;
export const HEAD = 34;
export const LANE = 22;
// A return count is up to 38 units wide. Leave a gap between adjacent
// badges and enough straight line for the arrowhead beside the spine.
const RETURN_LANE = 44;
const RETURN_INSET = 42;
const RETURN_MARGIN = 26;
export const BAR_W = 520;

export interface BusState {
  name: string;
  final: boolean;
  count?: number;
  action?: string;
  human?: boolean;
}

export interface BusEdge {
  /** A state name, or '*' for "from any state". */
  from: string;
  to: string;
  count: number;
  gate?: string;
}

/** What the layout needs. rig-hq's `WorkflowGraph` carries the required part. */
export interface BusInput {
  name: string;
  states: BusState[];
  edges: BusEdge[];
  /** Initial state when the contract provides it; otherwise derived. */
  initial?: string;
}

export interface BusOptions {
  barWidth?: number;
  /** Distance between row centres. Default `ROW`. */
  rowPitch?: number;
  /** Bar height. Default `BH`. */
  barHeight?: number;
}

export interface BusRow {
  state: string;
  index: number;
  /** Vertical centre of the row. */
  y: number;
  final: boolean;
  start: boolean;
  action?: string;
  human?: boolean;
}

export interface SpineEdge {
  id: string;
  from: string;
  to: string;
  dir: 'down' | 'up';
  offset: -1 | 0 | 1;
  count: number;
  gate?: string;
  rework: boolean;
  path: string;
}

export interface BusTap {
  from: string;
  count: number;
  gate?: string;
  rework: boolean;
  y: number;
  path: string;
}

export interface Bus {
  id: string;
  to: string;
  side: 'left' | 'right';
  lane: number;
  x: number;
  y0: number;
  y1: number;
  taps: BusTap[];
  arrowPath: string;
  total: number;
}

export interface BusGap {
  bus: string;
  x: number;
  y: number;
}

export interface BusStub {
  id: string;
  to: string;
  from: string[];
  count: number;
  gate?: string;
  path: string;
}

export interface BusLayout {
  rows: BusRow[];
  spine: SpineEdge[];
  buses: Bus[];
  gaps: BusGap[];
  stubs: BusStub[];
  loops: { state: string; count: number }[];
  routes: Map<string, string>;
  width: number;
  height: number;
  spineX: number;
  barX: number;
  barR: number;
}

export const edgeId = (from: string, to: string) => `${from}->${to}`;

/** rig-hq's graph as layout input. It has no gates, actions or wildcards yet. */
export function toBusInput(graph: WorkflowGraph): BusInput {
  return {
    name: graph.name,
    ...(graph.initial !== undefined && graph.states.some((s) => s.name === graph.initial)
      ? { initial: graph.initial }
      : {}),
    states: graph.states.map((s) => ({ name: s.name, final: s.final, count: s.count })),
    edges: graph.edges.map((e) => ({ from: e.from, to: e.to, count: e.count })),
  };
}

function asGraph(input: BusInput, edges: BusEdge[]): WorkflowGraph {
  return {
    name: input.name,
    version: null,
    ...(input.initial !== undefined ? { initial: input.initial } : {}),
    states: input.states.map((s) => ({ name: s.name, final: s.final, count: s.count ?? 0 })),
    edges: edges.map((e) => ({ from: e.from, to: e.to, count: e.count })),
  };
}

/**
 * Row order, after rig's drawGraph: the initial state, then the main path (the
 * longest simple path found within the search budget; ties prefer no way
 * out, then to the lower successor ranks). Remaining states follow in
 * depth-first preorder (from the initial state, then each `*` target), with the
 * first one that has edges both to and from the initial state hoisted above it.
 * Unreachable states come last by name. Successors: count descending, then name.
 */
function rowOrder(input: BusInput, edges: BusEdge[], initial: string | undefined): string[] {
  const names = input.states.map((s) => s.name);
  const succ = new Map<string, { to: string; count: number }[]>();
  for (const e of edges) {
    const list = succ.get(e.from) ?? [];
    list.push({ to: e.to, count: e.count });
    succ.set(e.from, list);
  }
  for (const list of succ.values()) {
    list.sort((a, b) => b.count - a.count || a.to.localeCompare(b.to));
  }
  const seen = new Set<string>();
  const pre: string[] = [];
  const visit = (u: string) => {
    if (seen.has(u)) return;
    seen.add(u);
    pre.push(u);
    for (const { to } of succ.get(u) ?? []) visit(to);
  };
  if (initial !== undefined) visit(initial);
  const starTargets = input.edges
    .filter((e) => e.from === '*')
    .map((e) => e.to)
    .sort();
  for (const t of starTargets) if (names.includes(t)) visit(t);
  const unreachable = names.filter((n) => !seen.has(n)).sort();
  if (initial === undefined) return [...pre, ...unreachable];

  let best: string[] = [];
  let bestRanks: number[] = [];
  const cur: string[] = [];
  const ranks: number[] = [];
  const onPath = new Set([initial]);
  const sink = (n: string) => (succ.get(n) ?? []).length === 0;
  const better = () => {
    if (cur.length !== best.length) return cur.length > best.length;
    if (cur.length === 0) return false;
    const sc = sink(cur[cur.length - 1]!);
    const sb = sink(best[best.length - 1]!);
    if (sc !== sb) return sc;
    for (let i = 0; i < cur.length; i++) {
      if (ranks[i] !== bestRanks[i]) return ranks[i]! < bestRanks[i]!;
    }
    return false;
  };
  // Enumerating every simple path can freeze a branching graph. Keep the
  // best spine found in deterministic successor order within this budget.
  // The preorder above still includes every state outside that spine.
  let remainingEdges = 20_000;
  const walkPath = (u: string) => {
    if (better()) {
      best = cur.slice();
      bestRanks = ranks.slice();
    }
    for (const [rank, { to }] of (succ.get(u) ?? []).entries()) {
      if (remainingEdges <= 0) break;
      remainingEdges--;
      if (onPath.has(to)) continue;
      onPath.add(to);
      cur.push(to);
      ranks.push(rank);
      walkPath(to);
      cur.pop();
      ranks.pop();
      onPath.delete(to);
    }
  };
  walkPath(initial);

  const rows = [initial, ...best];
  const inRows = new Set(rows);
  const rest = pre.filter((n) => !inRows.has(n));
  const has = (a: string, b: string) => (succ.get(a) ?? []).some((o) => o.to === b);
  const hoist = rest.findIndex((n) => has(initial, n) && has(n, initial));
  if (hoist >= 0) rows.unshift(...rest.splice(hoist, 1));
  return [...rows, ...rest, ...unreachable];
}

export function busLayout(input: BusInput, opts: BusOptions = {}): BusLayout {
  const barW = opts.barWidth ?? BAR_W;
  const pitch = opts.rowPitch ?? ROW;
  const bh = opts.barHeight ?? BH;
  const known = new Set(input.states.map((s) => s.name));
  const edges = input.edges.filter((e) => known.has(e.to) && (e.from === '*' || known.has(e.from)));
  const plain = edges.filter((e) => e.from !== '*');
  const initial = startState(asGraph(input, edges));
  const order = rowOrder(input, plain, initial).filter((n) => known.has(n));
  const rowOf = new Map(order.map((n, i) => [n, i]));
  const row = (s: string) => rowOf.get(s) ?? 0;
  const cy = (s: string) => HEAD + row(s) * pitch + bh / 2;
  const graph = asGraph(input, edges);
  const rework = (from: string, to: string) => isFixLoop(graph, from, to);
  const stateByName = new Map(input.states.map((s) => [s.name, s]));

  const rows: BusRow[] = order.map((state, index) => {
    const s = stateByName.get(state);
    const r: BusRow = {
      state,
      index,
      y: cy(state),
      final: s?.final ?? false,
      start: state === initial,
    };
    if (s?.action !== undefined) r.action = s.action;
    if (s?.human !== undefined) r.human = s.human;
    return r;
  });

  const pairs = new Set(plain.map((e) => edgeId(e.from, e.to)));
  const loops: { state: string; count: number }[] = [];
  const spineEdges: BusEdge[] = [];
  const byDest = new Map<string, BusEdge[]>();
  for (const e of plain) {
    if (e.from === e.to) loops.push({ state: e.from, count: e.count });
    else if (Math.abs(row(e.from) - row(e.to)) === 1) spineEdges.push(e);
    else byDest.set(e.to, [...(byDest.get(e.to) ?? []), e]);
  }

  type Draft = {
    dest: string;
    edges: BusEdge[];
    side: 'left' | 'right';
    lo: number;
    hi: number;
    span: number;
    lane: number;
  };
  const drafts: Draft[] = [...byDest.entries()].map(([dest, es]) => {
    const rs = es.map((e) => row(e.from)).concat(row(dest));
    const lo = Math.min(...rs);
    const hi = Math.max(...rs);
    return {
      dest,
      edges: es.slice().sort((a, b) => row(a.from) - row(b.from)),
      side: es.every((e) => row(e.from) > row(dest)) ? 'left' : 'right',
      lo,
      hi,
      span: hi - lo,
      lane: 0,
    };
  });
  for (const side of ['left', 'right'] as const) {
    drafts
      .filter((d) => d.side === side)
      .sort((a, b) => a.span - b.span || row(a.dest) - row(b.dest))
      .forEach((d, i) => (d.lane = i));
  }
  drafts.sort((a, b) => row(a.dest) - row(b.dest));

  const nl = drafts.filter((d) => d.side === 'left').length;
  const nr = drafts.length - nl;
  const stubEdges = edges.filter((e) => e.from === '*');
  const spineX = nl ? RETURN_MARGIN + (nl - 1) * RETURN_LANE + RETURN_INSET : 32;
  const barX = spineX + 16;
  const barR = barX + barW;
  const width = barR + 20 + nr * LANE + (stubEdges.length > 0 ? 150 : 24);
  const height = HEAD + order.length * pitch - (pitch - bh) + 10;
  const routes = new Map<string, string>();

  const spine: SpineEdge[] = spineEdges.map((e) => {
    const down = row(e.to) > row(e.from);
    const twoWay = pairs.has(edgeId(e.to, e.from));
    const offset = twoWay ? (down ? 1 : -1) : 0;
    const x = spineX + offset * 6;
    const path = `M${x} ${cy(e.from) + (down ? 10 : -10)} V${cy(e.to) + (down ? -11 : 11)}`;
    const id = edgeId(e.from, e.to);
    routes.set(id, path);
    const out: SpineEdge = {
      id,
      from: e.from,
      to: e.to,
      dir: down ? 'down' : 'up',
      offset: offset as -1 | 0 | 1,
      count: e.count,
      rework: rework(e.from, e.to),
      path,
    };
    if (e.gate !== undefined) out.gate = e.gate;
    return out;
  });

  const buses: Bus[] = drafts.map((d) => {
    const left = d.side === 'left';
    const x = left ? spineX - RETURN_INSET - d.lane * RETURN_LANE : barR + 20 + d.lane * LANE;
    const xEnd = left ? spineX - 10 : barR + 2;
    const xStart = left ? spineX - 9 : barR;
    const yd = cy(d.dest);
    const taps: BusTap[] = d.edges.map((e) => {
      const y = cy(e.from);
      const path = `M${xStart} ${y} H${x}`;
      routes.set(edgeId(e.from, e.to), `${path} V${yd} H${xEnd}`);
      const t: BusTap = { from: e.from, count: e.count, rework: rework(e.from, e.to), y, path };
      if (e.gate !== undefined) t.gate = e.gate;
      return t;
    });
    return {
      id: d.dest,
      to: d.dest,
      side: d.side,
      lane: d.lane,
      x,
      y0: HEAD + d.lo * pitch + bh / 2,
      y1: HEAD + d.hi * pitch + bh / 2,
      taps,
      arrowPath: `M${x} ${yd} H${xEnd}`,
      total: d.edges.reduce((n, e) => n + e.count, 0),
    };
  });

  const gaps: BusGap[] = [];
  for (const b of buses) {
    for (const o of buses) {
      if (o === b || o.side !== b.side || o.lane >= b.lane) continue;
      for (const t of b.taps) {
        if (t.y > o.y0 && t.y < o.y1) gaps.push({ bus: o.id, x: o.x, y: t.y });
      }
    }
  }

  const stubs: BusStub[] = stubEdges.map((e) => {
    const yd = cy(e.to);
    const path = `M${width - 140} ${yd} H${barR + 2}`;
    routes.set(edgeId('*', e.to), path);
    const s: BusStub = {
      id: e.to,
      to: e.to,
      from: order.filter((n) => n !== e.to && !stateByName.get(n)?.final),
      count: e.count,
      path,
    };
    if (e.gate !== undefined) s.gate = e.gate;
    return s;
  });

  return { rows, spine, buses, gaps, stubs, loops, routes, width, height, spineX, barX, barR };
}
