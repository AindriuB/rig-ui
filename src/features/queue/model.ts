import { workflowLabel } from '../../state/workflows';
import type { TaskSummary } from '../../api/types';
import type { AppState } from '../../state';
import { assessment, guidance } from './attention';

export type QueueSettings = Pick<AppState, 'queueMode' | 'queueWorkflow' | 'groupSteps'>;
export { workflowLabel };
export function queueTasks(tasks: TaskSummary[], settings: QueueSettings, now = Date.now()) {
  return tasks.filter((t) => {
    if (settings.queueWorkflow && workflowLabel(t.workflow) !== settings.queueWorkflow)
      return false;
    switch (settings.queueMode) {
      case 'blocking':
        return t.openBlocking > 0;
      case 'reviews':
        return Boolean(assessment(t)?.reviewRevision);
      case 'unknown':
        return !assessment(t) && !guidance(t, now);
      case 'mine':
        return assessment(t)?.waitingOnViewer === true;
      case 'blocked':
        return assessment(t)?.status === 'blocked' || Boolean(guidance(t, now)?.blockers.length);
      case 'attention': {
        const a = assessment(t);
        const g = guidance(t, now);
        return (
          g?.who === 'human' ||
          Boolean(g?.blockers.length) ||
          a?.status === 'waiting' ||
          a?.status === 'blocked'
        );
      }
      default:
        return true;
    }
  });
}

export function groupsFor(rows: TaskSummary[], grouped?: boolean) {
  if (!grouped) return [{ title: '', items: rows }];
  const groups = new Map<string, { title: string; items: TaskSummary[] }>();
  for (const t of rows) {
    const workflow = workflowLabel(t.workflow);
    const key = JSON.stringify([workflow, t.state]);
    const group = groups.get(key) ?? { title: workflow + ' · ' + t.state, items: [] };
    group.items.push(t);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { numeric: true }),
  );
}

// A task can be waiting on review and have multiple blockers simultaneously.
// Keep drill-down predicates identical to the queue and count each key once.
export function attentionSummary(tasks: TaskSummary[], now: number) {
  const unique = [...new Map(tasks.map((t) => [JSON.stringify([t.repo, t.id]), t])).values()];
  const count = (queueMode: QueueSettings['queueMode']) =>
    queueTasks(unique, { queueMode }, now).length;
  return {
    blocked: count('blocked'),
    blocking: count('blocking'),
    reviews: count('reviews'),
    unknown: count('unknown'),
    all: unique.length,
    partial: unique.some((t) => t.guidance !== undefined && guidance(t, now)?.partial !== false),
  };
}
