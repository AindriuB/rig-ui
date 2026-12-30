import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { isReviewChange, type RigEvent, type TaskDetail, type TaskKey } from '../../api/types';
import { transitions$, useStore } from '../../state';
import { buildStays, byOrder, unwrapEvent } from './model';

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
  detailFailed: boolean;
  /** The load stopped at the event cap with more pages left. */
  truncated: boolean;
  /** A history page failed to load. */
  failedPage: boolean;
}

const storeEvent = (id: string): RigEvent | undefined =>
  useStore.getState().events.find((se) => se.event.id === id)?.event;

interface Loaded {
  items: RigEvent[];
  truncated: boolean;
  failed: boolean;
}

async function loadHistory(id: string, repo: string, isStale: () => boolean): Promise<Loaded> {
  const items: RigEvent[] = [];
  let cursor: string | undefined;
  let truncated = false;
  let failed = false;
  try {
    do {
      const page = await api.getTaskEvents(id, repo, { limit: PAGE_LIMIT, cursor });
      if (isStale()) break;
      items.push(...page.items.map(unwrapEvent));
      cursor = page.next ?? undefined;
      if (cursor !== undefined && items.length >= EVENT_CAP) truncated = true;
    } while (cursor !== undefined && items.length < EVENT_CAP);
  } catch {
    failed = true;
  }
  return { items, truncated, failed };
}

/** Loads a task's whole history, then keeps it current from live transitions. */
export function useRun(key: TaskKey | null, pollDetail = false): RunData | null {
  const [data, setData] = useState<RunData | null>(null);

  useEffect(() => {
    if (!key) return;
    let stale = false;
    const { repo, id } = splitKey(key);
    // Events by id; a thin copy (built from a live message) is replaced by any full copy.
    const byId = new Map<string, { event: RigEvent; thin: boolean }>();
    const fresh = (): RunData => ({
      key,
      events: [],
      detail: null,
      loading: true,
      detailFailed: false,
      truncated: false,
      failedPage: false,
    });
    const update = (fn: (d: RunData) => RunData): void =>
      setData((d) => fn(d && d.key === key ? d : fresh()));
    const publish = (patch: Partial<RunData> = {}): void =>
      update((d) => ({ ...d, events: [...byId.values()].map((v) => v.event), ...patch }));

    const put = (event: RigEvent, thin: boolean): boolean => {
      const have = byId.get(event.id);
      if (have && (!have.thin || thin)) return false;
      byId.set(event.id, { event, thin });
      return true;
    };

    let request = 0;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let watching = pollDetail;
    let lastIngest: string | undefined;
    let historyRequest = 0;
    let historyFailed = false;
    const invalidate = (review: boolean) =>
      update((d) => {
        if (!d.detail) return d;
        const detail = { ...d.detail };
        if (review && detail.attention !== undefined) detail.attention = null;
        if (detail.guidance !== undefined) detail.guidance = null;
        return { ...d, detail };
      });
    let workflow = false;
    const refreshDetail = (): void => {
      clearTimeout(poll);
      const current = ++request;
      api
        .getTask(id, repo)
        .then((detail) => {
          if (stale || current !== request) return;
          if (
            pollDetail &&
            (historyFailed || (lastIngest !== undefined && lastIngest !== detail.ingestedAt))
          )
            void refreshHistory();
          lastIngest = detail.ingestedAt;
          const a = detail.attention;
          workflow ||= detail.guidance !== undefined;
          watching =
            pollDetail ||
            workflow ||
            (typeof a === 'object' && a !== null && 'reviewRevision' in a);
          update((d) => ({ ...d, detail, detailFailed: false }));
        })
        .catch(() => {
          if (!stale && current === request) update((d) => ({ ...d, detailFailed: true }));
        })
        .finally(() => {
          if (!stale && current === request && watching)
            poll = setTimeout(() => {
              if (!document.hidden) refreshDetail();
            }, 20000);
        });
    };
    const resume = () => {
      if (watching && !document.hidden) refreshDetail();
    };
    document.addEventListener('visibilitychange', resume);
    const reconnect = () => {
      refreshDetail();
      void refreshHistory();
    };
    if (pollDetail) window.addEventListener('online', reconnect);

    const upgradeThin = (): void => {
      let changed = false;
      for (const [eid, v] of byId) {
        if (!v.thin) continue;
        const full = storeEvent(eid);
        if (full) changed = put(full, false) || changed;
      }
      if (changed) publish();
    };
    const unsubscribeStore = useStore.subscribe((s, prev) => {
      if (s.events === prev.events) return;
      upgradeThin();
      // Every task event invalidates workflow checks. Transitions have
      // their own subscription. Refresh once per batch of other changes.
      let changed = false;
      let reviewChanged = false;
      for (const row of s.events) {
        if (row === prev.events[0]) break;
        if (
          row.item.repo !== repo ||
          row.item.task !== id ||
          row.event.kind === 'transition' ||
          (!workflow &&
            row.event.kind !== 'eval' &&
            row.event.kind !== 'claim' &&
            row.event.kind !== 'usage' &&
            !isReviewChange(row.event))
        )
          continue;
        if (put(row.event, false)) {
          changed = true;
          reviewChanged ||= row.event.kind === 'eval' || isReviewChange(row.event);
        }
      }
      if (changed) {
        publish();
        invalidate(reviewChanged);
        refreshDetail();
      }
    });

    const unsubscribe = transitions$.subscribe((t) => {
      if (t.key !== key) return;
      const full = storeEvent(t.eventId);
      const changed = full
        ? put(full, false)
        : put(
            {
              v: 1,
              id: t.eventId,
              seq: t.seq,
              time: t.at,
              actor: t.developer,
              kind: 'transition',
              data: { from: t.from, to: t.to },
            },
            true,
          );
      if (changed) publish();
      invalidate(true);
      refreshDetail();
    });

    refreshDetail();

    async function refreshHistory() {
      const generation = ++historyRequest;
      const outdated = () => stale || historyRequest !== generation;
      const first = await loadHistory(id, repo, outdated);
      if (outdated()) return;
      historyFailed = first.failed;
      for (const e of first.items) put(e, false);
      publish({ truncated: first.truncated, failedPage: first.failed, loading: false });

      // The store moved on while the history loaded: fetch it once more and merge.
      const storeState = useStore.getState().tasks.get(key!)?.state;
      const open = buildStays(
        [...byId.values()].map((v) => v.event).sort(byOrder),
        new Date(),
        [],
      ).pop();
      if (storeState !== undefined && open && open.state !== storeState) {
        const result = await loadHistory(id, repo, outdated);
        if (outdated()) return;
        historyFailed = result.failed;
        for (const e of result.items) put(e, false);
        publish({ truncated: result.truncated, failedPage: result.failed });
      }
    }
    void refreshHistory();

    return () => {
      stale = true;
      clearTimeout(poll);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', reconnect);
      unsubscribe();
      unsubscribeStore();
    };
  }, [key, pollDetail]);

  return key && data && data.key === key ? data : null;
}
