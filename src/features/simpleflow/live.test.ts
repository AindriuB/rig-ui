import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../../api/client';
import type { FeedItem, Me } from '../../api/types';
import { openLive, type LiveBatch } from './live';

class FakeES {
  static instances: FakeES[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeES.instances.push(this);
  }
  close() {
    this.closed = true;
  }
  frame(n: number) {
    this.onmessage?.({ data: JSON.stringify(item(n)), lastEventId: `c${n}` } as MessageEvent);
  }
}

const item = (n: number) => ({ repo: 'r', task: `t${n}` }) as FeedItem;
const last = () => FakeES.instances.at(-1)!;
const tasks = (b: LiveBatch) => b.items.map((i) => i.task);

let batches: LiveBatch[];
let reconnects: number;
let close: () => void;
let hidden = false;

beforeEach(() => {
  vi.useFakeTimers();
  FakeES.instances = [];
  vi.stubGlobal('EventSource', FakeES);
  hidden = false;
  vi.spyOn(api, 'getMe').mockResolvedValue({} as Me);
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  batches = [];
  reconnects = 0;
  close = openLive({
    windowMs: 3000,
    onBatch: (b) => batches.push(b),
    onReconnect: () => reconnects++,
  });
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('openLive', () => {
  it('delivers the frames of one window as one batch, in order', () => {
    last().onopen?.();
    last().frame(1);
    vi.advanceTimersByTime(2000);
    last().frame(2);
    vi.advanceTimersByTime(999);
    expect(batches).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(batches.map(tasks)).toEqual([['t1', 't2']]);
    last().frame(3);
    vi.advanceTimersByTime(3000);
    expect(batches.map(tasks)).toEqual([['t1', 't2'], ['t3']]);
    expect(reconnects).toBe(0);
  });

  it('gives no batch while idle', () => {
    last().onopen?.();
    vi.advanceTimersByTime(60_000);
    expect(batches).toHaveLength(0);
  });

  it('marks a batch hidden when the tab was hidden during it', () => {
    hidden = true;
    last().frame(1);
    hidden = false;
    vi.advanceTimersByTime(3000);
    last().frame(2);
    hidden = true;
    vi.advanceTimersByTime(3000);
    expect(batches.map((b) => b.hidden)).toEqual([true, true]);
    hidden = false;
    last().frame(3);
    vi.advanceTimersByTime(3000);
    expect(batches[2]!.hidden).toBe(false);
  });

  it('reconnects with no cursor and replays nothing after an error', async () => {
    const first = last();
    first.onopen?.();
    first.frame(1);
    first.onerror?.();
    expect(first.closed).toBe(true);
    first.frame(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeES.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(last().url).toBe('/api/v1/events/stream');
    expect(reconnects).toBe(0);
    last().onopen?.();
    expect(reconnects).toBe(1);
    vi.advanceTimersByTime(10_000);
    expect(batches).toHaveLength(0);
  });

  it('backs off from 1 to 30 seconds and starts again after an open', async () => {
    for (const delay of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      const count = FakeES.instances.length;
      last().onerror?.();
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(FakeES.instances).toHaveLength(count);
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeES.instances).toHaveLength(count + 1);
    }
    last().onopen?.();
    last().onerror?.();
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeES.instances).toHaveLength(9);
  });

  it.each(['NO_SESSION', 'SESSION_EXPIRED'])('stops retrying on 401 %s', async (code) => {
    vi.mocked(api.getMe).mockRejectedValue(new ApiError(401, code, ''));
    last().onerror?.();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.getMe).toHaveBeenCalledTimes(1);
    expect(FakeES.instances).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([new ApiError(401, 'UNKNOWN', ''), new ApiError(503, 'UNKNOWN', ''), new TypeError()])(
    'keeps retrying when the probe fails with %s',
    async (error) => {
      vi.mocked(api.getMe).mockRejectedValue(error);
      last().onerror?.();
      await vi.advanceTimersByTimeAsync(1000);
      expect(FakeES.instances).toHaveLength(2);
    },
  );

  it('leaves nothing when closed while the probe is pending', async () => {
    let answer!: (me: Me) => void;
    vi.mocked(api.getMe).mockReturnValue(new Promise<Me>((resolve) => (answer = resolve)));
    last().onerror?.();
    // The backoff has elapsed, so only the probe is outstanding.
    await vi.advanceTimersByTimeAsync(1000);
    close();
    answer({} as Me);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeES.instances).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(reconnects).toBe(0);
  });

  it('leaves no timer, source or callback when closed with a batch pending', () => {
    const es = last();
    es.frame(1);
    close();
    es.frame(2);
    es.onopen?.();
    es.onerror?.();
    expect(es.closed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(batches).toHaveLength(0);
  });

  it('leaves no timer and opens no source when closed during backoff', () => {
    last().onerror?.();
    close();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(FakeES.instances).toHaveLength(1);
    expect(last().closed).toBe(true);
  });
});
