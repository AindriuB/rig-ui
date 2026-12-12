import { useMemo, useState, type FormEvent } from 'react';
import { formatAgo, formatDuration, useNow } from '../../lib';
import { PrChip, TrackerChip, useLinkConfig } from '../../links';
import { filterTasks, useStore, type AppState } from '../../state';
import { buildRows, csvFilename, csvOf, downloadCsv, TABLE_COLUMNS, type TaskRow } from './csv';
import { queueTasks } from '../queue/model';
import { deleteView, renameView, saveView, useViews, type SavedView } from './views';
import './reports.css';

export type { SavedView } from './views';

function useViewCounts(views: SavedView[]) {
  const tasks = useStore((s) => s.tasks);
  const teams = useStore((s) => s.teams);
  return useMemo(
    () =>
      new Map(
        views.map(
          (v) =>
            [v.id, queueTasks(filterTasks(tasks.values(), v.filters, teams), v).length] as const,
        ),
      ),
    [views, tasks, teams],
  );
}

function useApplyView() {
  const setFilters = useStore((s) => s.setFilters);
  const setFlowMode = useStore((s) => s.setFlowMode);
  const setPortalTab = useStore((s) => s.setPortalTab);
  return (v: SavedView) => {
    setFilters({
      team: v.filters.team,
      repos: [...v.filters.repos],
      developers: [...v.filters.developers],
      states: [...v.filters.states],
      from: undefined,
      to: undefined,
    });
    setFlowMode(v.flowMode);
    if (v.queueMode)
      useStore.setState({
        portalTab: 'flow',
        queueMode: v.queueMode,
        groupSteps: v.groupSteps,
        queueWorkflow: v.queueWorkflow,
      });
    else {
      useStore.setState({ queueWorkflow: v.queueWorkflow });
      setPortalTab(v.portalTab);
    }
  };
}

function useExportView() {
  const tasks = useStore((s) => s.tasks);
  const teams = useStore((s) => s.teams);
  const config = useLinkConfig();
  return (v: SavedView) => {
    const now = new Date();
    const list = queueTasks(filterTasks(tasks.values(), v.filters, teams), v);
    const rows = buildRows(useStore.getState(), list, config, now);
    downloadCsv(csvFilename(now, v.name), csvOf(rows));
  };
}

export function SavedViewsSection() {
  const views = useViews();
  const counts = useViewCounts(views);
  const apply = useApplyView();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { filters, flowMode, portalTab, queueWorkflow } = useStore.getState();
    const err = saveView(name, { filters, flowMode, portalTab, queueWorkflow });
    setError(err);
    if (!err) {
      setAdding(false);
      setName('');
    }
  };

  return (
    <div className="views" data-testid="saved-views">
      <ul className="explorer-list">
        {views.map((v) => (
          <li key={v.id}>
            <button type="button" className="explorer-row" onClick={() => apply(v)}>
              <span className="explorer-label">{v.name}</span>
              <span className="explorer-count">{counts.get(v.id) ?? 0}</span>
            </button>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="views-form" onSubmit={submit}>
          <input
            aria-label="View name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit">Save</button>
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setError(null);
            }}
          >
            Cancel
          </button>
          {error && (
            <p role="alert" className="views-error">
              {error}
            </p>
          )}
        </form>
      ) : (
        <button type="button" className="views-add" onClick={() => setAdding(true)}>
          Save current view
        </button>
      )}
    </div>
  );
}

