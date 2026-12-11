import { useState } from 'react';
import { useStore } from '../../state';
import { saveView, useViews } from '../reports/views';
import { workflowLabel } from './model';

function unique(values: string[]) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function Controls({
  expanded,
  onExpand,
}: {
  expanded: boolean;
  onExpand: (value: boolean) => void;
}) {
  const tasks = useStore((s) => s.tasks);
  const teams = useStore((s) => s.teams);
  const filters = useStore((s) => s.filters);
  const set = useStore((s) => s.setFilters);
  const workflow = useStore((s) => s.queueWorkflow);
  const grouped = useStore((s) => s.groupSteps);
  const views = useViews();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const list = [...tasks.values()];
  const options = {
    repos: unique(list.map((t) => t.repo)),
    developers: unique(list.flatMap((t) => t.developers)),
    states: unique(list.map((t) => t.state)),
  };
  const labels = { repos: 'Repo', developers: 'Involving', states: 'Step' };
  const changeWorkflow = (value: string) =>
    useStore.setState({ queueWorkflow: value || undefined });
  const chips: { label: string; remove: () => void }[] = [];
  if (workflow) chips.push({ label: workflow, remove: () => changeWorkflow('') });
  if (filters.team)
    chips.push({ label: 'Team ' + filters.team, remove: () => set({ team: undefined }) });
  const keys = ['repos', 'developers', 'states'] as const;
  for (const key of keys)
    for (const value of filters[key]) {
      chips.push({
        label: labels[key] + ' ' + value,
        remove: () => set({ [key]: filters[key].filter((x) => x !== value) }),
      });
    }
  return (
    <>
      <div className="queue-tools queue-primary">
        <label>
          Workflow
          <select value={workflow ?? ''} onChange={(e) => changeWorkflow(e.target.value)}>
            <option value="">All workflows</option>
            {unique([
              ...list.map((t) => workflowLabel(t.workflow)),
              ...(workflow ? [workflow] : []),
            ]).map((w) => (
              <option key={w}>{w}</option>
            ))}
          </select>
        </label>
        <label>
          Group by
          <select
            value={grouped ? 'step' : 'none'}
            onChange={(e) => useStore.setState({ groupSteps: e.target.value === 'step' })}
          >
            <option value="none">None</option>
            <option value="step">Step</option>
          </select>
        </label>
      </div>
      <details
        className="queue-filters"
        open={expanded}
        onToggle={(e) => onExpand(e.currentTarget.open)}
      >
        <summary>Filters and saved views</summary>
        <div className="queue-tools queue-primary">
          <label>
            Team
            <select
              value={filters.team ?? ''}
              onChange={(e) => set({ team: e.target.value || undefined })}
            >
              <option value="">All teams</option>
              {unique([...teams.map((t) => t.name), ...(filters.team ? [filters.team] : [])]).map(
                (team) => (
                  <option key={team}>{team}</option>
                ),
              )}
            </select>
          </label>
          {keys.map((key) => (
            <label key={key}>
              {labels[key]}
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) set({ [key]: [...filters[key], e.target.value] });
                }}
              >
                <option value="">Add filter…</option>
                {options[key].map((v) => (
                  <option key={v} disabled={filters[key].includes(v)}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="queue-tools queue-primary">
          <label>
            Saved views
            <select
              value=""
              onChange={(e) => {
                const v = views.find((view) => view.id === e.target.value);
                if (v) {
                  useStore.setState({
                    filters: v.filters,
                    flowMode: v.flowMode,
                    queueMode: v.queueMode ?? 'all',
                    groupSteps: v.groupSteps,
                    queueWorkflow: v.queueWorkflow,
                  });
                  setMessage('Applied ' + v.name);
                }
              }}
            >
              <option value="">Choose a view…</option>
              {views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const { flowMode, queueWorkflow, groupSteps, queueMode } = useStore.getState();
              const error = saveView(name, {
                filters,
                flowMode,
                queueWorkflow,
                groupSteps,
                queueMode,
                portalTab: 'flow',
              });
              setMessage(error ?? 'Saved ' + name.trim());
              if (!error) setName('');
            }}
          >
            <label>
              View name
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <button>Save view</button>
          </form>
        </div>
        {message && <p role="status">{message}</p>}
      </details>
      {chips.length > 0 && (
        <div className="queue-scope">
          {chips.map((c) => (
            <button key={c.label} aria-label={'Remove ' + c.label} onClick={c.remove}>
              {c.label} ×
            </button>
          ))}
          <button
            onClick={() => {
              useStore.getState().clearFilters();
              changeWorkflow('');
            }}
          >
            Clear filters
          </button>
        </div>
      )}
    </>
  );
}
