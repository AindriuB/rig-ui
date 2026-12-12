import { formatDuration } from '../../../lib';
import { taskKey, type WorkflowGraph } from '../../../api/types';
import { sameWorkflow } from '../../../state/workflows';
import type { AppState, StoredEvent } from '../../../state';
import type { RowModel, TipTarget } from './model';
import type { BusLayout } from '../bus';

export interface TipData {
  rows: Map<string, RowModel>;
  layout: BusLayout;
  count: (from: string, to: string, base: number) => number;
  events: StoredEvent[];
  graph: WorkflowGraph;
  tasks: AppState['tasks'];
}

export function Tooltip({
  target,
  x,
  y,
  data,
}: {
  target: TipTarget;
  x: number;
  y: number;
  data: TipData;
}) {
  const body = content(target, data);
  if (!body) return null;
  return (
    <div className="flow-tip" data-testid="flow-tip" style={{ left: x, top: y }}>
      {body}
    </div>
  );
}

function content(t: TipTarget, d: TipData) {
  if (t.kind === 'state') {
    const r = d.rows.get(t.state);
    if (!r) return null;
    if (r.final) {
      return (
        <>
          <b>{t.state}</b>
          <span>{r.count} done. This is the end of the flow.</span>
        </>
      );
    }
    return (
      <>
        <b>
          {t.state}: {r.count} {r.count === 1 ? 'task' : 'tasks'} here
        </b>
        <span>
          {r.oldestId !== null && r.waitSeconds !== null
            ? `The oldest, ${r.oldestId}, has waited ${formatDuration(r.waitSeconds)}.`
            : 'Nothing here right now.'}
        </span>
        <span>Click to see its tasks and routes.</span>
      </>
    );
  }
  if (t.kind === 'edge') {
    const base = baseCount(d.layout, t.from, t.to);
    const n = d.count(t.from, t.to, base.count);
    const latest = d.events.find(({ event, item }) => {
      if (
        !item.task ||
        event.kind !== 'transition' ||
        event.data.from !== t.from ||
        event.data.to !== t.to
      )
        return false;
      const task = d.tasks.get(taskKey(item.repo, item.task));
      return task && sameWorkflow(task.workflow, d.graph);
    });
    const gate = base.gate;
    return (
      <>
        <b>
          {t.from} → {t.to}
        </b>
        <span>
          {base.rework ? 'Sent back for fixes' : 'Taken'} {n} {n === 1 ? 'time' : 'times'}.
        </span>
        {gate !== undefined && <span>Gate: {gate}</span>}
        {latest && (
          <span>
            Latest: {latest.item.task ?? 'a task'} by {latest.item.developer}.
          </span>
        )}
      </>
    );
  }
  if (t.kind === 'bus') {
    const b = d.layout.buses.find((x) => x.to === t.to);
    if (!b) return null;
    const total = b.taps.reduce((n, x) => n + d.count(x.from, b.to, x.count), 0);
    return (
      <>
        <b>Bus into {t.to}</b>
        <span>
          From {b.taps.map((x) => `${x.from} (${d.count(x.from, b.to, x.count)})`).join(', ')}.
        </span>
        <span>{total} in total.</span>
      </>
    );
  }
  const s = d.layout.stubs.find((x) => x.to === t.to);
  if (!s) return null;
  return (
    <>
      <b>Any active state → {t.to}</b>
      <span>From {s.from.join(', ')}.</span>
      <span>Taken {d.count('*', s.to, s.count)} times.</span>
    </>
  );
}

function baseCount(layout: BusLayout, from: string, to: string) {
  const sp = layout.spine.find((e) => e.from === from && e.to === to);
  if (sp) return { count: sp.count, rework: sp.rework, gate: sp.gate };
  const tap = layout.buses.find((b) => b.to === to)?.taps.find((t) => t.from === from);
  return { count: tap?.count ?? 0, rework: tap?.rework ?? false, gate: tap?.gate };
}
