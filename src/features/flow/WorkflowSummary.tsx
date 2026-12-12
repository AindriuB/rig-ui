import type { TaskSummary } from '../../api/types';
import { useStore } from '../../state';
import { formatRoute } from '../../shell/routes';
import { attentionSummary } from '../queue/model';
import { useWorkflowChecks } from '../queue/useWorkflowChecks';

const labels = {
  blocked: 'Blocked steps',
  blocking: 'Blocking findings',
  reviews: 'Review requests',
  unknown: 'Unassessed',
  all: 'All tasks',
};
export function WorkflowSummary({
  tasks,
  workflow,
  now,
}: {
  tasks: TaskSummary[];
  workflow: string;
  now: number;
}) {
  const filters = useStore((s) => s.filters);
  const flowMode = useStore((s) => s.flowMode);
  const overviewQueue = useStore((s) => s.overviewQueue);
  const truncated = useStore((s) => s.tasksTruncated);
  const loaded = useStore((s) => s.tasksLoadedAt);
  const status = useStore((s) => s.streamStatus);
  useWorkflowChecks(tasks.some((t) => t.guidance !== undefined));
  const counts = attentionSummary(tasks, now);
  const scope = [
    filters.team && 'Team ' + filters.team,
    filters.repos.length && 'Repo ' + filters.repos.join(', '),
    filters.developers.length && 'Involving ' + filters.developers.join(', '),
    filters.states.length && 'State ' + filters.states.join(', '),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <nav aria-label="Workflow attention" className="flow-summary">
      {scope && <span className="flow-scope">{scope}</span>}
      {(['blocked', 'blocking', 'reviews', 'unknown', 'all'] as const).map((queueMode) => (
        <a
          key={queueMode}
          href={formatRoute({
            filters,
            flowMode,
            overviewQueue,
            queueWorkflow: workflow,
            queueMode,
            portalTab: 'flow',
            runTask: null,
          })}
        >
          {labels[queueMode]} <b>{counts[queueMode]}</b>
        </a>
      ))}
      {(truncated || counts.partial) && <strong>Partial results</strong>}
      {status !== 'live' && <span>Stream {status}</span>}
      {loaded > 0 && <span>Loaded {new Date(loaded).toLocaleTimeString()}</span>}
    </nav>
  );
}
