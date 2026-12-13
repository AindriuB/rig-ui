import { useMemo, useState } from 'react';
import { useNow } from '../../lib';
import { filterTasks, inFlight, useStore, workflowScope } from '../../state';
import { Button } from '../../ui';
import { Lanes } from '../lanes';
import { workflowChoices, workflowLabel } from '../../state/workflows';
import { WorkflowSummary } from './WorkflowSummary';
import { StateList } from './StateList';
import { FlowGraph } from './FlowGraph';
import { Disclosure } from './Disclosure';
import './flow.css';
import './disclosure.css';

export const UNAVAILABLE_MESSAGE = 'Workflow graph needs rig-hq 0.3.0 (GET /v1/workflows)';

export function FlowPanel() {
  const workflows = useStore((s) => s.workflows);
  const truncated = useStore((s) => s.tasksTruncated);
  const selected = useStore((s) => s.queueWorkflow);
  const flowMode = useStore((s) => s.flowMode);
  const setFlowMode = useStore((s) => s.setFlowMode);
  const tasks = useStore((s) => s.tasks);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const setFocus = useStore((s) => s.setFocus);
  const now = useNow(1000);
  const [map, setMap] = useState(false);
  const [docked, setDocked] = useState(false);

  const choices = useMemo(
    () => workflowChoices(workflows === 'unavailable' ? [] : workflows, tasks.values(), truncated),
    [workflows, tasks, truncated],
  );
  const label = selected ?? choices.keys().next().value;
  const graph = label ? choices.get(label) : null;
  const showMap = map && graph && flowMode === 'combined';
  const visible = useMemo(
    () =>
      filterTasks(tasks.values(), filters, teams).filter(
        (t) => workflowLabel(t.workflow) === label,
      ),
    [tasks, filters, teams, label],
  );
  const stageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of visible) counts.set(task.state, (counts.get(task.state) ?? 0) + 1);
    return counts;
  }, [visible]);
  const kpis = useMemo(() => {
    const s = { workflows };
    const fix = visible.filter((t) => t.rounds > 1).length;
    return {
      inProgress: visible.filter((t) => inFlight(s, t)).length,
      fixLoopRate: visible.length ? fix / visible.length : 0,
      fix,
      total: visible.length,
    };
  }, [visible, workflows]);

  if (workflows === 'unavailable' && !label) {
    return (
      <div data-testid="panel-flow" className="flow-panel">
        <p className="flow-unavailable">{UNAVAILABLE_MESSAGE}</p>
      </div>
    );
  }

  return (
    <div
      data-testid="panel-flow"
      className="flow-panel"
      data-docked={docked}
      data-view={showMap ? 'map' : flowMode}
    >
      <div className="flow-head">
        {showMap && (
          <StateList
            graph={graph}
            counts={stageCounts}
            onSelect={(state) =>
              useStore
                .getState()
                .setSelection({ kind: 'state', workflow: workflowLabel(graph), state })
            }
          />
        )}
        {graph && flowMode === 'combined' && (
          <div className="flow-choice">
            <Button aria-pressed={!map} onClick={() => setMap(false)}>
              Stages
            </Button>
            <Button aria-pressed={map} onClick={() => setMap(true)}>
              Map
            </Button>
          </div>
        )}
        {choices.size > 1 || selected ? (
          <select
            className="flow-head-name"
            aria-label="Workflow"
            value={label}
            onChange={(e) =>
              useStore.setState((s) => workflowScope(s, e.target.value || undefined))
            }
          >
            <option value="">Default workflow</option>
            {selected && !choices.has(selected) && <option value={selected}>{selected}</option>}
            {[...choices.keys()].map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        ) : (
          <span className="flow-head-name">{label ?? 'No workflow'}</span>
        )}
        <div
          className="flow-kpi"
          onMouseEnter={() => setFocus({ kind: 'kpi', kpi: 'in-progress' })}
          onMouseLeave={() => setFocus({ kind: 'none' })}
        >
          In progress · <strong data-testid="flow-kpi-in-progress">{kpis.inProgress} tasks</strong>
        </div>
        <div
          className="flow-kpi"
          onMouseEnter={() => setFocus({ kind: 'kpi', kpi: 'fix-loop' })}
          onMouseLeave={() => setFocus({ kind: 'none' })}
        >
          In a fix loop ·{' '}
          <strong data-testid="flow-kpi-fix-loop">
            {Math.round(kpis.fixLoopRate * 100)}% ({kpis.fix} of {kpis.total} tasks)
          </strong>
        </div>
        <button
          className="flow-dock"
          onBlur={(e) => {
            // The dock control disappears when the dashboard has room again.
            if (!e.relatedTarget && !e.currentTarget.getClientRects().length) {
              e.currentTarget.parentElement
                ?.querySelector<HTMLElement>('.flow-switch [aria-pressed="true"]')
                ?.focus();
            }
          }}
          onClick={() => setDocked(!docked)}
        >
          {docked ? 'Expand workflow' : 'Dock workflow'}
        </button>
        <div className="flow-switch" role="group" aria-label="Flow mode">
          <Button
            aria-pressed={flowMode === 'combined'}
            variant={flowMode === 'combined' ? 'primary' : 'default'}
            onClick={() => setFlowMode('combined')}
          >
            Combined
          </Button>
          <Button
            aria-pressed={flowMode === 'byDeveloper'}
            variant={flowMode === 'byDeveloper' ? 'primary' : 'default'}
            onClick={() => setFlowMode('byDeveloper')}
          >
            By developer
          </Button>
        </div>
      </div>
      {label && <WorkflowSummary tasks={visible} workflow={label} now={now.getTime()} />}
      <div className="flow-body">
        {flowMode === 'byDeveloper' && <Lanes scope={label} />}
        {showMap && <FlowGraph key={label} graph={graph} now={now} />}
        {label ? (
          <Disclosure
            key={'stages-' + label}
            workflow={label}
            graph={graph ?? null}
            tasks={visible}
            now={now}
            hidden={!!showMap || flowMode !== 'combined'}
            unavailable={
              graph
                ? undefined
                : workflows === 'unavailable'
                  ? UNAVAILABLE_MESSAGE
                  : truncated
                    ? 'Map history unavailable until all versions can be checked.'
                    : 'No separate map for this workflow version.'
            }
          />
        ) : (
          <p>No loaded tasks match this scope.</p>
        )}
      </div>
    </div>
  );
}
