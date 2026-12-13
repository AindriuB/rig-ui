import { taskGraph } from '../../state/workflows';
import { useMemo } from 'react';
import type { TaskKey } from '../../api/types';
import { formatDuration, useNow } from '../../lib';
import { PrChip, TrackerChip, type PrRef } from '../../links';
import { FALLBACK_FINAL, useStore } from '../../state';
import { Avatar, StateChip } from '../../ui';
import { buildStays, byOrder, type Stay } from './model';
import { useRun } from './useRun';
import './run.css';

function Box({ stay, current }: { stay: Stay; current: boolean }) {
  const via = stay.via;
  const pr = via?.pr as PrRef | undefined;
  return (
    <li
      className="run-box"
      data-testid="run-box"
      data-state={stay.state}
      data-current={current ? 'true' : undefined}
    >
      <StateChip state={stay.state} />
      <span className="run-dur">
        {stay.enteredAt === null ? 'Unknown duration' : formatDuration(stay.durationSeconds)}
      </span>
      {stay.visit > 1 && <span className="run-round">round {stay.visit}</span>}
      {stay.actor !== null && <Avatar subject={stay.actor} />}
      {via?.sha && <code className="run-sha">{via.sha.slice(0, 7)}</code>}
      {pr != null && <PrChip pr={pr} />}
    </li>
  );
}

function Connector({ stay }: { stay: Stay }) {
  const reason = stay.via?.reason;
  return (
    <li
      className="run-link"
      data-testid="run-connector"
      data-dashed={stay.visit > 1 ? 'true' : 'false'}
      data-gap={stay.gap ? 'true' : undefined}
      aria-hidden={reason || stay.gap ? undefined : true}
    >
      <span className="run-line" />
      {stay.gap && <span className="run-gap">gap: earlier history missing</span>}
      {reason && <span className="run-reason">{reason}</span>}
    </li>
  );
}

function Run({ taskKey }: { taskKey: TaskKey }) {
  const run = useRun(taskKey);
  const stored = useStore((s) => s.tasks.get(taskKey));
  const workflows = useStore((s) => s.workflows);
  const now = useNow(15_000);
  const sorted = useMemo(() => [...(run?.events ?? [])].sort(byOrder), [run?.events]);
  const t = run?.detail ?? stored;
  const workflowRef = t?.workflow;
  const finals = useMemo(() => {
    if (workflows === 'unavailable') return FALLBACK_FINAL;
    const own = workflowRef && taskGraph(workflows, workflowRef);
    if (!own) return FALLBACK_FINAL;
    return own.states.filter((st) => st.final).map((st) => st.name);
  }, [workflows, workflowRef]);
  const stays = useMemo(() => buildStays(sorted, now, finals), [sorted, now, finals]);

  return (
    <>
      {t ? (
        <header className="run-head">
          <h3>{t.title}</h3>
          <div className="run-meta">
            <span>{`${t.repo}/${t.id}`}</span>
            <StateChip state={stored?.state ?? t.state} />
            <TrackerChip external={t.external} />
            <PrChip repo={t.repo} pr={t.pr as PrRef} />
            {t.developers.map((d) => (
              <Avatar key={d} subject={d} />
            ))}
            <span>rounds {t.rounds}</span>
            <span>open findings {t.openFindings}</span>
          </div>
        </header>
      ) : (
        <p className="run-hint">Loading {taskKey}…</p>
      )}
      {run?.truncated && (
        <p className="run-notice" data-testid="run-truncated">
          History truncated at 5000 events; earlier or later stays may be missing.
        </p>
      )}
      {run?.failedPage && (
        <p className="run-notice" data-testid="run-failed-page">
          A history page failed to load; some stays may be missing.
        </p>
      )}
      <ol className="run-graph" data-testid="run-graph">
        {stays.flatMap((stay, i) => {
          const current = stay.leftAt === null && i === stays.length - 1;
          const box = <Box key={`b${i}`} stay={stay} current={current} />;
          return i === 0 ? [box] : [<Connector key={`c${i}`} stay={stay} />, box];
        })}
      </ol>
    </>
  );
}

export function RunPanel() {
  const runTask = useStore((s) => s.runTask);
  return (
    <div data-testid="panel-run" className="run">
      {runTask ? (
        <Run key={runTask} taskKey={runTask} />
      ) : (
        <p className="run-hint">Pick a task to see its run</p>
      )}
    </div>
  );
}
