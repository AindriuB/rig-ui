import { useMemo } from 'react';
import { useNow } from '../../lib';
import { filterTasks, inFlight, useStore } from '../../state';
import { Button } from '../../ui';
import { Lanes } from '../lanes';
import { FlowGraph } from './FlowGraph';
import './flow.css';

export const UNAVAILABLE_MESSAGE = 'Workflow graph needs rig-hq 0.3.0 (GET /v1/workflows)';

export function FlowPanel() {
  const workflows = useStore((s) => s.workflows);
  const selected = useStore((s) => s.workflow);
  const setWorkflow = useStore((s) => s.setWorkflow);
  const flowMode = useStore((s) => s.flowMode);
  const setFlowMode = useStore((s) => s.setFlowMode);
  const tasks = useStore((s) => s.tasks);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const setFocus = useStore((s) => s.setFocus);
  const now = useNow(1000);

  const graph = useMemo(() => {
    if (workflows === 'unavailable') return null;
    return workflows.find((w) => w.name === selected) ?? workflows[0] ?? null;
  }, [workflows, selected]);

  const kpis = useMemo(() => {
    if (!graph) return { inProgress: 0, fixLoopRate: 0, fix: 0, total: 0 };
    const s = useStore.getState();
    const visible = filterTasks(tasks.values(), filters, teams).filter(
      (t) => t.workflow.name === graph.name,
    );
    const fix = visible.filter((t) => t.rounds > 1).length;
    return {
      inProgress: visible.filter((t) => inFlight(s, t)).length,
      fixLoopRate: visible.length ? fix / visible.length : 0,
      fix,
      total: visible.length,
    };
  }, [graph, tasks, filters, teams]);

  if (workflows === 'unavailable') {
    return (
      <div data-testid="panel-flow" className="flow-panel">
        <p className="flow-unavailable">{UNAVAILABLE_MESSAGE}</p>
      </div>
    );
  }

  return (
    <div data-testid="panel-flow" className="flow-panel">
      <div className="flow-head">
        {workflows.length > 1 ? (
          <select
            className="flow-head-name"
            aria-label="Workflow"
            value={graph?.name ?? ''}
            onChange={(e) => setWorkflow(e.target.value)}
          >
            {workflows.map((w) => (
              <option key={w.name} value={w.name}>
                {w.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="flow-head-name">{graph?.name ?? 'No workflow'}</span>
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
      <div className="flow-body">
        {flowMode === 'byDeveloper' ? (
          <Lanes />
        ) : graph ? (
          <FlowGraph key={graph.name} graph={graph} now={now} />
        ) : null}
      </div>
    </div>
  );
}