function ViewRow({ view, count }: { view: SavedView; count: number }) {
  const apply = useApplyView();
  const exportView = useExportView();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(view.name);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err = renameView(view.id, name);
    setError(err);
    if (!err) setEditing(false);
  };

  return (
    <li className="views-item">
      {editing ? (
        <form className="views-form" onSubmit={submit}>
          <input
            aria-label={`Rename ${view.name}`}
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit">Save</button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setName(view.name);
              setError(null);
            }}
          >
            Cancel
          </button>
          {error && (
            <p role="alert" className="views-error">
              {error}
            </p>
          )}
        </form>
      ) : (
        <>
          <button type="button" className="views-name" onClick={() => apply(view)}>
            {view.name}
          </button>
          <span className="explorer-count">{count}</span>
          <button type="button" onClick={() => setEditing(true)}>
            Rename
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Delete the view "${view.name}"?`)) deleteView(view.id);
            }}
          >
            Delete
          </button>
          <button type="button" onClick={() => exportView(view)}>
            Export CSV
          </button>
        </>
      )}
    </li>
  );
}

export function ReportsPanel() {
  const views = useViews();
  const counts = useViewCounts(views);
  return (
    <div data-testid="panel-reports" className="reports">
      <h3 className="reports-heading">Saved views</h3>
      {views.length === 0 ? (
        <p className="reports-empty">No saved views. Save one from the explorer.</p>
      ) : (
        <ul className="views-list">
          {views.map((v) => (
            <ViewRow key={v.id} view={v} count={counts.get(v.id) ?? 0} />
          ))}
        </ul>
      )}
    </div>
  );
}

type SortKey = (typeof TABLE_COLUMNS)[number]['key'];
const collator = new Intl.Collator(undefined, { numeric: true });

function compare(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

const visible = (s: Pick<AppState, 'tasks' | 'filters' | 'teams'>) =>
  filterTasks(s.tasks.values(), s.filters, s.teams);

export function TasksPanel() {
  const tasks = useStore((s) => s.tasks);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const lastActor = useStore((s) => s.lastActor);
  const stateSince = useStore((s) => s.stateSince);
  const setSelection = useStore((s) => s.setSelection);
  const selection = useStore((s) => s.selection);
  const config = useLinkConfig();
  const now = useNow(30000);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);

  const queueWorkflow = useStore((s) => s.queueWorkflow);
  const rows = useMemo(() => {
    const list = queueTasks(visible({ tasks, filters, teams }), { queueWorkflow });
    const built = buildRows({ tasks, lastActor, stateSince }, list, config, now);
    if (!sort) return built;
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...built].sort((a, b) => sign * compare(a.values[sort.key]!, b.values[sort.key]!));
  }, [tasks, filters, teams, lastActor, stateSince, config, now, sort, queueWorkflow]);

  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s?.key === key && s.dir === 'asc' ? { key, dir: 'desc' } : { key, dir: 'asc' },
    );

  const select = (r: TaskRow) => setSelection({ kind: 'task', key: `${r.task.repo}/${r.task.id}` });

  const exportAll = () => {
    const at = new Date();
    downloadCsv(csvFilename(at), csvOf(rows));
  };

  return (
    <div data-testid="panel-tasks" className="tasks">
      <div className="tasks-bar">
        <span>{rows.length} tasks</span>
        <button type="button" onClick={exportAll}>
          Export CSV
        </button>
      </div>
      <table className="tasks-table">
        <thead>
          <tr>
            {TABLE_COLUMNS.map((c) => (
              <th
                key={c.key}
                scope="col"
                aria-sort={
                  sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
                }
              >
                <button type="button" onClick={() => toggleSort(c.key)}>
                  {c.label}
                  {sort?.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const key = `${r.task.repo}/${r.task.id}`;
            const selected = selection.kind === 'task' && selection.key === key;
            const v = r.values;
            return (
              <tr
                key={key}
                aria-selected={selected}
                tabIndex={0}
                onClick={() => select(r)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.target === e.currentTarget) select(r);
                }}
              >
                <td>{v.repo}</td>
                <td>{v.id}</td>
                <td>{v.slug}</td>
                <td>{v.title}</td>
                <td>{v.state}</td>
                <td>{v.workflow}</td>
                <td>{v.waitingOn}</td>
                <td onClick={(e) => e.stopPropagation()}>
                  <TrackerChip external={r.task.external} />
                </td>
                <td onClick={(e) => e.stopPropagation()}>
                  <PrChip repo={r.task.repo} pr={r.task.pr as never} />
                </td>
                <td>{v.rounds}</td>
                <td>{v.openFindings}</td>
                <td>{formatDuration(Number(v.timeInState))}</td>
                <td title={String(v.updated)}>{formatAgo(String(v.updated), now)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
