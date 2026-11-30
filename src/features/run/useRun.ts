import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { RigEvent, TaskDetail, TaskKey } from '../../api/types';
import { transitions$ } from '../../state';
import { unwrapEvent } from './model';

export const PAGE_LIMIT = 1000;
export const EVENT_CAP = 5000;

export function splitKey(key: TaskKey): { repo: string; id: string } {
  const i = key.lastIndexOf('/');
  return { repo: key.slice(0, i), id: key.slice(i + 1) };
}

export interface RunData {
  key: TaskKey;
  events: RigEvent[];
  detail: TaskDetail | null;
  loading: boolean;
}

/** Loads a task's whole history, then keeps it current from live transitions. */
export function useRun(key: TaskKey | null): RunData | null {
  const [data, setData] = useState<RunData | null>(null);

  useEffect(() => {
    if (!key) return;
    let stale = false;
    const { repo, id } = splitKey(key);
    const seen = new Set<string>();
    const update = (fn: (d: RunData) => RunData): void =>
      setData((d) => fn(d && d.key === key ? d : { key, events: [], detail: null, loading: true }));

    const add = (incoming: RigEvent[], loading?: boolean): void => {
      const fresh = incoming.filter((e) => !seen.has(e.id));
      for (const e of fresh) seen.add(e.id);
      update((d) => ({ ...d, events: [...d.events, ...fresh], loading: loading ?? d.loading }));
    };

    const unsubscribe = transitions$.subscribe((t) => {
      if (t.key !== key) return;
      add([
        {
          v: 1,
          id: t.eventId,
          seq: t.seq,
          time: t.at,
          actor: t.developer,
          kind: 'transition',
          data: { from: t.from, to: t.to },
        },
      ]);
    });

    api
      .getTask(id, repo)
      .then((detail) => {
        if (!stale) update((d) => ({ ...d, detail }));
      })
      .catch(() => {});

    void (async () => {
      let cursor: string | undefined;
      let count = 0;
      try {
        do {
          const page = await api.getTaskEvents(id, repo, { limit: PAGE_LIMIT, cursor });
          if (stale) return;
          count += page.items.length;
          cursor = page.next ?? undefined;
          add(page.items.map(unwrapEvent), cursor !== undefined && count < EVENT_CAP);
        } while (cursor !== undefined && count < EVENT_CAP);
      } catch {
        // Keep whatever loaded.
      }
      if (!stale) update((d) => ({ ...d, loading: false }));
    })();

    return () => {
      stale = true;
      unsubscribe();
    };
  }, [key]);

  return key && data && data.key === key ? data : null;
}
