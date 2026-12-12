import { useEffect } from 'react';
import { api } from '../../api/client';
import { taskKey } from '../../api/types';
import { useStore } from '../../state';
import { PAGE_LIMIT, TASK_CAP } from '../../state/bootstrap';

// Relay observations don't generate events. Refresh just the checked tasks,
// leaving newer stream updates and viewer-specific reviews intact.
export function useWorkflowChecks(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let busy = false;
    async function refresh() {
      if (document.hidden || busy) return;
      busy = true;
      const before = useStore.getState().tasks;
      try {
        let cursor: string | undefined;
        for (let offset = 0; offset < TASK_CAP; offset += PAGE_LIMIT) {
          const page = await api.getTasks({ with_checks: true, limit: PAGE_LIMIT, cursor });
          if (disposed) return;
          const current = useStore.getState().tasks;
          const tasks = new Map(current);
          for (const row of page.items) {
            const key = taskKey(row.repo, row.id);
            const old = current.get(key);
            if (
              old &&
              old === before.get(key) &&
              old.state === row.state &&
              row.guidance !== undefined
            )
              tasks.set(key, { ...old, guidance: row.guidance });
          }
          useStore.setState({ tasks });
          if (!page.next) break;
          cursor = page.next;
        }
      } catch {
        // Last good observations expire independently, even during an outage.
      } finally {
        busy = false;
      }
    }
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    void refresh();
    return () => {
      disposed = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
}
