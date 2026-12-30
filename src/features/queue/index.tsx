import { useLayoutEffect, useRef, useState } from 'react';
import { taskKey, type TaskKey, type TaskSummary } from '../../api/types';
import { formatAgo, formatDuration, useNow } from '../../lib';
import { PrChip, TrackerChip, type PrRef } from '../../links';
import { formatRoute } from '../../shell/routes';
import { refreshTasks, filterTasks, useStore, type AppState } from '../../state';
import { useTheme } from '../../theme';
import { Mark } from '../../ui';
import { DetailItem } from '../inspector/DetailItem';
import { byOrder, isTransition } from '../run/model';
import { useRun } from '../run/useRun';
import { TaskCost } from '../cost/TaskCost';
import { Controls } from './Controls';
import { groupsFor, queueTasks } from './model';
import { TaskMap } from './TaskMap';
import {
  assessment,
  guidance,
  enteredAt,
  evaluations,
  findingRank,
  recordedState,
} from './attention';
import { ReviewStatus } from './ReviewStatus';
import { useWorkflowChecks } from './useWorkflowChecks';
import { overviewHref } from './overviewRoute';
import './queue.css';

type Mode = NonNullable<AppState['queueMode']>;
const countLabel = (n: number) =>
  n === 1 ? '1 open blocking finding' : n + ' open blocking findings';

function Context({ task: t }: { task: TaskSummary }) {
  return (
    <span className="queue-context">
      {t.repo} / {t.id} · {t.workflow.name} v{t.workflow.version}
    </span>
  );
}

function Related({
  task,
  children,
  onOpen,
}: {
  task: TaskSummary;
  children: TaskSummary[];
  onOpen: (key: TaskKey) => void;
}) {
  const filters = useStore((s) => s.filters);
  const flowMode = useStore((s) => s.flowMode);
  const queueMode = useStore((s) => s.queueMode);
  const groupSteps = useStore((s) => s.groupSteps);
  const queueWorkflow = useStore((s) => s.queueWorkflow);
  const overviewQueue = useStore((s) => s.overviewQueue);
  const parent = useStore((s) =>
    task.parent ? s.tasks.get(taskKey(task.repo, task.parent)) : undefined,
  );
  const [blocking, setBlocking] = useState(false);
  const affected = children.filter((c) => c.openBlocking > 0);
  const link = (key: TaskKey, label: string, meta?: string) => (
    <a
      key={key}
      href={formatRoute({
        filters,
        flowMode,
        queueMode,
        groupSteps,
        queueWorkflow,
        overviewQueue,
        portalTab: 'run',
        runTask: key,
      })}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onOpen(key);
      }}
    >
      {label}
      {meta && <span>{meta}</span>}
    </a>
  );
  return (
    <section className="queue-related">
      {task.parent && (
        <>
          {link(taskKey(task.repo, task.parent), 'Parent · ' + (parent?.title || task.parent))}
          {!task.external && parent?.external && (
            <div>
              <TrackerChip external={parent.external} /> · via parent task
            </div>
          )}
        </>
      )}
      {children.length > 0 && (
        <>
          <h2>Child tasks ({children.length})</h2>
          <button aria-pressed={blocking} onClick={() => setBlocking(!blocking)}>
            {blocking
              ? 'Show all child tasks'
              : 'Show with blocking findings (' + affected.length + ')'}
          </button>
          {(blocking ? affected : children).map((c) =>
            link(
              taskKey(c.repo, c.id),
              c.id + ' · ' + c.title,
              c.state + ' · ' + countLabel(c.openBlocking),
            ),
          )}
        </>
      )}
    </section>
  );
}

