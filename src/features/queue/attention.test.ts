import { describe, expect, it } from 'vitest';
import { taskDetailFixture as task } from '../../api/fixtures';
import {
  reviewFreshness,
  assessment,
  evaluation,
  evaluations,
  enteredAt,
  recordedState,
} from './attention';
import { queueTasks } from './model';
import { formatRoute, parseRoute } from '../../shell/routes';

const waiting = {
  v: 1,
  state: task.state,
  status: 'waiting',
  reason: 'Acceptance requested',
  waitingOn: 'Sam',
  waitingOnViewer: false,
};

describe('attention read contract', () => {
  it.each([
    undefined,
    null,
    {},
    { ...waiting, v: 2 },
    { ...waiting, reviewRevision: 'short' },
    {
      ...waiting,
      reviewRevision: 'a'.repeat(40),
      waitingSince: '2026-12-11T00:00:00Z',
      checks: [{ stage: 'test', status: 'pass' }],
    },
    { ...waiting, checks: [{ stage: 'test', status: 'fail', evalId: 'id' }] },
    { ...waiting, state: 'different' },
    { ...waiting, waitingOnViewer: 'yes' },
    { ...waiting, waitingSince: 'yesterday' },
    { ...waiting, next: {} },
    { ...waiting, status: 'progress', waitingOnViewer: true },
  ])('treats missing or inconsistent decisions as unavailable %#', (attention) => {
    expect(assessment({ ...task, attention })).toBeUndefined();
  });
  it('keeps blocking findings separate from an HQ decision and never assigns a contributor', () => {
    const t = { ...task, developers: ['Sam'], openBlocking: 1, attention: waiting };
    expect(queueTasks([t], { queueMode: 'attention' })).toHaveLength(1);
    expect(queueTasks([t], { queueMode: 'blocking' })).toHaveLength(1);
    expect(queueTasks([t], { queueMode: 'blocked' })).toHaveLength(0);
    expect(queueTasks([t], { queueMode: 'mine' })).toHaveLength(0);
  });
  it('ignores malformed evaluations, evidence references and unrelated folded state', () => {
    const e = {
      id: 'event',
      kind: 'eval' as const,
      v: 1,
      time: '2026-12-11T00:00:00Z',
      actor: 'Ada',
      seq: 7,
      data: { id: 'result', stage: 'test', verdict: 'pass', sha: 'abc', evidence: ['report', {}] },
    };
    const projected = { ...e.data, actor: e.actor, created: e.time };
    const checks = evaluations([e], [null, {}, { ...projected, id: 'older' }, projected]);
    expect(checks.map((c) => [c.id, c.eventId])).toEqual([
      ['result', 'event'],
      ['older', undefined],
    ]);
    expect(enteredAt({ ...task, stateEnteredAt: 'invalid' }, new Date())).toBeUndefined();
    expect(evaluation(e)[0]?.evidence).toEqual(['report']);
    expect(evaluation({ ...e, v: 2 })).toEqual([]);
    expect(evaluation({ ...e, data: {} })).toEqual([]);
    expect(recordedState({ state: 'other', stateSha: 'abc' }, task.state)).toBeUndefined();
  });
  it.each(['mine', 'attention', 'blocked'])(
    'preserves %s across filtered queue and task links',
    (mode) => {
      for (const path of ['/queue', '/run/example/id']) {
        const url = path + '?repo=example&queue=' + mode + '&group=step';
        expect(formatRoute(parseRoute(url))).toBe(url);
      }
    },
  );
});

describe('review branch observations', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  const revision = 'a'.repeat(40);
  const current = {
    ...waiting,
    status: 'waiting' as const,
    v: 1 as const,
    reviewRevision: revision,
    head: revision,
    freshness: 'current' as const,
    headObservedAt: new Date(now).toISOString(),
    headExpiresAt: new Date(now + 90000).toISOString(),
  };
  it('expires, rejects clock skew and never infers freshness from an equal SHA', () => {
    expect(reviewFreshness(current, now)).toBe('current');
    expect(reviewFreshness(current, now + 90000)).toBe('unknown');
    expect(reviewFreshness(current, now - 1)).toBe('unknown');
    expect(reviewFreshness({ ...current, freshness: undefined }, now)).toBe('unknown');
    expect(reviewFreshness({ ...current, head: 'b'.repeat(40) }, now)).toBe('unknown');
    expect(reviewFreshness({ ...current, headExpiresAt: 'bad' }, now)).toBe('unknown');
  });
});

describe('workflow guidance', () => {
  const now = Date.now();
  const agent = {
    state: task.state,
    action: 'review',
    who: 'agent',
    partial: false,
    blockers: [],
    expiresAt: new Date(now + 90000).toISOString(),
  };
  const human = { ...agent, who: 'human' };
  const blocked = {
    ...agent,
    partial: true,
    blockers: [{ to: 'reviewed', reason: 'Missing checks', next: 'Run checks' }],
  };
  const tasks = [agent, human, blocked].map((guidance) => ({ ...task, openBlocking: 1, guidance }));
  it('keeps findings and assignments independent of workflow decisions', () => {
    expect(queueTasks(tasks, { queueMode: 'attention' }, now)).toEqual(tasks.slice(1));
    expect(queueTasks(tasks, { queueMode: 'blocked' }, now)).toEqual(tasks.slice(2));
    expect(queueTasks(tasks, { queueMode: 'mine' }, now)).toEqual([]);
    expect(queueTasks(tasks, { queueMode: 'blocking' }, now)).toEqual(tasks);
  });
  it('drops stale, mismatched and malformed decisions', () => {
    expect(queueTasks(tasks, { queueMode: 'attention' }, now + 90000)).toEqual([]);
    for (const guidance of [
      { ...blocked, state: 'wrong' },
      { ...blocked, who: 'Sam' },
      { ...blocked, blockers: [{}] },
      { ...blocked, expiresAt: 'invalid' },
    ]) {
      expect(queueTasks([{ ...task, guidance }], { queueMode: 'attention' }, now)).toEqual([]);
    }
  });
});
