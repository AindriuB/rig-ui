import { graphFor, workflowLabel } from '../../state/workflows';
import type { TaskSummary } from '../../api/types';
import { orderStates } from '../../lib';
import { filterTasks, activityContributor, inFlight, type AppState } from '../../state';

export const UNASSIGNED = 'unassigned';
const FALLBACK_LAST = ['merged', 'done'];

export interface LaneData {
  /** Developer subject, or `unassigned`. */
  id: string;
  wip: number;
  tasks: TaskSummary[];
}

export interface LanesModel {
  columns: string[];
  lanes: LaneData[];
}

export type Slice = Pick<
  AppState,
  'tasks' | 'lastActor' | 'workflows' | 'queueWorkflow' | 'filters' | 'teams' | 'stateSince'
>;

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildLanes(s: Slice): LanesModel {
  // Group by activity for display only. Assignments require an explicit request.
  const snap = s as AppState;
  const all = filterTasks(s.tasks.values(), s.filters, s.teams);
  const graph = s.workflows === 'unavailable' ? undefined : graphFor(s.workflows, s.queueWorkflow);
  const scope = s.queueWorkflow ?? (graph && workflowLabel(graph));
  const visible = scope ? all.filter((t) => workflowLabel(t.workflow) === scope) : all;
  let columns: string[];
  if (s.workflows === 'unavailable') {
    const names = [...new Set(visible.map((t) => t.state))].sort(byName);
    columns = [
      ...names.filter((n) => !FALLBACK_LAST.includes(n)),
      ...FALLBACK_LAST.filter((n) => names.includes(n)),
    ];
  } else {
    columns = graph ? orderStates(graph) : [];

    const extra = [...new Set(visible.map((t) => t.state))].filter((n) => !columns.includes(n));
    columns = [...columns, ...extra.sort(byName)];
  }

  const byContributor = new Map<string, TaskSummary[]>();
  for (const t of visible) {
    const o = activityContributor(snap, `${t.repo}/${t.id}`);
    const contributor =
      s.filters.developers.length && !s.filters.developers.includes(o)
        ? (t.developers.find((d) => s.filters.developers.includes(d)) ?? o)
        : o;
    const lane = contributor === 'unknown' ? UNASSIGNED : contributor;
    // A developer filter removes the other developers' lanes.
    if (s.filters.developers.length && !s.filters.developers.includes(lane)) continue;
    const list = byContributor.get(lane) ?? [];
    list.push(t);
    byContributor.set(lane, list);
  }
  const ids = [...byContributor.keys()].filter((k) => k !== UNASSIGNED).sort(byName);
  if (byContributor.has(UNASSIGNED)) ids.push(UNASSIGNED);
  const lanes = ids.map((id) => ({
    id,
    tasks: byContributor.get(id)!,
    wip: byContributor.get(id)!.filter((t) => inFlight(snap, t) && t.state !== 'planned').length,
  }));
  return { columns, lanes };
}
