import { tasksFixture, workflowsFixture } from '../api/fixtures';
import { attentionSummary, queueTasks } from '../features/queue/model';
import { inFlight, tasksInState } from './selectors';
import { useStore } from './store';
import { workflowChoices } from './workflows';
import { taskKey } from '../api/types';

const graph = workflowsFixture[0]!;
const v2 = { ...graph, version: 2, states: [{ name: 'implementing', final: true, count: 1 }] };
const a = { ...tasksFixture[0]!, state: 'implementing' };
const b = { ...a, repo: 'second', workflow: { ...a.workflow, version: 2 } };
it('isolates same-name workflows and same task IDs across repositories', () => {
  const s = {
    ...useStore.getState(),
    workflows: [graph, v2],
    tasks: new Map([a, b].map((t) => [taskKey(t.repo, t.id), t])),
  };
  expect(inFlight(s, a)).toBe(true);
  expect(inFlight(s, b)).toBe(false);
  expect(tasksInState(s, 'default v2', 'implementing')).toEqual([b]);
  expect(workflowChoices([graph, v2], [a, b]).get('default v1')).toBe(graph);
  expect([...workflowChoices([v2], [a, b])]).toEqual([
    ['default v2', null],
    ['default v1', null],
  ]);
});
it('counts distinct tasks despite overlapping or expired assessments and never assigns contributors', () => {
  const now = Date.now();
  const review = {
    ...a,
    openBlocking: 3,
    attention: {
      v: 1,
      state: a.state,
      status: 'waiting',
      waitingOn: 'Sam',
      waitingOnViewer: false,
      reason: 'Review',
      waitingSince: new Date(now - 30000).toISOString(),
      reviewRevision: 'a'.repeat(40),
    },
    guidance: {
      state: a.state,
      action: 'review',
      who: 'agent',
      partial: true,
      expiresAt: new Date(now + 10000).toISOString(),
      blockers: [{ to: 'merged', reason: 'Missing checks', next: 'Run tests' }],
    },
  };
  const fresh = { ...review, guidance: { ...review.guidance, partial: false } };
  expect(attentionSummary([fresh], now)).toMatchObject({ reviews: 1, blocked: 1, partial: false });
  for (const task of [fresh, { ...fresh, guidance: null }]) {
    expect(attentionSummary([task], now + 11000)).toMatchObject({
      reviews: 1,
      unknown: 0,
      blocked: 0,
      partial: true,
    });
  }
  const other = { ...b, openBlocking: 0, developers: ['Sam'], guidance: review.guidance };
  expect(attentionSummary([review, review, other], now)).toEqual({
    all: 2,
    blocked: 2,
    blocking: 1,
    reviews: 1,
    unknown: 0,
    partial: true,
  });
  expect(queueTasks([review, other], { queueMode: 'reviews' }, now)).toEqual([review]);
  expect(queueTasks([review, other], { queueMode: 'unknown' }, now + 11000)).toEqual([other]);
});
it('aligns an unversioned graph with the v0 task scope', () => {
  const unversioned = { ...graph, version: null };
  const choices = workflowChoices(
    [unversioned],
    [{ ...a, workflow: { ...a.workflow, version: 0 } }],
  );
  expect([...choices]).toEqual([['default v0', unversioned]]);
});
