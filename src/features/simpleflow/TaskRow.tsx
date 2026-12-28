import type { TaskSummary } from '../../api/types';
import { formatAgo } from '../../lib/format';
import { StateChip } from '../../ui';
import { STATUSES } from './status';
import { taskHref } from './url';

/** Words for a reason key. `text` is HQ's, absent for a key that only the URL holds. */
export function reasonLabel(key: string, text?: string): string {
  const [kind, ...rest] = key.split(':');
  const subject = text ?? rest.join(':');
  if (kind === 'waiting_on') return `Waiting on ${subject || 'a person'}`;
  if (kind === 'human_action') return `Needs someone${subject && ` to ${subject}`}`;
  if (text) return text;
  if (kind === 'limit_reached') return 'Retry limit reached';
  if (kind === 'blocking_findings') return 'Open blocking findings';
  if (kind === 'inactive') return 'No recent activity';
  return key;
}

export function TaskRow({ task, readAt }: { task: TaskSummary; readAt: number }) {
  const status = STATUSES.find((s) => s.key === task.status);
  return (
    <li className="sf-row">
      <a className="sf-title" href={taskHref(task.repo, task.id)}>
        {task.title}
      </a>
      <span className="sf-meta">
        <span>{`${task.repo} · ${task.short}`}</span>
        <span>{task.workflow.name}</span>
        <StateChip state={task.state} />
        <span className={status?.className}>{status?.label ?? 'Finished'}</span>
        {task.reasons?.map((r) => (
          <span key={r.key}>{reasonLabel(r.key, r.text)}</span>
        ))}
        <span>{`Updated ${formatAgo(task.updated, new Date(readAt))}`}</span>
      </span>
    </li>
  );
}
