import { describe, expect, it } from 'vitest';
import { taskDetailFixture as task } from '../../api/fixtures';
import { assessment, evaluation, evaluations, enteredAt, recordedState } from './attention';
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
