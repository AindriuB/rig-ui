import type { FeedItem, FlowSnapshot, FlowWorkflow } from '../../api/types';
import { sameWorkflow, workflowLabel } from '../../state/workflows';
import type { Place } from './changes';
import { deriveRings, type Ring } from './rings';
import { STATUSES } from './status';
import type { PageFilters } from './url';

export interface StripModel {
  /** Also the value of the `workflow` filter. */
  key: string;
  title: string;
  workflow: FlowWorkflow;
  rings: Ring[];
  offPath: { name: string; open: number }[];
  observed: boolean;
  open: number;
}

export interface Segment {
  key: string;
  className: string;
  count: number;
}

export interface RingFigures {
  count: number;
  segments: Segment[];
  note: string | null;
}

/** Most open work first. A chosen side state stays at zero, so it can still be cleared. */
export function buildStrips(
  workflows: readonly FlowWorkflow[],
  filters?: PageFilters,
): StripModel[] {
  return workflows
    .map((workflow) => {
      const { rings, offPath, observed } = deriveRings(workflow);
      const key = workflowLabel(workflow);
      return {
        key,
        title: workflow.name ? key : 'No workflow',
        workflow,
        rings,
        offPath: offPath
          .map((name) => ({ name, open: stateOf(workflow, name)?.open ?? 0 }))
          .filter(
            (state) =>
              state.open > 0 || (filters?.workflow === key && filters.states.includes(state.name)),
          ),
        observed,
        open: workflow.states.reduce((sum, state) => sum + state.open, 0),
      };
    })
    .sort((a, b) => b.open - a.open);
}

const stateOf = (workflow: FlowWorkflow, name: string) =>
  workflow.states.find((state) => state.name === name);

const counted = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

function ageOf(days: number) {
  return days % 7 === 0 ? counted(days / 7, 'week') : counted(days, 'day');
}

export function ringFigures(
  workflow: FlowWorkflow,
  ring: Ring,
  thresholds: FlowSnapshot['thresholds'],
): RingFigures {
  const states = ring.states.flatMap((name) => stateOf(workflow, name) ?? []);
  const total = (of: (state: (typeof states)[number]) => number) =>
    states.reduce((sum, state) => sum + of(state), 0);

  if (ring.kind === 'final') {
    const split =
      states.length > 1
        ? states.filter((s) => s.finished > 0).map((s) => `${s.finished} ${s.name}`)
        : [];
    const note = split.join(', ') || `last ${counted(thresholds.finishedDays, 'day')}`;
    return { count: total((s) => s.finished), segments: [], note };
  }

  const count = total((s) => s.open);
  // With no initial state from HQ the first ring is only a guess.
  if (ring.kind === 'initial' && workflow.initial !== null) {
    // Waiting here is normal, so no status is picked out.
    const old = workflow.oldInitial;
    return {
      count,
      segments: count ? [{ key: 'neutral', className: 'rs-neutral', count }] : [],
      note: old > 0 ? `${old} older than ${ageOf(thresholds.oldDays)}` : null,
    };
  }

  const segments = STATUSES.map((s) => ({ ...s, count: total((state) => state[s.count]) })).filter(
    (s) => s.count,
  );
  const urgent = segments.find((s) => s.key !== 'on_track');
  return {
    count,
    segments: segments.map(({ key, className, count }) => ({ key, className, count })),
    note: urgent ? `${urgent.count} ${urgent.label.toLowerCase()}` : null,
  };
}

const ringOf = (strip: StripModel, state: string) =>
  strip.rings.find((ring) => ring.states.includes(state));

/** A destination's ring label, or its own name off the path; null when strips disagree. */
export function labelFor(strips: readonly StripModel[]): (state: string) => string | null {
  return (state) => {
    const labels = new Set(
      strips
        .filter((strip) => stateOf(strip.workflow, state))
        .map((strip) => ringOf(strip, state)?.label ?? state),
    );
    return labels.size === 1 ? [...labels][0]! : null;
  };
}

/**
 * Whether a feed item is inside the repository, developer, team and workflow filters. Here the
 * developer is who made the event, HQ filters by the task's, so some counted moves are not drawn.
 */
export function inScope(
  item: FeedItem,
  filters: PageFilters,
  teamRepos: readonly string[] | undefined,
) {
  if (filters.repos.length && !filters.repos.includes(item.repo)) return false;
  if (filters.developers.length && !filters.developers.includes(item.developer)) return false;
  if (filters.workflow) {
    // HQ counts tasks without a workflow name in the unnamed strip, labelled " v<version>".
    const inside = item.workflow
      ? workflowLabel(item.workflow) === filters.workflow
      : /^ v\d+$/.test(filters.workflow);
    if (!inside) return false;
  }
  return !filters.team || !!teamRepos?.includes(item.repo);
}

/** Where a move is drawn. A side state leaves only its main-path ring touched. */
export function placer(strips: readonly StripModel[]): Place {
  return (item) => {
    if (item.event.kind !== 'transition') return null;
    const { from, to } = item.event.data;
    const named = item.workflow;
    const fits = strips.filter(
      (s) =>
        (!named || sameWorkflow(s.workflow, named)) &&
        stateOf(s.workflow, from) &&
        stateOf(s.workflow, to),
    );
    if (fits.length !== 1) return null;
    const strip = fits[0]!;
    const a = ringOf(strip, from);
    const b = ringOf(strip, to);
    const start = a ?? b;
    const end = b ?? a;
    if (!start || !end) return null;
    return {
      strip: strip.key,
      from: start.key,
      to: end.key,
      forward: strip.rings.indexOf(end) > strip.rings.indexOf(start),
      label: end.label,
    };
  };
}
