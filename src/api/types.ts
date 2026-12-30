// Hand-written types for the rig-hq API (docs/openapi.json) as the BFF serves it.

export type TaskKey = `${string}/${string}`;

export const taskKey = (repo: string, id: string): TaskKey => `${repo}/${id}`;

export interface WorkflowRef {
  name: string;
  version: number;
}

export interface TaskSummary {
  id: string;
  repo: string;
  short: string;
  slug: string;
  title: string;
  state: string;
  stateEnteredAt?: string | null;
  previous: string | null;
  workflow: WorkflowRef;
  parent: string | null;
  external: string | null;
  /** Untyped in the contract. */
  pr?: unknown;
  openFindings: number;
  openBlocking: number;
  /** Viewer-specific assessment. Absent without an active request or on older HQ. */
  attention?: unknown;
  guidance?: unknown;
  rounds: number;
  developers: string[];
  created: string;
  updated: string;
  ingestedAt: string;
  href: string;
  /** Only with `with_status=true`; null when finished. */
  status?: TaskStatus | null;
  reasons?: TaskReason[];
}

export type TaskStatus = 'yours' | 'stuck' | 'unassessed' | 'on_track';

export interface TaskReason {
  key: string;
  kind: string;
  text: string;
  /** Null when HQ does not know when the state was entered. */
  since: string | null;
  sinceBasis: string;
}

export interface TaskPage {
  items: TaskSummary[];
  next: string | null;
}

export interface TaskDetail extends TaskSummary {
  task?: unknown;
  findings?: unknown[];
  notes?: unknown[];
  children?: TaskSummary[];
}

interface EventBase {
  v: number;
  id: string;
  seq: number;
  time: string;
  actor: string;
}

export interface TransitionData {
  from: string;
  to: string;
  sha?: string;
  pr?: unknown;
  reason?: string;
}

export type RigEvent =
  | (EventBase & { kind: 'transition'; data: TransitionData })
  | (EventBase & { kind: 'field'; data: { name: string; value: unknown } })
  | (EventBase & { kind: 'count'; data: { name: string; value: number } })
  | (EventBase & {
      kind: 'finding-status';
      data: { finding: string; status: string };
    })
  | (EventBase & { kind: 'external'; data: { ref: string } })
  | (EventBase & {
      kind:
        | 'eval'
        | 'claim'
        | 'created'
        | 'finding'
        | 'note'
        | 'parent'
        | 'tracker-sync'
        | 'tracker-report'
        | 'tracker-push'
        | 'usage';
      data: unknown;
    });

export type RigEventKind = RigEvent['kind'];

export interface FeedItem {
  repo: string;
  task: string | null;
  developer: string;
  clone: string;
  receivedAt: string;
  event: RigEvent;
  /** The task's workflow; missing on an older HQ. */
  workflow?: WorkflowRef | null;
}

export interface FeedPage {
  items: FeedItem[];
  next: string;
}

export interface TaskEventsPage {
  items: (RigEvent | FeedItem)[];
  next: string | null;
}

export interface Developer {
  subject: string;
  teams: string[];
  firstSeen: string | null;
  /** Ingest time. */
  lastSeen: string | null;
  /** Time of the developer's newest event; rig-hq 0.3.0 and later. */
  lastEventAt?: string | null;
}

export interface DeveloperList {
  items: Developer[];
}

export interface Team {
  name: string;
  members: string[];
  repos: string[];
  createdAt: string;
}

export interface TeamList {
  items: Team[];
}

export interface Repo {
  key: string;
  teams: string[];
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface RepoList {
  items: Repo[];
}

export interface FlowStats {
  count: number;
  p50: number | null;
  p85: number | null;
  p95: number | null;
  mean: number | null;
}

export interface TimeInState {
  p50: number;
  total: number;
}

export interface FlowGroup {
  key: string;
  throughput: number;
  cycleTime: FlowStats;
  leadTime: FlowStats;
  timeInState: Record<string, TimeInState>;
}

export interface FlowMetrics {
  window: { from: string; to: string };
  total: Omit<FlowGroup, 'key'>;
  groups?: FlowGroup[];
  buckets?: {
    start: string;
    end: string;
    throughput: number;
    cycleTime: FlowStats;
    leadTime: FlowStats;
  }[];
}

export interface FlowStates {
  generatedAt: string;
  states: {
    state: string;
    count: number;
    age: { p50: number; p85: number; p95: number; max: number };
  }[];
}

export interface SummaryItem {
  id: string;
  repo: string;
  slug: string;
  state: string;
  updated: string;
  href: string;
}

export interface SummaryBucket {
  count: number;
  items: SummaryItem[];
}

export interface Summary {
  team: string | null;
  generatedAt: string;
  total: number;
  inFlight: number;
  byState: Record<string, number>;
  inFlightByDeveloper: Record<string, number>;
  blocked: SummaryBucket;
  stale: SummaryBucket;
  nearRoundLimit: SummaryBucket;
}

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
}

