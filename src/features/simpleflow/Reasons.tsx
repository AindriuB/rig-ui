import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../api/client';
import type { FlowReason, FlowSnapshot, TaskReason, TaskSummary } from '../../api/types';
import { formatDuration } from '../../lib/format';
import { POLL_MS, TASKS_PER_REASON } from './constants';
import { tasks } from './Headline';
import { useHeldOrder } from './heldOrder';
import { RetryNotice } from './PageStates';
import { parseTaskFilters, taskHref, tasksHref, type PageFilters } from './url';

export function reasonWords({ kind, text }: TaskReason) {
  if (kind === 'human_action') return `Needs someone to ${text}`;
  if (kind === 'waiting_on') return `Waiting on ${text}`;
  return text;
}

/** If focus is inside when this is removed, moves it to the opened reason. */
function HandOnFocus({ children }: { children: ReactNode }) {
  const own = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = own.current!;
    return () => {
      if (el.contains(document.activeElement))
        el.closest<HTMLElement>('.sf-opened')?.focus({ preventScroll: true });
    };
  }, []);
  return <div ref={own}>{children}</div>;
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
          if (!live) return;
          setResult({ href, epoch, items: page.items, failed: false });
          later();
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
    // With no rows to keep, say Loading again.
    setResult((r) => ({ ...r, href: r.items.length ? r.href : undefined, failed: false }));
    setAttempt((n) => n + 1);
  };
  return (
    <div className="sf-opened" tabIndex={-1}>
      {!current && <p role="status">Loading…</p>}
      {current && result.failed && (
        <HandOnFocus>
          <RetryNotice message="Couldn’t load these tasks." onRetry={retry} />
        </HandOnFocus>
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
  if (!reasons.length) return null;
  return (
    <section>
      <h2>Why work is stuck</h2>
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
