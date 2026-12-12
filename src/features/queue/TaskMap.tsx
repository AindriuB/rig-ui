import { taskGraph } from '../../state/workflows';
import { useRef, useState } from 'react';
import type { WorkflowGraph, TaskSummary, TransitionData } from '../../api/types';
import { resolveEdge } from '../../lib';
import { useStore, edgeId } from '../../state';
import { StateList } from '../flow/StateList';
import { FlowGraph } from '../flow/FlowGraph';
import { workflowLabel } from './model';

// Keep the definition's original edge weights for layout, even on a retry.
function project(graph: WorkflowGraph, current: string, transitions: TransitionData[]) {
  const edges = new Map<string, number>();
  const entries = new Map<string, number>();
  const states = new Set([current]);
  let missing = 0;
  for (const { from, to } of transitions) {
    states.add(from);
    states.add(to);
    entries.set(to, (entries.get(to) ?? 0) + 1);
    const edge = resolveEdge(graph, from, to);
    if (!edge) {
      missing++;
      continue;
    }
    const key = edgeId(edge.from, edge.to);
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  return { missing, trail: { step: current, states, edges, entries } };
}

export function TaskMap({
  task,
  transitions,
  partial,
}: {
  task: TaskSummary;
  transitions: TransitionData[];
  partial: boolean;
}) {
  const workflows = useStore((s) => s.workflows);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const definition = workflows === 'unavailable' ? undefined : taskGraph(workflows, task.workflow);
  if (!definition)
    return <p className="queue-context">Map unavailable for {workflowLabel(task.workflow)}</p>;
  const projected = open ? project(definition, task.state, transitions) : null;
  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Open workflow map
      </button>
      <dialog
        aria-label="Workflow map"
        className="queue-map"
        ref={dialog}
        onClose={() => setOpen(false)}
      >
        <header>
          <strong>
            {workflowLabel(task.workflow)} · {task.id}
          </strong>
          {projected && (
            <StateList
              graph={definition}
              counts={projected.trail.entries}
              current={task.state}
              partial={partial}
              hasUnmatchedTransitions={projected.missing > 0}
            />
          )}
          <button onClick={() => dialog.current?.close()}>Close map</button>
        </header>
        {projected && (
          <>
            <p>
              Current step · {task.state}. Counts show recorded transitions for this task. Arrows
              show possible routes only.
              {partial && ' History may be incomplete.'}
              {projected.missing > 0 && ' Some transitions have no matching route.'}
            </p>
            <FlowGraph graph={definition} trail={projected.trail} now={new Date(task.updated)} />
          </>
        )}
      </dialog>
    </>
  );
}
