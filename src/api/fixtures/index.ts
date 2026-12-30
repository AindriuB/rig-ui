// Typed fixtures covering every API type. Later e2e mocks import these.
import type {
  CostMetrics,
  CostSum,
  Developer,
  FeedItem,
  FlowMetrics,
  FlowStates,
  Me,
  Repo,
  RigEvent,
  Summary,
  TaskCost,
  Team,
  TaskDetail,
  TaskEventsPage,
  TaskSummary,
} from '../types';
import { workflowsFixture } from './workflows';

export { workflowsFixture };
export * from './flow';

/** All fixture timestamps hang off this instant. */
export const FIXTURE_NOW = '2026-11-30T12:00:00.000Z';
const base = Date.parse(FIXTURE_NOW);
const minutesAgo = (m: number) => new Date(base - m * 60_000).toISOString();

export const teamsFixture: Team[] = [
  {
    name: 'platform',
    members: ['ada', 'ben'],
    repos: ['rig', 'rig-hq'],
    createdAt: minutesAgo(60 * 24 * 30),
  },
  {
    name: 'interface',
    members: ['cyd', 'dee'],
    repos: ['rig-ui'],
    createdAt: minutesAgo(60 * 24 * 20),
  },
];

export const reposFixture: Repo[] = [
  { key: 'rig', teams: ['platform'], firstSeen: minutesAgo(60 * 24 * 30), lastSeen: minutesAgo(3) },
  {
    key: 'rig-hq',
    teams: ['platform'],
    firstSeen: minutesAgo(60 * 24 * 29),
    lastSeen: minutesAgo(20),
  },
  {
    key: 'rig-ui',
    teams: ['interface'],
    firstSeen: minutesAgo(60 * 24 * 10),
    lastSeen: minutesAgo(1),
  },
];

export const developersFixture: Developer[] = [
  {
    subject: 'ada',
    teams: ['platform'],
    firstSeen: minutesAgo(60 * 24 * 30),
    lastSeen: minutesAgo(2),
    lastEventAt: minutesAgo(4),
  },
  {
    subject: 'ben',
    teams: ['platform'],
    firstSeen: minutesAgo(60 * 24 * 28),
    lastSeen: minutesAgo(90),
    lastEventAt: minutesAgo(95),
  },
  {
    subject: 'cyd',
    teams: ['interface'],
    firstSeen: minutesAgo(60 * 24 * 10),
    lastSeen: minutesAgo(1),
    lastEventAt: minutesAgo(1),
  },
  {
    subject: 'dee',
    teams: ['interface'],
    firstSeen: minutesAgo(60 * 24 * 9),
    lastSeen: minutesAgo(600),
    lastEventAt: minutesAgo(610),
  },
];

const states = ['planned', 'implementing', 'reviewed', 'verified', 'merged'] as const;
const counts = [4, 5, 4, 3, 4]; // 20 tasks
const repoKeys = ['rig', 'rig-hq', 'rig-ui'];
const devKeys = ['ada', 'ben', 'cyd', 'dee'];

/** The one task with a fix loop: reviewed -> implementing happened. */
export const FIX_LOOP_TASK_ID = 't-0007';
export const FIX_LOOP_REPO = 'rig-hq';

function buildTasks(): TaskSummary[] {
  const out: TaskSummary[] = [];
  let n = 0;
  states.forEach((state, si) => {
    for (let k = 0; k < counts[si]!; k++) {
      n++;
      const id = `t-${String(n).padStart(4, '0')}`;
      const repo = repoKeys[n % 3]!;
      const dev = devKeys[n % 4]!;
      const created = minutesAgo(60 * 24 * 5 - n * 30);
      const updated = minutesAgo(600 - n * 20);
      out.push({
        id,
        repo,
        short: id,
        slug: `task-${n}`,
        title: `Fixture task ${n}`,
        state,
        previous: si === 0 ? null : states[si - 1]!,
        workflow: { name: 'default', version: 1 },
        parent: null,
        external: n % 5 === 0 ? `jira:PROJ-${n}` : null,
        pr:
          state === 'verified' || state === 'merged'
            ? { number: 100 + n, url: `https://example.test/pr/${100 + n}` }
            : undefined,
        openFindings: state === 'reviewed' ? 1 : 0,
        openBlocking: 0,
        rounds: 0,
        developers: [dev],
        created,
        updated,
        ingestedAt: updated,
        href: `/v1/tasks/${id}?repo=${repo}`,
      });
    }
  });
  // Turn the 7th task into the fix-loop task.
  const t = out.find((x) => x.id === FIX_LOOP_TASK_ID)!;
  Object.assign(t, {
    repo: FIX_LOOP_REPO,
    state: 'implementing',
    previous: 'verified',
    rounds: 3,
    developers: ['ada', 'ben'],
    href: `/v1/tasks/${t.id}?repo=${FIX_LOOP_REPO}`,
  });
  return out;
}

export const tasksFixture: TaskSummary[] = buildTasks();

let seq = 0;
function ev(kind: RigEvent['kind'], data: unknown, time: string, actor: string): RigEvent {
  seq++;
  return { v: 1, id: `e-${seq}`, seq, time, actor, kind, data } as RigEvent;
}

function feed(repo: string, task: string | null, developer: string, event: RigEvent): FeedItem {
  return {
    repo,
    task,
    developer,
    clone: `${developer}-laptop`,
    receivedAt: event.time,
    event,
  };
}

const fl = tasksFixture.find((t) => t.id === FIX_LOOP_TASK_ID)!;