export function WorkflowDecision({
  task,
  now,
  detail = false,
}: {
  task: TaskSummary;
  now: Date;
  detail?: boolean;
}) {
  const g = guidance(task, now.getTime());
  if (!g) return task.guidance === undefined ? null : <small>Workflow checks unavailable</small>;
  return (
    <span className="queue-decision">
      <strong>
        {g.who === 'human' ? 'Human action required' : 'Agent step'} ·{' '}
        {g.action.replace(/[-_]/g, ' ')}
      </strong>
      {g.blockers.slice(0, detail ? undefined : 1).map((b, i) => (
        <span key={i}>
          <span className="queue-alert">
            Move to {b.to} blocked · {b.reason}
          </span>
          <span>{b.next}</span>
        </span>
      ))}
      {!detail && g.blockers.length > 1 && (
        <span>
          +{g.blockers.length - 1} more {g.blockers.length === 2 ? 'blocker' : 'blockers'}
        </span>
      )}
      {g.partial && <span>Some checks could not be verified</span>}
    </span>
  );
}

export function Decision({
  task,
  now,
  detail = false,
}: {
  task: TaskSummary;
  now: Date;
  detail?: boolean;
}) {
  const a = assessment(task);
  if (!a) return null;
  const issues = a.checks?.filter((c) => c.status !== 'pass').length ?? 0;
  const wait = a.waitingSince ? (now.getTime() - Date.parse(a.waitingSince)) / 1000 : -1;
  return (
    <span className="queue-decision">
      <strong className={a.status === 'blocked' ? 'queue-alert' : ''}>{a.reason}</strong>
      {a.waitingOn && <span>Waiting on {a.waitingOn}</span>}
      {a.reviewRevision && (
        <ReviewStatus
          key={typeof a.headObservedAt === 'string' ? a.headObservedAt : undefined}
          task={task}
          detail={detail}
        />
      )}
      {issues > 0 && (
        <span className="queue-alert">
          {issues === 1 ? '1 check needs review' : issues + ' checks need review'}
        </span>
      )}
      {wait >= 0 && <span>Waiting for {formatDuration(wait)}</span>}
    </span>
  );
}

