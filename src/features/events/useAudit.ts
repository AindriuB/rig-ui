import { useCallback, useRef, useState } from 'react';
import { api } from '../../api/client';
import type { FeedItem } from '../../api/types';
import { matchesAudit, type AuditQuery } from './model';

export const PAGE_LIMIT = 1000;
export const PAGE_CAP = 20;

export interface AuditState {
  items: FeedItem[];
  /** Cursor to resume from; null until a search has stopped at the page cap. */
  more: string | null;
  loading: boolean;
  error: string | null;
  searched: boolean;
  search: (q: AuditQuery) => void;
  loadMore: () => void;
}

/** Pages `/v1/events` from the beginning, keeping matches; stops after PAGE_CAP pages. */
export function useAudit(): AuditState {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [more, setMore] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const run = useRef(0);
  const query = useRef<AuditQuery | null>(null);

  const crawl = useCallback(async (q: AuditQuery, start: string | undefined, id: number) => {
    let since = start;
    setLoading(true);
    setError(null);
    try {
      for (let page = 0; page < PAGE_CAP; page++) {
        const res = await api.getEvents(
          since === undefined ? { limit: PAGE_LIMIT } : { since, limit: PAGE_LIMIT },
        );
        if (run.current !== id) return;
        const hits = res.items.filter((i) => matchesAudit(i, q));
        if (hits.length) setItems((prev) => [...prev, ...hits]);
        since = res.next;
        if (res.items.length === 0) {
          setMore(null);
          return;
        }
      }
      setMore(since ?? null);
    } catch (e) {
      if (run.current === id) {
        setError(e instanceof Error ? e.message : String(e));
        setMore(since ?? null);
      }
    } finally {
      if (run.current === id) setLoading(false);
    }
  }, []);

  const search = useCallback(
    (q: AuditQuery) => {
      const id = ++run.current;
      query.current = q;
      setItems([]);
      setMore(null);
      setSearched(true);
      void crawl(q, undefined, id);
    },
    [crawl],
  );

  const loadMore = useCallback(() => {
    if (more === null || query.current === null) return;
    const id = ++run.current;
    const cursor = more;
    setMore(null);
    void crawl(query.current, cursor, id);
  }, [crawl, more]);

  return { items, more, loading, error, searched, search, loadMore };
}
