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
  const now = useRef({
    key,
    shown: '',
    reorder: false,
    busy: false,
    again: false,
    live: true,
    seq: 0,
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // `atOnce` is for the reader, who does not wait for a read that may have stalled.
  const load = useCallback(async function load(atOnce = false): Promise<void> {
    const c = now.current;
    if (c.busy && !atOnce) {
      c.again = true;
      return;
    }
    const token = ++c.seq;
    c.busy = true;
    c.again = false;
    if (atOnce) setData((d) => (d.phase === 'failed' ? { ...d, phase: 'loading' } : d));
    clearTimeout(timer.current);
    const asked = c.key;
    const reorder = c.reorder;
    c.reorder = false;
    let delay = POLL_MS;
    // Only the newest read counts; a filter change starts one.
    const current = () => c.live && token === c.seq;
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
      }
    } catch (error) {
      if (current()) {
        c.reorder ||= reorder;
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
    // A newer read has taken over, the poll timer included.
    if (token !== c.seq) return;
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
    const changed = c.key !== key;
    if (changed) {
      c.key = key;
      c.reorder = true;
    }
    void load(changed);
  }, [key, load]);

  const refresh = useCallback(
    (by: 'reader' | 'live') => {
      if (by === 'reader') now.current.reorder = true;
      void load(by === 'reader');
    },
    [load],
  );

  return { ...data, shown: data.shown ?? filters, refresh };
}