export function Details({
  id,
  onOpen,
  onRetry,
  overview = false,
  fromAttention = false,
}: {
  id: TaskKey;
  onOpen: (key: TaskKey) => void;
  onRetry?: () => void;
  overview?: boolean;
  fromAttention?: boolean;
}) {
  const run = useRun(id, overview);
  const stored = useStore((s) => s.tasks.get(id));
  const t = run?.detail ?? stored;
  const transitions = run?.events.filter(isTransition).sort(byOrder).reverse() ?? [];
  const now = useNow(t?.guidance !== undefined ? 2000 : 60000);
  const findings = run?.detail?.findings?.slice().sort((a, b) => findingRank(a) - findingRank(b));
  const decision =
    run?.detail && !run.detailFailed && (!stored || stored.state === run.detail.state)
      ? assessment(run.detail)
      : undefined;
  const state = t ? recordedState(run?.detail?.task, t.state) : undefined;
  const current =
    run?.detail && !run.detailFailed && !state?.incomplete
      ? guidance(run.detail, now.getTime())
      : undefined;
  const cleared =
    fromAttention &&
    current &&
    !current.partial &&
    current.who === 'agent' &&
    current.blockers.length === 0 &&
    t?.attention === undefined;
  const last = transitions[0];
  const fallback =
    t?.stateEnteredAt === undefined &&
    last &&
    last.v === 1 &&
    last.data.to === t?.state &&
    run?.detail &&
    !run.loading &&
    !run?.failedPage &&
    !run?.truncated &&
    !state?.incomplete &&
    !run?.detailFailed &&
    Date.parse(last.time) <= now.getTime()
      ? last.time
      : undefined;
  const entry = t && (enteredAt(t, now) ?? fallback);
  const claim = !run?.detailFailed && !state?.incomplete && state?.claim;
  const checks = evaluations(run?.events.slice().sort(byOrder).reverse() ?? [], state?.evals);
  const evidence =
    decision?.evidenceEventId && checks.find((c) => c.eventId === decision.evidenceEventId);
  const findingHeading = useRef<HTMLHeadingElement>(null);
  const evidenceRows = useRef(new Map<string, HTMLLIElement>());
  return (
    <>
      <h1 tabIndex={-1}>{t?.title ?? id}</h1>
      {onRetry && (run?.failedPage || run?.detailFailed) && (
        <button onClick={onRetry}>Retry task and history</button>
      )}
      {t && (
        <>
          <Context task={t} />
          <section className="queue-summary">
            {cleared && (
              <p role="status">
                No longer needs attention. Return to Overview and show updates to refresh the list.
              </p>
            )}
            <strong>{t.state}</strong>
            {entry && <span> · Entered {formatAgo(entry, now)}</span>}
            {decision && <Decision task={t} now={now} detail />}
            {run?.detail &&
            !run.detailFailed &&
            !state?.incomplete &&
            (!stored || stored.state === t.state) ? (
              <WorkflowDecision task={t} now={now} detail />
            ) : (
              t.guidance !== undefined && <small>Workflow checks unavailable</small>
            )}
            {!decision &&
              run?.detail &&
              (stored?.attention !== undefined || t.attention !== undefined) && (
                <p role="status">Current assessment unavailable.</p>
              )}
            {decision?.reviewRevision && (
              <>
                <p>
                  Requested revision · <code>{decision.reviewRevision}</code>
                </p>
                {decision.checks?.length ? (
                  <>
                    <strong>Checks at request time</strong>
                    <ul className="queue-checks">
                      {decision.checks.map((check, i) => {
                        const result = checks.find(
                          (c) => c.id === check.evalId && c.stage === check.stage,
                        );
                        return (
                          <li key={i}>
                            {check.stage} ·{' '}
                            <span className={check.status === 'pass' ? '' : 'queue-alert'}>
                              {
                                {
                                  pass: 'Passed',
                                  fail: 'Failed',
                                  stale: 'Different revision',
                                  missing: 'No result',
                                }[check.status]
                              }
                            </span>
                            {result && (
                              <>
                                {' '}
                                <button
                                  aria-label={'View ' + check.stage + ' result'}
                                  onClick={() => evidenceRows.current.get(result.id)?.focus()}
                                >
                                  View result
                                </button>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </>
                ) : (
                  <p>No check summary available for this request.</p>
                )}
              </>
            )}
            {decision?.head && !decision.reviewRevision && (
              <p>
                Branch head · <code>{decision.head}</code>
              </p>
            )}
            {decision?.next && <p>Next step · {decision.next}</p>}
            {claim && (
              <p>
                Claim recorded by {claim.actor} · {formatAgo(claim.since, now)}
              </p>
            )}
            {state?.reason && <p>Recorded reason · {state.reason}</p>}
            {state?.sha && (
              <p>
                Revision at entry · <code>{state.sha}</code>
              </p>
            )}
            {state?.incomplete && (
              <p role="status">HQ skipped some events. Recorded state may be incomplete.</p>
            )}
            {evidence && (
              <button onClick={() => evidenceRows.current.get(evidence.id)?.focus()}>
                View {evidence.stage} evidence
              </button>
            )}
            {decision?.evidenceEventId && !evidence && !run?.loading && (
              <p>Referenced evaluation unavailable.</p>
            )}
            {stored && run?.detail && stored.openBlocking !== run.detail.openBlocking && (
              <p role="status">
                Finding count differs from the queue snapshot. Refresh the queue when you return.
              </p>
            )}
            <p className={t.openBlocking ? 'queue-alert' : ''}>{countLabel(t.openBlocking)}</p>
            {t.openBlocking > 0 && !decision?.waitingOn && <p>Next responsible person unknown.</p>}
            {t.openBlocking > 0 && !!findings?.length && (
              <button onClick={() => findingHeading.current?.focus()}>Review findings</button>
            )}
            {t.developers.length > 0 && <p>Contributors · {t.developers.join(', ')}</p>}
            <TaskCost repo={t.repo} id={t.id} ingestedAt={t.ingestedAt} />
            <TrackerChip external={t.external} /> <PrChip repo={t.repo} pr={t.pr as PrRef} />
          </section>
          <TaskMap
            task={t}
            transitions={transitions.map((e) => e.data)}
            partial={!run || run.loading || run.failedPage || run.truncated}
          />
        </>
      )}
      {checks.length > 0 && (
        <section>
          <h2>Recorded evaluations</h2>
          <p className="queue-context">
            Verdicts apply to the revisions shown.{' '}
            {(!t || !guidance(t, now.getTime())) && 'Current gate eligibility is unknown.'}
          </p>
          <ul className="queue-findings">
            {checks.map((c) => (
              <li
                className="insp-item"
                key={c.id}
                tabIndex={-1}
                ref={(node) => {
                  if (node) evidenceRows.current.set(c.id, node);
                  else evidenceRows.current.delete(c.id);
                }}
              >
                <strong>
                  {c.stage} · {c.verdict}
                </strong>{' '}
                on <code>{c.sha}</code>
                {decision?.checks?.some(
                  (check) => check.evalId === c.id && check.stage === c.stage,
                ) && <span className="insp-meta">Referenced by review request</span>}
                <span className="insp-meta">
                  {c.actor} · {new Date(c.time).toLocaleString()}
                </span>
                {c.evidence.map((ref, i) => (
                  <code className="queue-reference" key={i}>
                    {ref}
                  </code>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2 ref={findingHeading} tabIndex={-1}>
        Findings
      </h2>
      {run?.detailFailed ? (
        <p role="alert">Couldn’t refresh task details. Findings may be unavailable.</p>
      ) : !run?.detail ? (
        <p role="status">Loading findings…</p>
      ) : null}
      {findings?.length ? (
        <ul className="queue-findings">
          {findings.map((item, i) => (
            <DetailItem key={i} item={item} field="summary" />
          ))}
        </ul>
      ) : (
        run?.detail && (
          <p>
            {run.detail.openFindings || run.detail.openBlocking || !findings
              ? 'Finding details unavailable.'
              : 'No findings recorded.'}
          </p>
        )
      )}
      {t && <Related task={t} children={run?.detail?.children ?? []} onOpen={onOpen} />}
      <h2>Recorded transitions</h2>
      {t && transitions[0] && transitions[0].data.to !== t.state && (
        <p role="status">The latest recorded transition differs from the task state.</p>
      )}
      {run?.failedPage && <p role="alert">History unavailable or incomplete.</p>}
      {run?.truncated && <p>History limited to 5,000 events.</p>}
      {!run || run.loading ? (
        <p role="status">Loading history…</p>
      ) : (
        !run.failedPage && !transitions.length && <p>No recorded transitions.</p>
      )}
      <ol className="queue-history">
        {transitions.map((event, i) => (
          <li key={event.id}>
            <strong>
              {event.data.from} → {event.data.to}
            </strong>
            <div>
              {event.actor} ·{' '}
              <time dateTime={event.time}>{new Date(event.time).toLocaleString()}</time>
            </div>
            {event.data.reason && <p>{event.data.reason}</p>}
            {event.data.sha && <code>{event.data.sha}</code>}
            {transitions[i + 1] && transitions[i + 1]?.data.to !== event.data.from && (
              <p>Gap in recorded history</p>
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

function List({
  mode,
  onOpen,
  expanded,
  onExpand,
}: {
  mode: Mode;
  onOpen: (id: TaskKey) => void;
  expanded: boolean;
  onExpand: (value: boolean) => void;
}) {
  const tasks = useStore((s) => s.tasks);
  const filters = useStore((s) => s.filters);
  const teams = useStore((s) => s.teams);
  const flowMode = useStore((s) => s.flowMode);
  const loaded = useStore((s) => s.tasksLoadedAt);
  const truncated = useStore((s) => s.tasksTruncated);
  const queueWorkflow = useStore((s) => s.queueWorkflow);
  const overviewQueue = useStore((s) => s.overviewQueue);
  const groupSteps = useStore((s) => s.groupSteps);
  const loadedTasks = [...tasks.values()];
  const hasChecks = loadedTasks.some((t) => t.guidance !== undefined);
  useWorkflowChecks(hasChecks);
  const now = useNow(hasChecks ? 2000 : 60000);
  const all = queueTasks(filterTasks(tasks.values(), filters, teams), { queueWorkflow });
  const affected = all.filter((t) => t.openBlocking > 0);
  const rows = queueTasks(all, { queueMode: mode }, now.getTime());
  const assessedMode =
    mode === 'unknown' ||
    mode === 'reviews' ||
    mode === 'attention' ||
    mode === 'mine' ||
    mode === 'blocked';
  const enhanced = hasChecks || assessedMode || loadedTasks.some((t) => t.attention !== undefined);
  const reviewOnly =
    !hasChecks &&
    enhanced &&
    mode !== 'blocked' &&
    loadedTasks.some((t) => assessment(t)?.reviewRevision) &&
    loadedTasks.every((t) => t.attention === undefined || assessment(t)?.reviewRevision);
  const unknown =
    enhanced && !reviewOnly
      ? all.filter((t) => !assessment(t) && !guidance(t, now.getTime())).length
      : 0;
  const scoped =
    queueWorkflow ||
    filters.team ||
    filters.repos.length ||
    filters.states.length ||
    filters.developers.length;
  const choose = (queueMode: Mode) => useStore.setState({ queueMode });
  return (
    <>
      <h1 tabIndex={-1}>Task queue</h1>
      <p className="queue-context">
        Counts loaded ·{' '}
        {new Date(loaded).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </p>
      {truncated && <p role="status">Partial results. More tasks exist beyond the loaded pages.</p>}
      <Controls expanded={expanded} onExpand={onExpand} />
      {hasChecks && mode === 'blocked' && (
        <p className="queue-context">
          Each task has at least one blocked move. Other moves may still be available.
        </p>
      )}
      {reviewOnly && (
        <p className="queue-context">Attention counts include explicit review requests only.</p>
      )}
      {unknown > 0 && (
        <p role="status">
          Assessment unavailable for {unknown} of {all.length} tasks. Counts for attention,
          assignments and blockers include confirmed assessments only.
        </p>
      )}
      <div className="queue-switch">
        {(['reviews', 'unknown'] as const).map((key) => {
          const count = queueTasks(all, { queueMode: key }, now.getTime()).length;
          if (mode !== key && (!count || !enhanced)) return null;
          return (
            <button key={key} aria-pressed={mode === key} onClick={() => choose(key)}>
              {key === 'reviews' ? 'Review requests' : 'Unassessed'} ({count})
            </button>
          );
        })}
        {enhanced &&
          (['attention', 'mine', 'blocked'] as const)
            .filter((key) => !reviewOnly || key !== 'blocked')
            .map((key) => (
              <button key={key} aria-pressed={mode === key} onClick={() => choose(key)}>
                {
                  {
                    attention: 'Needs attention',
                    mine: 'Waiting on me',
                    blocked: hasChecks ? 'Blocked steps' : 'Blocked',
                  }[key]
                }{' '}
                ({queueTasks(all, { queueMode: key }, now.getTime()).length})
              </button>
            ))}
        <button aria-pressed={mode === 'blocking'} onClick={() => choose('blocking')}>
          Blocking findings ({affected.length})
        </button>
        <button aria-pressed={mode === 'all'} onClick={() => choose('all')}>
          All tasks ({all.length})
        </button>
      </div>
      {!rows.length && (
        <section className="queue-summary" role="status">
          {all.length ? (
            <>
              {mode === 'unknown'
                ? 'No unassessed tasks in this snapshot.'
                : assessedMode
                  ? unknown
                    ? 'No confirmed matches. Some assessments are unavailable.'
                    : 'No matching assessments in the loaded tasks.'
                  : 'No open blocking findings in the loaded tasks.'}{' '}
              <button onClick={() => choose('all')}>View all tasks</button>
            </>
          ) : scoped ? (
            'No loaded tasks match these filters.'
          ) : (
            'No tasks loaded.'
          )}
        </section>
      )}
      {groupsFor(rows, groupSteps).map(({ title, items }) => (
        <section key={title}>
          {title && (
            <h2 className="queue-group">
              {title} ({items.length})
            </h2>
          )}
          <ul className="queue-list">
            {items.map((t) => {
              const id = taskKey(t.repo, t.id);
              const entry = enteredAt(t, now);
              return (
                <li key={id}>
                  <a
                    data-task={id}
                    href={formatRoute({
                      portalTab: 'run',
                      runTask: id,
                      filters,
                      flowMode,
                      queueMode: mode,
                      groupSteps,
                      queueWorkflow,
                      overviewQueue,
                    })}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button !== 0)
                        return;
                      e.preventDefault();
                      onOpen(id);
                    }}
                  >
                    <span>
                      <Context task={t} />
                      <strong>{t.title}</strong>
                    </span>
                    <span>
                      {t.state}
                      <Decision task={t} now={now} />
                      <WorkflowDecision task={t} now={now} />
                      {enhanced && !reviewOnly && !assessment(t) && t.guidance === undefined && (
                        <small>Assessment unavailable</small>
                      )}
                    </span>
                    <span className={t.openBlocking ? 'queue-alert' : ''}>
                      {countLabel(t.openBlocking)}
                      <small>
                        {entry ? 'Entered' : 'Updated'} {formatAgo(entry ?? t.updated, now)}
                      </small>
                    </span>
                    <span aria-hidden="true">›</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

export function Queue({ mode }: { mode: Mode }) {
  useTheme();
  const id = useStore((s) => (s.portalTab === 'run' ? s.runTask : null));
  const status = useStore((s) => s.streamStatus);
  const filters = useStore((s) => s.filters);
  const workflow = useStore((s) => s.queueWorkflow);
  const overviewQueue = useStore((s) => s.overviewQueue);
  const [refresh, setRefresh] = useState<'idle' | 'pending' | 'failed'>('idle');
  const [expanded, setExpanded] = useState(false);
  const [revision, retry] = useState(0);
  const main = useRef<HTMLElement>(null);
  const origin = useRef<{ id: TaskKey; scroll: number } | null>(null);
  useLayoutEffect(() => {
    const el = main.current!;
    const previous = origin.current;
    const row =
      !id && previous
        ? Array.from(el.querySelectorAll<HTMLAnchorElement>('a[data-task]')).find(
            (a) => a.dataset.task === previous.id,
          )
        : null;
    el.scrollTop = row && previous ? previous.scroll : 0;
    (row || el.querySelector('h1'))?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [id]);
  const reload = async () => {
    if (id) {
      retry((n) => n + 1);
      return;
    }
    setRefresh('pending');
    setRefresh((await refreshTasks()) ? 'idle' : 'failed');
  };
  const open = (key: TaskKey) => {
    if (key === id) return;
    const depth = id ? (window.history.state?.queueDepth ?? 0) + 1 : 1;
    if (!id) origin.current = { id: key, scroll: main.current!.scrollTop };
    useStore.getState().openRun(key);
    window.history.replaceState({ queueDepth: depth }, '');
  };
  const back = () => {
    if (origin.current && window.history.state?.queueDepth)
      window.history.go(-window.history.state.queueDepth);
    else useStore.setState({ portalTab: 'flow', runTask: null });
  };
  return (
    <main className="queue" ref={main}>
      <div className="queue-wrap">
        <nav>
          <Mark />
          {id ? (
            <button onClick={back}>← Task queue</button>
          ) : (
            <button onClick={() => useStore.setState({ queueMode: undefined, portalTab: 'flow' })}>
              ← Dashboard
            </button>
          )}
          {!id && <a href={overviewHref(filters, workflow, overviewQueue)}>Overview</a>}
          <button disabled={!id && refresh === 'pending'} onClick={() => void reload()}>
            {!id && refresh === 'pending' ? 'Refreshing…' : 'Refresh'}
          </button>
        </nav>
        {!id && refresh === 'failed' && (
          <p role="alert">Couldn’t refresh the queue. Showing the previous snapshot.</p>
        )}
        {status !== 'live' && <p role="status">Stream {status} · Data may be out of date.</p>}
        {id && <Details key={id + ':' + revision} id={id} onOpen={open} />}
        {!id && (
          <div>
            <List mode={mode} onOpen={open} expanded={expanded} onExpand={setExpanded} />
          </div>
        )}
      </div>
    </main>
  );
}