export interface Me {
  subject: string;
  name: string;
}

export interface Healthz {
  status?: string;
  version?: string;
}

export interface WorkflowGraph {
  name: string;
  version: number | null;
  /** The declared start state; absent when rig-hq holds no definition. */
  initial?: string;
  /** Optional author metadata. Grouping never implies an edge or a gate. */
  groups?: { name: string; states: string[] }[];
  states: { name: string; final: boolean; count: number; group?: string }[];
  /** `from` is a state name, or `'*'` for traffic only a wildcard rule allows. */
  edges: { from: string; to: string; count: number }[];
}

export interface WorkflowList {
  items: WorkflowGraph[];
}

export function isReviewChange(event: RigEvent) {
  return event.kind === 'field' && event.data?.name === 'reviewRequest';
}

export type OverviewMode = 'attention' | 'mine' | 'blocked' | 'blocking' | 'unknown' | 'all';
export type WorkflowCounts = WorkflowRef &
  Record<OverviewMode, number> & {
    oldest: string | null;
    firstRepo?: string;
    firstId?: string;
  };
export interface OverviewPage extends TaskPage {
  revision: string;
  asOf: string;
  groups: WorkflowCounts[];
}

/** `GET /v1/flow`. */
export interface FlowSnapshot {
  asOf: string;
  nextExpiry: string | null;
  thresholds: { inactiveDays: number; oldDays: number; finishedDays: number };
  totals: FlowCounts & { needsSomeone: number; finished: number };
  workflows: FlowWorkflow[];
  people: FlowPerson[];
  reasons: FlowReason[];
  yours: TaskSummary[];
}

/** `open` is the sum of the other four. */
export interface FlowCounts {
  open: number;
  yours: number;
  stuck: number;
  onTrack: number;
  unassessed: number;
}

export interface FlowWorkflow {
  name: string;
  version: number;
  basis: 'declared' | 'observed';
  initial: string | null;
  oldInitial: number;
  states: (FlowCounts & { name: string; declared: boolean; final: boolean; finished: number })[];
  edges: { from: string; to: string; declared: boolean }[];
}

export interface FlowPerson extends FlowCounts {
  subject: string;
  waitingFor: number;
  waitingSince: string | null;
}

export interface FlowReason extends TaskReason {
  count: number;
}

/** Whole millionths of a US dollar; `low` equals `high` when the price is certain. */
export interface Cost {
  low: number;
  high: number;
}

export interface CostTokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  output: number;
  reasoning: number;
  total: number;
}

export interface CostSum {
  records: number;
  tokens: CostTokens;
  /** Covers priced records only; null when nothing has a price. */
  cost: Cost | null;
  complete: boolean;
  unpricedModels: number;
}

export type UnpricedReason = 'unknown_model' | 'before_first_price';

export interface Unpriced {
  model: string;
  reason: UnpricedReason;
  records: number;
  tokens: number;
}

export interface PriceEntry {
  from: string;
  source: string;
}

export interface CostLine {
  source: string;
  session: string;
  agent: string | null;
  agentType: string | null;
  model: string;
  at: string;
  /** Counts the harness did not report are left out. */
  tokens: Partial<CostTokens>;
  cost: Cost | null;
  unpriced: UnpricedReason | null;
  pricesFrom: string | null;
}

/** `GET /v1/tasks/{id}/cost`. */
export interface TaskCost {
  currency: 'USD';
  total: CostSum;
  lines: CostLine[];
  unpriced: Unpriced[];
  prices: PriceEntry[];
}

/** `GET /v1/metrics/cost`. */
export interface CostMetrics {
  window: { from: string; to: string };
  currency: 'USD';
  total: CostSum;
  /** True when every record in `total` has an agent. An answer may lack it. */
  agentsOnly?: boolean;
  /** `key` is empty for a record with no agent type. */
  groups: (CostSum & { key: string })[];
  buckets: (CostSum & { start: string; end: string })[];
  closedTasks: { total: number; withoutUsage: number };
  unpriced: Unpriced[];
  prices: PriceEntry[];
}
