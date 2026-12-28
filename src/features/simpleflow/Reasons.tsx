import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { FlowReason, FlowSnapshot, TaskReason, TaskSummary } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { POLL_MS, TASKS_PER_REASON } from './constants';
import { tasks } from './Headline';
import { useHeldOrder } from './heldOrder';
import { RetryNotice } from './PageStates';
import { parseTaskFilters, taskHref, tasksHref, type PageFilters } from './url';
import { useSectionFocus } from './useSectionFocus';

export function reasonWords({ kind, text }: TaskReason) {
  if (kind === 'human_action') return `Needs someone to ${text}`;
  if (kind === 'waiting_on') return `Waiting on ${text}`;
  return text;
}

function ReasonTasks({
  reason,
  shown,
  epoch,
}: {
  reason: FlowReason;
  shown: PageFilters;
  epoch: number;
}) {
  const href = tasksHref({ ...shown, statuses: ['stuck'], reasons: [reason.key] });
  // `epoch` is the one `items` were read with, so their order holds until the next answer.
  const [result, setResult] = useState<{
    href?: string;
    epoch: number;
    items: TaskSummary[];
    failed: boolean;
  }>({ epoch, items: [], failed: false });
  const [attempt, setAttempt] = useState(0);
  // Numbers the reads, so a slow answer still shows unless a later one beat it.
  const reads = useRef({ href, started: 0, answered: 0 });
  // Read from the link, so the list and the link cannot use different filters.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // HQ can swap tasks without changing the count or wait, so read again after a while.
    const again = () => {
      if (!document.hidden) setAttempt((n) => n + 1);
    };
    const later = () => (timer = setTimeout(again, POLL_MS));
    // A hidden tab skips its read, so this is what starts them again.
    document.addEventListener('visibilitychange', again);
    const f = parseTaskFilters(href.slice(href.indexOf('?')));
    const read = ++reads.current.started;
    reads.current.href = href;
    api
      .getTasks({
        team: f.team,
        repo: f.repos,
        developer: f.developers,
        state: f.states,
        workflow: f.workflow,
        status: f.statuses,
        reason: f.reasons,
        with_status: true,
        limit: TASKS_PER_REASON,
      })
      .then(
        (page) => {
          if (href !== reads.current.href || read < reads.current.answered) return;
          reads.current.answered = read;
          setResult({ href, epoch, items: page.items, failed: false });
          // Only the newest read starts the next poll.
          if (live) later();
        },
        () => {
          if (!live) return;
          setResult((r) =>
            r.href === href ? { ...r, failed: true } : { href, epoch, items: [], failed: true },
          );
          later();
        },
      );
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', again);
    };
    // The count, wait and epoch are not sent: a change in one means read again.
  }, [href, reason.count, reason.since, epoch, attempt]);

  const current = result.href === href;
  const items = useHeldOrder(current ? result.items : [], (t) => `${t.repo}/${t.id}`, result.epoch);
  const retry = () => {
    // With no rows to keep, say Loading again; kept rows stay marked until a read succeeds.
    setResult((r) => (r.items.length ? r : { ...r, href: undefined, failed: false }));
    setAttempt((n) => n + 1);
  };
  const { target, box } = useSectionFocus<HTMLDivElement>();
  return (
    <div ref={target} className="sf-opened" tabIndex={-1} {...box}>
      {!current && <p role="status">Loading…</p>}
      {current && result.failed && (
        <RetryNotice message="Couldn’t load these tasks." onRetry={retry} />
      )}
      <ul>
        {items.map((task) => (
          <li key={`${task.repo}/${task.id}`}>
            <a href={taskHref(task.repo, task.id)}>{task.title}</a>
          </li>
        ))}
      </ul>
      <a href={href}>See all in Tasks</a>
    </div>
  );
}

export function Reasons({
  page,
  shown,
  epoch,
}: {
  page: FlowSnapshot;
  shown: PageFilters;
  epoch: number;
}) {
  const reasons = useHeldOrder(page.reasons, (r) => r.key, epoch);
  const [opened, setOpened] = useState<readonly string[]>([]);
  const toggle = (key: string) =>
    setOpened((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  const wait = (since: string | null) =>
    since
      ? `longest wait ${formatDuration((Date.parse(page.asOf) - Date.parse(since)) / 1000)}`
      : 'wait unknown';
  const { target, box } = useSectionFocus<HTMLHeadingElement>();
  if (!reasons.length) return null;
  return (
    <section className="sf-section" {...box}>
      <h2 ref={target} tabIndex={-1}>
        Why work is stuck
      </h2>
      <p className="sf-hint">Reasons can overlap</p>
      <ul className="sf-list">
        {reasons.map((reason) => {
          const expanded = opened.includes(reason.key);
          return (
            <li key={reason.key}>
              <button type="button" aria-expanded={expanded} onClick={() => toggle(reason.key)}>
                <span>{reasonWords(reason)}</span> <span>{tasks(reason.count)}</span>{' '}
                <span>{wait(reason.since)}</span>
              </button>
              {expanded && <ReasonTasks reason={reason} shown={shown} epoch={epoch} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
