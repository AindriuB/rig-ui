import type { RigEvent, TaskSummary } from '../../api/types';

// HQ supplies review requests. Never infer these fields from
// state names, contributor lists, recorded SHAs or the viewer's display name.
type Assessment = {
  v: 1;
  state: string;
  status: 'progress' | 'waiting' | 'blocked';
  reason: string;
  next?: string;
  waitingOn?: string;
  waitingOnViewer: boolean;
  waitingSince?: string;
  reviewRevision?: string;
  checks?: { stage: string; status: 'pass' | 'fail' | 'missing' | 'stale'; evalId?: string }[];
  head?: string;
  freshness?: 'current' | 'stale' | 'unknown';
  headObservedAt?: string;
  headExpiresAt?: string;
  evidenceEventId?: string;
};

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

export function assessment(task: TaskSummary): Assessment | undefined {
  const a = task.attention;
  if (
    !record(a) ||
    a.v !== 1 ||
    a.state !== task.state ||
    (a.status !== 'progress' && a.status !== 'waiting' && a.status !== 'blocked') ||
    !text(a.reason) ||
    typeof a.waitingOnViewer !== 'boolean' ||
    (a.status === 'progress' && a.waitingOnViewer)
  )
    return;
  for (const key of ['next', 'waitingOn', 'waitingSince', 'head', 'evidenceEventId']) {
    if (a[key] !== undefined && !text(a[key])) return;
  }
  if (typeof a.waitingSince === 'string' && !Number.isFinite(Date.parse(a.waitingSince))) return;
  if (a.reviewRevision !== undefined) {
    if (
      !text(a.reviewRevision) ||
      !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(a.reviewRevision) ||
      a.status !== 'waiting' ||
      !text(a.waitingOn) ||
      !text(a.waitingSince)
    )
      return;
  }
  if (
    a.checks !== undefined &&
    (!a.reviewRevision ||
      !Array.isArray(a.checks) ||
      !a.checks.every(
        (c) =>
          record(c) &&
          text(c.stage) &&
          (c.status === 'missing' ||
            ((c.status === 'pass' || c.status === 'fail' || c.status === 'stale') &&
              text(c.evalId))),
      ))
  )
    return;
  return a as Assessment;
}

// Raw v1 evaluations may be present even when HQ does not fold evals.
// These are historical observations, never a decision about current eligibility.
export function evaluation(event: RigEvent) {
  if (event.v !== 1 || event.kind !== 'eval') return [];
  return readEvaluation(event.data, event.actor, event.time, event.id);
}

function readEvaluation(d: unknown, actor: unknown, time: unknown, eventId?: string) {
  if (!text(actor) || !text(time) || !Number.isFinite(Date.parse(time))) return [];
  if (!record(d) || !text(d.stage) || !text(d.verdict) || !text(d.sha) || !text(d.id)) return [];
  return [
    {
      id: d.id,
      eventId,
      actor,
      time,
      stage: d.stage,
      verdict: d.verdict,
      sha: d.sha,
      evidence: Array.isArray(d.evidence) ? d.evidence.filter(text) : [],
    },
  ];
}

// Raw history may be paged or unavailable. Keep its event IDs for evidence
// links and supplement it with results from the task projection.
export function evaluations(eventsNewestFirst: RigEvent[], projected: unknown) {
  // The fold accepts the first valid occurrence of an evaluation ID.
  const raw = new Map(eventsNewestFirst.flatMap(evaluation).map((c) => [c.id, c]));
  if (!Array.isArray(projected)) return [...raw.values()];
  const folded = projected
    .slice()
    .reverse()
    .flatMap((d) => (record(d) ? readEvaluation(d, d.actor, d.created) : []))
    .map((c) => {
      const event = raw.get(c.id);
      raw.delete(c.id);
      return event ?? c;
    });
  // Unprojected events can arrive live before detail refresh completes.
  return [...raw.values(), ...folded];
}

export function enteredAt(task: TaskSummary, now: Date) {
  const at = task.stateEnteredAt;
  return text(at) && Date.parse(at) <= now.getTime() ? at : undefined;
}

export function recordedState(value: unknown, state: string) {
  if (!record(value) || value.state !== state) return;
  const c = value.claim;
  const claim =
    record(c) &&
    text(c.id) &&
    text(c.actor) &&
    text(c.since) &&
    Number.isFinite(Date.parse(c.since))
      ? { actor: c.actor, since: c.since }
      : undefined;
  return {
    claim,
    evals: value.evals,
    sha: text(value.stateSha) ? value.stateSha : undefined,
    reason: text(value.reason) ? value.reason : undefined,
    incomplete: typeof value.skipped === 'number' && value.skipped > 0,
  };
}

export function findingRank(item: unknown) {
  if (!record(item) || item.status !== 'open') return 3;
  if (item.severity === 'P1') return 0;
  if (item.severity === 'P2') return 1;
  return 2;
}

// Compare only the server's declared decision with its supporting observation.
// A request-time pass never establishes freshness by itself.
export function reviewFreshness(a: Assessment, now: number) {
  if (
    !a.reviewRevision ||
    !a.head ||
    !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(a.head) ||
    !text(a.headObservedAt) ||
    !text(a.headExpiresAt)
  )
    return 'unknown';
  const observed = Date.parse(a.headObservedAt);
  const expires = Date.parse(a.headExpiresAt);
  if (!(observed <= now && now < expires && expires - observed <= 90000)) return 'unknown';
  if (a.freshness === 'current' && a.head === a.reviewRevision) return 'current';
  if (a.freshness === 'stale' && a.head !== a.reviewRevision) return 'stale';
  return 'unknown';
}

type Guidance = {
  state: string;
  who: 'agent' | 'human';
  action: string;
  partial: boolean;
  blockers: { to: string; reason: string; next: string }[];
  expiresAt: string;
};

export function guidance(task: TaskSummary, now = Date.now()): Guidance | undefined {
  const g = task.guidance;
  if (
    !record(g) ||
    g.state !== task.state ||
    !text(g.action) ||
    (g.who !== 'agent' && g.who !== 'human') ||
    typeof g.partial !== 'boolean' ||
    !Array.isArray(g.blockers) ||
    !g.blockers.every((b) => record(b) && text(b.to) && text(b.reason) && text(b.next)) ||
    !text(g.expiresAt)
  )
    return;
  const remaining = Date.parse(g.expiresAt) - now;
  if (remaining > 0 && remaining <= 95000) return g as Guidance;
}
