import { beforeEach, describe, expect, it } from 'vitest';
import {
  developersFixture,
  FIX_LOOP_REPO,
  FIX_LOOP_TASK_ID,
  FIXTURE_NOW,
  feedFixture,
  flowMetricsFixture,
  meFixture,
  summaryFixture,
  taskDetailFixture,
  taskEventsPageFixture,
  fixLoopHistoryFixture,
  reposFixture,
  teamsFixture,
  tasksFixture,
  workflowsFixture,
} from '../api/fixtures';
import { taskKey } from '../api/types';
import {
  activeDeveloperCount,
  filterTasks,
  finalStates,
  inFlight,
  openCountByRepo,
  openCountByTeam,
  presence,
  activityContributor,
  tasksInState,
  visibleTasks,
  wipCount,
} from './selectors';
import { resetStore, useStore } from './store';

const empty: { repos: string[]; developers: string[]; states: string[] } = {
  repos: [],
  developers: [],
  states: [],
};

beforeEach(() => {
  resetStore();
  useStore.setState({
    tasks: new Map(tasksFixture.map((t) => [taskKey(t.repo, t.id), t])),
    teams: teamsFixture,
    repos: reposFixture,
    developers: developersFixture,
  });
});

describe('fixtures', () => {
  it('meet the stated coverage', () => {
    expect(teamsFixture.length).toBeGreaterThanOrEqual(2);
    expect(reposFixture.length).toBeGreaterThanOrEqual(3);
    expect(developersFixture.length).toBeGreaterThanOrEqual(4);
    expect(tasksFixture).toHaveLength(20);
    expect(new Set(tasksFixture.map((t) => t.state)).size).toBe(5);
    expect(feedFixture).toHaveLength(30);
    const kinds = feedFixture.map((f) => f.event.kind);
    expect(kinds).toContain('external');
    expect(feedFixture.some((f) => f.event.kind === 'transition' && f.event.data.pr)).toBe(true);
    expect(flowMetricsFixture.total.throughput).toBeGreaterThan(0);
    expect(summaryFixture.total).toBe(tasksFixture.length);
    expect(taskDetailFixture.id).toBe(FIX_LOOP_TASK_ID);
    expect(taskEventsPageFixture.items).toHaveLength(fixLoopHistoryFixture.length);
    const keys = taskEventsPageFixture.items.map((f) => f.event);
    const ascending = [...keys].sort((x, y) => x.seq - y.seq || x.id.localeCompare(y.id));
    expect(keys.map((e) => e.id)).toEqual(ascending.map((e) => e.id));
    expect(meFixture.subject).toBeTruthy();
    expect(fixLoopHistoryFixture.length).toBeGreaterThanOrEqual(6);
    expect(fixLoopHistoryFixture[0]!.event.kind).toBe('created');
    expect(
      fixLoopHistoryFixture.every((f) => f.task === FIX_LOOP_TASK_ID && f.repo === FIX_LOOP_REPO),
    ).toBe(true);
  });
});

describe('filterTasks', () => {
  const run = (f: Partial<typeof empty> & { team?: string }) =>
    filterTasks(tasksFixture, { ...empty, ...f }, teamsFixture);

  it('empty filters keep everything', () => {
    expect(run({})).toHaveLength(20);
  });
  it('team keeps only its repos', () => {
    const r = run({ team: 'interface' });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((t) => t.repo === 'rig-ui')).toBe(true);
    expect(r).toHaveLength(tasksFixture.filter((t) => t.repo === 'rig-ui').length);
  });
  it('repos keeps either', () => {
    const r = run({ repos: ['rig', 'rig-ui'] });
    expect(r.every((t) => t.repo === 'rig' || t.repo === 'rig-ui')).toBe(true);
    expect(new Set(r.map((t) => t.repo)).size).toBe(2);
  });
  it('repos and developers combine with AND', () => {
    const r = run({ repos: ['rig'], developers: ['ada'] });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((t) => t.repo === 'rig' && t.developers.includes('ada'))).toBe(true);
    expect(r.length).toBeLessThan(run({ repos: ['rig'] }).length);
  });
  it('states keeps any-of', () => {
    const r = run({ states: ['planned', 'merged'] });
    expect(r).toHaveLength(8);
  });
  it('visibleTasks reads the store', () => {
    useStore.getState().setFilters({ states: ['verified'] });
    expect(visibleTasks(useStore.getState())).toHaveLength(3);
    useStore.getState().clearFilters();
    expect(visibleTasks(useStore.getState())).toHaveLength(20);
  });
});

