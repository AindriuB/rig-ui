import type { TaskSummary } from '../../api/types';
import { useStore } from '../../state';
import { sameWorkflow } from '../../state/workflows';
import { Decision, WorkflowDecision } from '../queue';
import { assessment, evaluations, recordedState } from '../queue/attention';
import { buildStays, byOrder } from '../run/model';
import { useRun } from '../run/useRun';
import { keyOf } from './stages';

export function Journey({ task, now }: { task: TaskSummary; now: Date }) {
  const key = keyOf(task);
  const run = useRun(key, true);
  const stored = useStore((s) => s.tasks.get(key));
  const detail = run?.detail;
  if (
    (stored && !sameWorkflow(stored.workflow, task.workflow)) ||
    (detail && !sameWorkflow(detail.workflow, task.workflow))
  ) {
    return <p role="status">This task is no longer in this workflow version.</p>;
  }
  const snapshot = stored ?? task;
  const conflict = detail && snapshot.state !== detail.state;
  const delta = detail ? Date.parse(detail.updated) - Date.parse(snapshot.updated) : 0;
  const current = detail && !run.detailFailed && delta > 0 ? detail : snapshot;
  const uncertain = conflict && (!Number.isFinite(delta) || delta === 0 || run.detailFailed);
  const events = run?.events.slice().sort(byOrder) ?? [];
  const stays = buildStays(events, now, []);
  const repeats = stays.filter((s) => s.visit > 1).length;
  const recorded = recordedState(detail?.task, current.state);
  // A request can change without a state transition. Keep all current decisions
  // on one snapshot while a detail refresh catches up.
  const newerSnapshot =
    detail &&
    (delta < 0 || (delta === 0 && Date.parse(snapshot.ingestedAt) > Date.parse(detail.ingestedAt)));
  const decision =
    detail && !run.detailFailed && !recorded?.incomplete && !conflict
      ? newerSnapshot
        ? snapshot
        : detail
      : undefined;
  const request = decision && assessment(decision);
  const checks = evaluations(events.slice().reverse(), recorded?.evals);
  return (
    <article className="journey">
      <small>
        {key} · {uncertain ? 'Current state unconfirmed' : 'Current state · ' + current.state}
      </small>
      {conflict && (
        <p role="status">
          Dashboard shows {snapshot.state}, task detail shows {detail.state}.{' '}
          {uncertain
            ? 'The latest state could not be confirmed.'
            : 'Showing the more recent update.'}
        </p>
      )}
      <h3>{current.title}</h3>
      <p>Contributors · {current.developers.join(', ') || 'Unknown'}</p>
      {decision ? (
        <>
          <Decision task={decision} now={now} detail />
          <WorkflowDecision task={decision} now={now} detail />
          {request?.next && <p>Next step · {request.next}</p>}
          {request?.reviewRevision && (
            <p>
              Requested revision · <code>{request.reviewRevision}</code>
            </p>
          )}
          {request?.checks?.map((c) => (
            <div key={c.stage}>
              At request · {c.stage} · {c.status}
            </div>
          ))}
          {!request && <p>Assessment unavailable</p>}
        </>
      ) : (
        <p role="status">
          {run?.detailFailed || detail ? 'Current checks unavailable' : 'Loading task details…'}
        </p>
      )}
      {checks.length > 0 && (
        <details>
          <summary>Recorded checks ({checks.length})</summary>
          {checks.map((c) => (
            <p key={c.id}>
              {c.stage} · {c.verdict} · {c.actor} · <code>{c.sha}</code>
            </p>
          ))}
        </details>
      )}
      <h3>Journey</h3>
      {(!run || run.loading) && <p role="status">Loading visits…</p>}
      {(run?.failedPage ||
        run?.truncated ||
        recorded?.incomplete ||
        (stays.length > 0 && stays.at(-1)?.state !== current.state)) && (
        <p role="status">History may be incomplete.</p>
      )}
      <p>
        {stays.length} recorded visits · {repeats} repeat visits · Oldest first
      </p>
      <ol aria-label="Recorded visits">
        {stays.map((stay, i) => (
          <li key={i}>
            <details>
              <summary>
                {stay.state} · Visit {stay.visit}
                {stay.gap && ' · Gap in history'}
              </summary>
              {stay.enteredAt === null ? (
                <div>Entry actor and time unknown</div>
              ) : (
                <div>
                  {stay.via && <span>From {stay.via.from} · </span>}
                  {stay.actor} ·{' '}
                  <time dateTime={stay.enteredAt}>{new Date(stay.enteredAt).toLocaleString()}</time>
                </div>
              )}
              {stay.via?.reason && <div>{stay.via.reason}</div>}
              {stay.via?.sha && <code>{stay.via.sha}</code>}
            </details>
          </li>
        ))}
      </ol>
    </article>
  );
}
