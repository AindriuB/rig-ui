import { streamUrl } from '../../api/client';
import type { FeedItem } from '../../api/types';

const BACKOFF_START_MS = 1000;
const BACKOFF_CAP_MS = 30_000;

export interface LiveBatch {
  items: FeedItem[];
  /** The tab was hidden for some of the batch: refresh numbers, draw nothing. */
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
      retryTimer = setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, BACKOFF_CAP_MS);
    };
  };

  connect();
  return () => {
    clearTimeout(retryTimer);
    drop();
  };
}
