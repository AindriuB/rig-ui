import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { TaskSummary } from '../../api/types';
import { PAGE_LIMIT, useStore } from '../../state';

// The normal dashboard snapshot is capped. Only a search continues past
// its opaque cursor. Never promote these pages into the live snapshot.
export function useSearchPages(searching: boolean) {
  const next = useStore((s) => s.tasksNext);
  const loaded = useStore((s) => s.tasksLoadedAt);
  const [result, setResult] = useState<{ loaded: number; rows: TaskSummary[]; failed: boolean }>();
  useEffect(() => {
    if (!searching || !next) return;
    let stale = false;
    async function read() {
      const rows: TaskSummary[] = [];
      const seen = new Set<string>();
      let cursor = next;
      try {
        while (cursor) {
          if (seen.has(cursor)) throw new Error('Repeated task cursor');
          seen.add(cursor);
          const page = await api.getTasks({ limit: PAGE_LIMIT, cursor });
          if (stale) return;
          rows.push(...page.items);
          cursor = page.next ?? undefined;
        }
        setResult({ loaded, rows, failed: false });
      } catch {
        if (!stale) setResult({ loaded, rows, failed: true });
      }
    }
    void read();
    return () => {
      stale = true;
    };
  }, [next, loaded, searching]);
  const active = searching && next;
  const current = active && result?.loaded === loaded ? result : undefined;
  return { rows: current?.rows, pending: !!active && !current, failed: current?.failed };
}