/** Full history of the fix-loop task: created + 6 transitions. */
export const fixLoopHistoryFixture: FeedItem[] = (() => {
  const steps: [string, string][] = [
    ['planned', 'implementing'],
    ['implementing', 'reviewed'],
    ['reviewed', 'implementing'],
    ['implementing', 'reviewed'],
    ['reviewed', 'verified'],
    ['verified', 'implementing'],
  ];
  const items = [
    feed(fl.repo, fl.id, 'ada', ev('created', { title: fl.title }, minutesAgo(900), 'ada')),
  ];
  steps.forEach(([from, to], i) => {
    const dev = i % 2 === 0 ? 'ada' : 'ben';
    items.push(
      feed(fl.repo, fl.id, dev, ev('transition', { from, to }, minutesAgo(800 - i * 100), dev)),
    );
  });
  return items;
})();

/** 30 items of mixed kinds, newest first. */
export const feedFixture: FeedItem[] = (() => {
  const items: FeedItem[] = [];
  for (let i = 0; i < 30; i++) {
    const t = tasksFixture[i % tasksFixture.length]!;
    const dev = devKeys[i % 4]!;
    const time = minutesAgo(i * 7);
    let event: RigEvent;
    switch (i % 6) {
      case 0:
        event = ev(
          'transition',
          { from: 'implementing', to: 'reviewed', sha: 'abc1234' },
          time,
          dev,
        );
        break;
      case 1:
        event = ev('created', { title: t.title }, time, dev);
        break;
      case 2:
        event = ev('external', { ref: `jira:PROJ-${i}` }, time, dev);
        break;
      case 3:
        event = ev(
          'transition',
          { from: 'verified', to: 'merged', pr: { number: 100 + i } },
          time,
          dev,
        );
        break;
      case 4:
        event = ev('finding-status', { finding: `f-${i}`, status: 'fixed' }, time, dev);
        break;
      default:
        event = ev('note', { text: 'a note' }, time, dev);
    }
    items.push(feed(t.repo, t.id, dev, event));
  }
  return items;
})();

export const flowStatesFixture: FlowStates = {
  generatedAt: FIXTURE_NOW,
  states: states.map((state, i) => ({
    state,
    count: counts[i]!,
    age: { p50: 600 * (i + 1), p85: 1200 * (i + 1), p95: 1800 * (i + 1), max: 3600 * (i + 1) },
  })),
};

const stats = { count: 4, p50: 600, p85: 1200, p95: 1800, mean: 800 };

export const flowMetricsFixture: FlowMetrics = {
  window: { from: minutesAgo(60 * 24 * 7), to: FIXTURE_NOW },
  total: {
    throughput: counts[4]!,
    cycleTime: stats,
    leadTime: stats,
    timeInState: {},
  },
};

const openTasks = tasksFixture.filter((t) => t.state !== 'merged');
const asItem = (t: TaskSummary) => ({
  id: t.id,
  repo: t.repo,
  slug: t.slug,
  state: t.state,
  updated: t.updated,
  href: t.href,
});

export const summaryFixture: Summary = {
  team: null,
  generatedAt: FIXTURE_NOW,
  total: tasksFixture.length,
  inFlight: openTasks.length,
  byState: Object.fromEntries(states.map((s, i) => [s, counts[i]!])),
  inFlightByDeveloper: { ada: 5, ben: 4, cyd: 4, dee: 3 },
  blocked: { count: 0, items: [] },
  stale: { count: 1, items: [asItem(openTasks[0]!)] },
  nearRoundLimit: { count: 1, items: [asItem(fl)] },
};

export const taskDetailFixture: TaskDetail = { ...fl, findings: [], notes: [], children: [] };

export const taskEventsPageFixture = {
  items: [...fixLoopHistoryFixture],
  next: null,
} satisfies TaskEventsPage;

export const meFixture: Me = { subject: 'ada', name: 'Ada' };

const costSum: CostSum = {
  records: 2,
  tokens: {
    input: 206,
    cacheRead: 2526127,
    cacheWrite: 0,
    cacheWrite5m: 189536,
    cacheWrite1h: 0,
    output: 54308,
    reasoning: 0,
    total: 2770177,
  },
  cost: { low: 2769572, high: 2769572 },
  complete: true,
  unpricedModels: 0,
};

const costLine = {
  source: 'claude-code',
  session: 's-1',
  model: 'claude-opus-5',
  at: FIXTURE_NOW,
  unpriced: null,
  pricesFrom: '2026-12-29',
};

export const taskCostFixture: TaskCost = {
  currency: 'USD',
  total: costSum,
  lines: [
    {
      ...costLine,
      agent: 'a2',
      agentType: 'implementer',
      tokens: {
        input: 166,
        cacheRead: 2013117,
        cacheWrite5m: 151773,
        output: 40015,
        total: 2205071,
      },
      cost: { low: 1919523, high: 1919523 },
    },
    {
      ...costLine,
      agent: 'a1',
      agentType: 'code-reviewer',
      tokens: { input: 40, cacheRead: 513010, cacheWrite5m: 37763, output: 14293, total: 565106 },
      cost: { low: 850049, high: 850049 },
    },
  ],
  unpriced: [],
  prices: [{ from: '2026-12-29', source: 'https://example.com/pricing' }],
};

export const costMetricsFixture: CostMetrics = {
  window: flowMetricsFixture.window,
  currency: 'USD',
  total: costSum,
  agentsOnly: true,
  groups: [{ key: 'claude-opus-5', ...costSum }],
  buckets: [{ start: minutesAgo(60 * 24 * 7), end: FIXTURE_NOW, ...costSum }],
  closedTasks: { total: counts[4]!, withoutUsage: 1 },
  unpriced: [],
  prices: taskCostFixture.prices,
};
