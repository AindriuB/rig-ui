import type { TaskSummary } from '../../api/types';
import { orderStates } from '../../lib';
import { filterTasks, taskOwner, wipCount, type AppState } from '../../state';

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
  'tasks' | 'lastActor' | 'workflows' | 'workflow' | 'filters' | 'teams' | 'stateSince'
>;

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildLanes(s: Slice): LanesModel {
  // taskOwner, wipCount and finalStates read only the fields in Slice.
  const snap = s as AppState;
  const all = filterTasks(s.tasks.values(), s.filters, s.teams);
  let visible = all;
  let columns: string[];
  if (s.workflows === 'unavailable') {
    const names = [...new Set(all.map((t) => t.state))].sort(byName);
    columns = [
      ...names.filter((n) => !FALLBACK_LAST.includes(n)),
      ...FALLBACK_LAST.filter((n) => names.includes(n)),
    ];
  } else {
    const graph = s.workflows.find((w) => w.name === s.workflow) ?? s.workflows[0];
    columns = graph ? orderStates(graph) : [];
    if (graph) visible = all.filter((t) => t.workflow.name === graph.name);
    const extra = [...new Set(visible.map((t) => t.state))].filter((n) => !columns.includes(n));
    columns = [...columns, ...extra.sort(byName)];
  }

  const owned = new Map<string, TaskSummary[]>();
  for (const t of visible) {
    const o = taskOwner(snap, `${t.repo}/${t.id}`);
    const lane = o === 'unknown' ? UNASSIGNED : o;
    // A developer filter removes the other developers' lanes.
    if (s.filters.developers.length && !s.filters.developers.includes(lane)) continue;
    const list = owned.get(lane) ?? [];
    list.push(t);
    owned.set(lane, list);
  }
  const ids = [...owned.keys()].filter((k) => k !== UNASSIGNED).sort(byName);
  if (owned.has(UNASSIGNED)) ids.push(UNASSIGNED);
  const lanes = ids.map((id) => ({
    id,
    tasks: owned.get(id)!,
    wip: wipCount(snap, id === UNASSIGNED ? 'unknown' : id),
  }));
  return { columns, lanes };
}
