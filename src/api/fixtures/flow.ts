// `/v1/flow` for the open and finished tasks of `tasksFixture`, plus each task's status.
// Written out rather than derived: index.ts re-exports this file, so it cannot import from it.
import type { FlowSnapshot, TaskReason, TaskStatus } from '../types';

const reason = (key: string, text: string, sinceBasis = 'state_entered'): TaskReason => ({
  key,
  kind: key.split(':')[0]!,
  text,
  since: '2026-11-29T09:00:00.000Z',
  sinceBasis,
});

const waitingOnAda = reason('waiting_on:ada', 'ada', 'requested');
const waitingOnBen = reason('waiting_on:ben', 'ben', 'requested');
const needsMerge = reason('human_action:merge', 'merge');
const limitReached = reason('limit_reached', 'Retry limit reached');
const blockingFindings = { ...reason('blocking_findings', 'Open blocking findings'), since: null };

/** By task id. An open task that is not listed is on track. */
export const flowTaskStatusFixture: Record<string, { status: TaskStatus; reasons: TaskReason[] }> =
  {
    't-0001': { status: 'unassessed', reasons: [] },
    't-0007': { status: 'stuck', reasons: [limitReached, blockingFindings] },
    't-0010': { status: 'yours', reasons: [waitingOnAda] },
    't-0011': { status: 'stuck', reasons: [waitingOnBen] },
    't-0014': { status: 'stuck', reasons: [needsMerge] },
    't-0015': { status: 'stuck', reasons: [needsMerge] },
  };

const counts = (yours: number, stuck: number, onTrack: number, unassessed: number) => ({
  open: yours + stuck + onTrack + unassessed,
  yours,
  stuck,
  onTrack,
  unassessed,
});
const state = (name: string, c: ReturnType<typeof counts>, finished = 0) => ({
  name,
  declared: true,
  final: finished > 0,
  ...c,
  finished,
});
const edge = (from: string, to: string) => ({ from, to, declared: true });
const person = (subject: string, c: ReturnType<typeof counts>, waitingFor = 0) => ({
  subject,
  ...c,
  waitingFor,
  waitingSince: waitingFor ? '2026-11-29T09:00:00.000Z' : null,
});

export const flowFixture: FlowSnapshot = {
  asOf: '2026-11-30T12:00:00.000Z',
  nextExpiry: '2026-11-30T12:01:12.000Z',
  thresholds: { inactiveDays: 5, oldDays: 28, finishedDays: 7 },
  totals: { ...counts(1, 4, 10, 1), needsSomeone: 2, finished: 4 },
  workflows: [
    {
      name: 'default',
      version: 1,
      basis: 'declared',
      initial: 'planned',
      oldInitial: 0,
      states: [
        state('implementing', counts(0, 1, 4, 0)),
        state('merged', counts(0, 0, 0, 0), 4),
        state('planned', counts(0, 0, 3, 1)),
        state('reviewed', counts(1, 1, 2, 0)),
        state('verified', counts(0, 2, 1, 0)),
      ],
      edges: [
        edge('implementing', 'reviewed'),
        edge('planned', 'implementing'),
        edge('reviewed', 'implementing'),
        edge('reviewed', 'verified'),
        edge('verified', 'implementing'),
        edge('verified', 'merged'),
      ],
    },
  ],
  people: [
    person('ada', counts(0, 1, 4, 0), 1),
    person('ben', counts(0, 1, 3, 1), 1),
    person('cyd', counts(1, 1, 2, 0)),
    person('dee', counts(0, 2, 1, 0)),
  ],
  reasons: [
    { ...needsMerge, count: 2 },
    { ...blockingFindings, count: 1 },
    { ...limitReached, count: 1 },
    { ...waitingOnBen, count: 1 },
  ],
  yours: [
    {
      id: 't-0010',
      repo: 'rig-hq',
      short: 't-0010',
      slug: 'task-10',
      title: 'Fixture task 10',
      state: 'reviewed',
      previous: 'implementing',
      workflow: { name: 'default', version: 1 },
      parent: null,
      external: 'jira:PROJ-10',
      openFindings: 1,
      openBlocking: 0,
      rounds: 0,
      developers: ['cyd'],
      created: '2026-11-25T17:00:00.000Z',
      updated: '2026-11-30T05:20:00.000Z',
      ingestedAt: '2026-11-30T05:20:00.000Z',
      href: '/v1/tasks/t-0010?repo=rig-hq',
      status: 'yours',
      reasons: [waitingOnAda],
    },
  ],
};
