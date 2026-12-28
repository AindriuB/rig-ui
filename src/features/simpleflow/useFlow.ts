import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../../api/client';
import type { FlowSnapshot, FlowWorkflow } from '../../api/types';
import { POLL_MS } from './constants';
import { flowHref, parseFilters, type PageFilters } from './url';

export type FlowPhase = 'loading' | 'loaded' | 'failed' | 'too-old';

export interface Flow {
  page: FlowSnapshot | undefined;
  /** `page.workflows` read without the state filter. */
  strips: FlowWorkflow[];
  /** The filters `page` was read with; the chosen ones when there is no page. */
  shown: PageFilters;
  phase: FlowPhase;
  /** The last refresh failed, so the numbers are old. */
  stale: boolean;
  /** Rows may re-sort when this changes. */
  epoch: number;
  hqVersion: string | undefined;
  refresh: (by: 'reader' | 'live') => void;
}

/** What `Headline`, `Sections` and `RingStrips` take. */
export interface SectionProps {
  flow: Flow;
  filters: PageFilters;
  setFilters: (next: PageFilters) => void;
}

type Data = Omit<Flow, 'refresh' | 'shown'> & { shown?: PageFilters };

const empty: Data = {
  page: undefined,
  strips: [],
  phase: 'loading',
  stale: false,
  epoch: 0,
  hqVersion: undefined,
};

async function read(filters: PageFilters) {
  const q = {
    team: filters.team,
    repo: filters.repos,
    developer: filters.developers,
    state: filters.states,
    workflow: filters.workflow,
  };
  const [page, unfiltered] = await Promise.all([
    api.getFlow(q),
    filters.states.length ? api.getFlow({ ...q, state: [] }) : undefined,
  ]);
  // How long after each answer its first assessment expires. Both times are HQ's,
  // so a wrong browser clock does not matter.
  const expiries = [page, unfiltered].flatMap((r) =>
    r?.nextExpiry ? [Date.parse(r.nextExpiry) - Date.parse(r.asOf)] : [],
  );
  return {
    data: { page, strips: (unfiltered ?? page).workflows, shown: filters },
    expiresIn: Math.min(...expiries),
  };
}

export function useFlow(filters: PageFilters): Flow {
  const key = flowHref(filters);
  const [data, setData] = useState(empty);
  const now = useRef({ key, shown: '', reorder: false, busy: false, again: false, live: true });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async function load(): Promise<void> {
    const c = now.current;
    if (c.busy) {
      c.again = true;
      return;
    }
    c.busy = true;
    clearTimeout(timer.current);
    const asked = c.key;
    const reorder = c.reorder;
    c.reorder = false;
    let delay = POLL_MS;
    // An answer for filters the reader has since left is dropped.
    const current = () => c.live && asked === c.key;
    try {
      const { data: next, expiresIn } = await read(parseFilters(asked.split('?')[1] ?? ''));
      if (current()) {
        // With no expiry this is Infinity, so the poll interval applies.
        delay = Math.min(POLL_MS, Math.max(1000, expiresIn));
        c.shown = asked;
        setData((d) => ({
          ...d,
          ...next,
          phase: 'loaded',
          stale: false,
          epoch: reorder ? d.epoch + 1 : d.epoch,
        }));
      } else c.reorder ||= reorder;
    } catch (error) {
      c.reorder ||= reorder;
      if (current()) {
        if (error instanceof ApiError && error.status === 404) {
          const hqVersion = await api.getHqHealth().then(
            (h) => h.version,
            () => undefined,
          );
          if (current()) {
            c.shown = '';
            setData((d) => ({ ...empty, epoch: d.epoch, phase: 'too-old', hqVersion }));
          }
        } else if (c.shown === asked) setData((d) => ({ ...d, stale: true }));
        else {
          c.shown = '';
          setData((d) => ({ ...empty, epoch: d.epoch, phase: 'failed' }));
        }
      }
    }
    c.busy = false;
    if (!c.live) return;
    if (c.again) {
      c.again = false;
      return load();
    }
    timer.current = setTimeout(() => {
      if (!document.hidden) void load();
    }, delay);
  }, []);

  useEffect(() => {
    const c = now.current;
    c.live = true;
    const visible = () => {
      if (document.hidden) return;
      // Coming back is a return to the page, so rows may re-sort.
      c.reorder = true;
      void load();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      c.live = false;
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [load]);

  useEffect(() => {
    const c = now.current;
    if (c.key !== key) {
      c.key = key;
      c.reorder = true;
    }
    void load();
  }, [key, load]);

  const refresh = useCallback(
    (by: 'reader' | 'live') => {
      if (by === 'reader') {
        now.current.reorder = true;
        setData((d) => (d.phase === 'failed' ? { ...d, phase: 'loading' } : d));
      }
      void load();
    },
    [load],
  );

  return { ...data, shown: data.shown ?? filters, refresh };
}
