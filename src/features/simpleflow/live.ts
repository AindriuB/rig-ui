import { api, ApiError, streamUrl } from '../../api/client';
import type { FeedItem } from '../../api/types';

const BACKOFF_START_MS = 1000;
const BACKOFF_CAP_MS = 30_000;

const isSessionError = (e: unknown) =>
  e instanceof ApiError &&
  e.status === 401 &&
  (e.code === 'NO_SESSION' || e.code === 'SESSION_EXPIRED');

export interface LiveBatch {
  items: FeedItem[];
  /**
   * The tab was hidden when a frame arrived or when the batch ended: refresh numbers, draw
   * nothing. A tab hidden only in between is not seen.
   */
  hidden: boolean;
}

export interface LiveOptions {
  windowMs: number;
  onBatch: (batch: LiveBatch) => void;
  onReconnect: () => void;
}

/** Follow HQ's live stream in batches. Returns the function that closes it. */
export function openLive({ windowMs, onBatch, onReconnect }: LiveOptions): () => void {
  let source: EventSource | null = null;
  let batchTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let backoff = BACKOFF_START_MS;
  let items: FeedItem[] = [];
  let hidden = false;
  let lost = false;
  let closed = false;

  const drop = () => {
    clearTimeout(batchTimer);
    items = [];
    source?.close();
    source = null;
  };

  const flush = () => {
    const batch = { items, hidden: hidden || document.hidden };
    items = [];
    onBatch(batch);
  };

  const connect = () => {
    // No cursor: HQ starts at its newest event and replays nothing.
    const es = new EventSource(streamUrl());
    source = es;
    es.onopen = () => {
      if (source !== es) return;
      backoff = BACKOFF_START_MS;
      if (!lost) return;
      lost = false;
      onReconnect();
    };
    es.onmessage = (m: MessageEvent<string>) => {
      if (source !== es) return;
      let item: FeedItem;
      try {
        item = JSON.parse(m.data) as FeedItem;
      } catch {
        return;
      }
      if (items.length === 0) {
        hidden = false;
        batchTimer = setTimeout(flush, windowMs);
      }
      hidden ||= document.hidden;
      items.push(item);
    };
    es.onerror = () => {
      if (source !== es) return;
      // Close even if the browser would retry: its Last-Event-ID replays missed events.
      drop();
      lost = true;
      // One /auth/me probe per backoff step: an expired session must not loop.
      const probe = api.getMe().then(
        () => true,
        (e: unknown) => !isSessionError(e),
      );
      retryTimer = setTimeout(() => {
        void probe.then((ok) => {
          if (ok && !closed) connect();
        });
      }, backoff);
      backoff = Math.min(backoff * 2, BACKOFF_CAP_MS);
      void probe.then((ok) => {
        if (!ok) clearTimeout(retryTimer);
      });
    };
  };

  connect();
  return () => {
    closed = true;
    clearTimeout(retryTimer);
    drop();
  };
}
