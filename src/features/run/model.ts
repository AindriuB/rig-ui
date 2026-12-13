import type { RigEvent, TransitionData } from '../../api/types';

type TransitionEvent = Extract<RigEvent, { kind: 'transition' }>;

export interface Stay {
  state: string;
  /** Unknown for the inferred source of the first recorded transition. */
  enteredAt: string | null;
  leftAt: string | null;
  durationSeconds: number;
  /** 1-based count of entries into this state so far. */
  visit: number;
  actor: string | null;
  via: TransitionData | null;
  /** The entering transition's `from` was not the previous stay's state: history is missing. */
  gap: boolean;
}

export const byOrder = (a: RigEvent, b: RigEvent): number =>
  a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const secondsBetween = (from: string, to: string): number =>
  Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000);

/** Turns a task's events (oldest first) into one stay per state entry. */
export function buildStays(
  events: readonly RigEvent[],
  now: Date,
  finalStates: readonly string[],
): Stay[] {
  const stays: Stay[] = [];
  const visits = new Map<string, number>();
  const open = (
    state: string,
    enteredAt: string | null,
    actor: string | null,
    via: TransitionData | null,
    gap = false,
  ): void => {
    const visit = (visits.get(state) ?? 0) + 1;
    visits.set(state, visit);
    stays.push({ state, enteredAt, leftAt: null, durationSeconds: 0, visit, actor, via, gap });
  };
  const close = (at: string): void => {
    const last = stays[stays.length - 1];
    if (!last) return;
    last.leftAt = at;
    if (last.enteredAt !== null) last.durationSeconds = secondsBetween(last.enteredAt, at);
  };

  for (const e of events) {
    if (e.kind === 'created' && stays.length === 0) {
      const data = e.data as { state?: unknown } | null;
      if (data && typeof data.state === 'string') open(data.state, e.time, e.actor, null);
    } else if (e.kind === 'transition') {
      if (stays.length === 0) open(e.data.from, null, null, null);
      const prev = stays[stays.length - 1];
      const gap = prev !== undefined && prev.state !== e.data.from;
      close(e.time);
      open(e.data.to, e.time, e.actor, e.data, gap);
    }
  }

  const last = stays[stays.length - 1];
  if (last && last.enteredAt !== null) {
    if (finalStates.includes(last.state)) {
      last.leftAt = last.enteredAt;
      last.durationSeconds = 0;
    } else {
      last.durationSeconds = secondsBetween(last.enteredAt, now.toISOString());
    }
  }
  return stays;
}

/** `/events` serves bare events; older fixtures wrap them in a feed item. */
export function unwrapEvent(item: unknown): RigEvent {
  const wrapped = item as { event?: RigEvent };
  return wrapped.event ?? (item as RigEvent);
}

export const isTransition = (e: RigEvent): e is TransitionEvent => e.kind === 'transition';
