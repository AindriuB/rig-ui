import { useEffect, useRef, useState } from 'react';
import { api } from '../../api/client';
import { taskKey, type TaskSummary } from '../../api/types';
import { useStore } from '../../state';
import { assessment, reviewFreshness } from './attention';

export function ReviewStatus({ task, detail }: { task: TaskSummary; detail: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const a = assessment(task);
  const freshness = a ? reviewFreshness(a, now) : 'unknown';
  useEffect(() => {
    if (freshness === 'unknown' || !a?.headExpiresAt) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(0, Date.parse(a.headExpiresAt) - Date.now() + 1),
    );
    return () => clearTimeout(timer);
  }, [a?.headExpiresAt, freshness]);

  // Detail already refreshes in useRun. Limit list reads to visible requests.
  useEffect(() => {
    if (detail) return;
    let disposed = false;
    let pending = false;
    const key = taskKey(task.repo, task.id);
    async function refresh() {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect || rect.bottom < 0 || rect.top > window.innerHeight || document.hidden || pending)
        return;
      pending = true;
      try {
        const next = await api.getTask(task.id, task.repo);
        const { tasks } = useStore.getState();
        if (disposed || tasks.get(key) !== task || next.state !== task.state) return;
        useStore.setState({
          tasks: new Map(tasks).set(key, { ...task, attention: next.attention }),
        });
      } catch {
        // The expiry timer still clears the previous observation.
      } finally {
        pending = false;
      }
    }
    const timer = setInterval(() => void refresh(), 20000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [task, detail]);
  return (
    <span ref={ref} role={detail ? 'status' : undefined}>
      <span className={freshness === 'stale' ? 'queue-alert' : ''}>
        {freshness === 'stale'
          ? 'Branch changed · Request a new review'
          : freshness === 'current'
            ? 'Requested revision matches branch tip'
            : 'Branch freshness unknown'}
      </span>
      {detail && freshness !== 'unknown' && a?.headObservedAt && (
        <>
          <span>
            Reported branch tip · <code>{a.head}</code>
          </span>
          <span>
            Checked{' '}
            <time dateTime={a.headObservedAt}>
              {new Date(a.headObservedAt).toLocaleTimeString()}
            </time>
          </span>
        </>
      )}
    </span>
  );
}