describe('open counts and final states', () => {
  it('falls back to merged and done', () => {
    expect(finalStates(useStore.getState())).toEqual(['merged', 'done']);
  });
  it('uses final states from workflows', () => {
    useStore.setState({ workflows: workflowsFixture });
    expect(finalStates(useStore.getState())).toEqual(['merged']);
  });
  it('inFlight excludes final and stopped', () => {
    const s = useStore.getState();
    const base = tasksFixture[0]!;
    expect(inFlight(s, base)).toBe(true);
    expect(inFlight(s, { ...base, state: 'merged' })).toBe(false);
    expect(inFlight(s, { ...base, state: 'stopped' })).toBe(false);
  });
  it('counts per repo and team match a hand count', () => {
    const open = tasksFixture.filter((t) => t.state !== 'merged');
    const s = useStore.getState();
    const byRepo = openCountByRepo(s);
    for (const r of ['rig', 'rig-hq', 'rig-ui'])
      expect(byRepo.get(r) ?? 0).toBe(open.filter((t) => t.repo === r).length);
    const byTeam = openCountByTeam(s);
    expect(byTeam.get('platform')).toBe(open.filter((t) => t.repo !== 'rig-ui').length);
    expect(byTeam.get('interface')).toBe(open.filter((t) => t.repo === 'rig-ui').length);
  });
});

describe('tasksInState and owner', () => {
  it('sorts by stateSince, falling back to updated, oldest first', () => {
    const inImpl = tasksFixture.filter((t) => t.state === 'implementing');
    const newest = inImpl.reduce((a, b) => (a.updated > b.updated ? a : b));
    // Without stateSince: ordered by updated.
    const plain = tasksInState(useStore.getState(), 'default v1', 'implementing');
    expect(plain.map((t) => t.updated)).toEqual([...plain.map((t) => t.updated)].sort());
    // Make the newest the oldest in this session.
    useStore.setState({
      stateSince: new Map([[taskKey(newest.repo, newest.id), '2000-01-01T00:00:00Z']]),
    });
    const after = tasksInState(useStore.getState(), 'default v1', 'implementing');
    expect(after[0]!.id).toBe(newest.id);
  });
  it('activityContributor prefers lastActor, then last developer, then unknown', () => {
    const t = tasksFixture.find((x) => x.id === FIX_LOOP_TASK_ID)!;
    const k = taskKey(t.repo, t.id);
    expect(activityContributor(useStore.getState(), k)).toBe('ben');
    useStore.setState({ lastActor: new Map([[k, 'dee']]) });
    expect(activityContributor(useStore.getState(), k)).toBe('dee');
    expect(activityContributor(useStore.getState(), 'x/y')).toBe('unknown');
  });
});

describe('presence', () => {
  const now = new Date(FIXTURE_NOW);
  it('follows the 5-minute rule', () => {
    useStore.setState({
      lastEventAt: new Map([
        ['ada', new Date(now.getTime() - 4 * 60_000).toISOString()],
        ['ben', new Date(now.getTime() - 6 * 60_000).toISOString()],
      ]),
    });
    const s = useStore.getState();
    expect(presence(s, 'ada', now)).toBe('active');
    expect(presence(s, 'ben', now)).toBe('idle');
    expect(presence(s, 'cyd', now)).toBe('idle');
    expect(activeDeveloperCount(s, now)).toBe(1);
  });
  it('wipCount counts owned in-flight non-planned tasks', () => {
    const s = useStore.getState();
    const hand = tasksFixture.filter(
      (t) => t.state !== 'planned' && t.state !== 'merged' && t.developers.at(-1) === 'ada',
    ).length;
    expect(wipCount(s, 'ada')).toBe(hand);
  });
});
