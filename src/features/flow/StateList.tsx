import { useMemo, useRef, useState } from 'react';
import type { WorkflowGraph } from '../../api/types';
import { outgoingRoutes, startState } from '../../lib/workflow';
import { workflowLabel } from '../../state/workflows';
import { Button } from '../../ui';

export function StateList({
  graph,
  counts,
  current,
  partial,
  hasUnmatchedTransitions,
  onSelect,
}: {
  graph: WorkflowGraph;
  counts: Map<string, number>;
  current?: string;
  partial?: boolean;
  hasUnmatchedTransitions?: boolean;
  onSelect?: (state: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const { start, incoming, outgoing } = useMemo(() => {
    const incoming = new Map<string, string[]>();
    for (const { name } of graph.states) incoming.set(name, []);
    for (const { from, to } of graph.edges) {
      incoming.get(to)?.push(from === '*' ? 'any active state (*)' : from);
    }
    return { start: startState(graph), incoming, outgoing: outgoingRoutes(graph) };
  }, [graph]);
  return (
    <>
      <Button
        className="flow-list-open"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        State list
      </Button>
      <dialog
        className="flow-list"
        aria-label="Workflow state list"
        ref={dialog}
        onClose={() => setOpen(false)}
      >
        <div className="flow-list-head">
          <strong>{workflowLabel(graph)}</strong>
          <Button onClick={() => dialog.current?.close()}>Close</Button>
        </div>
        <p>
          Expand a state to see declared transitions. Counts show{' '}
          {current === undefined ? 'matching tasks' : 'recorded arrivals for this task'}.
          {partial && ' History may be incomplete.'}
          {hasUnmatchedTransitions && ' Some transitions have no matching route.'}
        </p>
        {open &&
          graph.states.map(({ name, final }) => (
            <details key={name}>
              <summary>
                <strong>{name}</strong>
                {start === name && ' · start'}
                {final && ' · done'}
                {current === name && ' · current'} · {counts.get(name) ?? 0}
              </summary>
              <div>From · {incoming.get(name)?.join(', ') || 'None'}</div>
              <div>To · {[...outgoing.get(name)!.keys()].join(', ') || 'None'}</div>
              {onSelect && (
                <Button
                  onClick={() => {
                    onSelect(name);
                    dialog.current?.close();
                  }}
                >
                  Select {name}
                </Button>
              )}
            </details>
          ))}
      </dialog>
    </>
  );
}
