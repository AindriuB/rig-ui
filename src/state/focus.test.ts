import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  developersFixture,
  FIX_LOOP_REPO,
  FIX_LOOP_TASK_ID,
  fixLoopHistoryFixture,
  reposFixture,
  tasksFixture,
  teamsFixture,
  workflowsFixture,
} from '../api/fixtures';
import { taskKey } from '../api/types';
import { edgeId, selectLit, type Focus } from './focus';
import { resetStore, useStore } from './store';

const graph = workflowsFixture[0]!;
const FL = taskKey(FIX_LOOP_REPO, FIX_LOOP_TASK_ID);

function seed(withEvents: boolean) {
  useStore.setState({
    tasks: new Map(tasksFixture.map((t) => [taskKey(t.repo, t.id), t])),
    teams: teamsFixture,
    repos: reposFixture,
    developers: developersFixture,
    events: withEvents
      ? fixLoopHistoryFixture.map((item) => ({ cursor: item.event.id, item, event: item.event }))
      : [],
  });
}

const lit = (focus: Focus) => {
  useStore.getState().setFocus(focus);
  return selectLit(useStore.getState(), graph);
};
const arr = (s: Set<string>) => [...s].sort();
const transitionIds = () =>
  fixLoopHistoryFixture.filter((i) => i.event.kind === 'transition').map((i) => i.event.id);

beforeEach(() => {
  resetStore();
  seed(true);
});

describe('focus store', () => {
  it('AC1 focus and selection are independent; reset clears', () => {
    const s = () => useStore.getState();
    s().setSelection({ kind: 'task', key: 'a/b' });
    s().setFocus({ kind: 'state', state: 'planned' });
    expect(s().selection).toEqual({ kind: 'task', key: 'a/b' });
    s().setSelection({ kind: 'none' });
    expect(s().focus).toEqual({ kind: 'state', state: 'planned' });
    s().land('e-1');
    resetStore();
    expect(s().focus).toEqual({ kind: 'none' });
    expect(s().landing).toBeNull();
  });
  it('AC7 land sets landing with the current time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(12345);
    useStore.getState().land('e-9');
    vi.useRealTimers();
    expect(useStore.getState().landing).toEqual({ eventId: 'e-9', at: 12345 });
  });
});

describe('selectLit', () => {
  it('none is inactive', () => {
    const l = lit({ kind: 'none' });
    expect(l.active).toBe(false);
    expect(l.states.size + l.edges.size + l.tasks.size).toBe(0);
  });
  it('AC3 state', () => {
    const l = lit({ kind: 'state', state: 'reviewed' });
    expect(l.primary).toBe('reviewed');
    expect(arr(l.states)).toEqual(['implementing', 'reviewed', 'verified']);
    expect(arr(l.edges)).toEqual(
      ['implementing->reviewed', 'reviewed->implementing', 'reviewed->verified'].sort(),
    );
    const inState = tasksFixture.filter((t) => t.state === 'reviewed');
    expect(l.tasks.size).toBe(inState.length);
    expect(l.tasks.has(FL)).toBe(false);
    for (const t of inState) {
      expect(l.repos.has(t.repo)).toBe(true);
      expect(t.developers.every((d) => l.developers.has(d))).toBe(true);
    }
    expect(l.events.size).toBe(4);
  });
  it('edge', () => {
    const l = lit({ kind: 'edge', from: 'reviewed', to: 'implementing' });
    expect(arr(l.edges)).toEqual(['reviewed->implementing']);
    expect(arr(l.states)).toEqual(['implementing', 'reviewed']);
    expect(l.events.size).toBe(1);
    expect(l.tasks.has(FL)).toBe(true);
    expect(l.developers.size).toBe(1);
  });
  it('bus', () => {
    const l = lit({ kind: 'bus', to: 'implementing', from: ['planned', 'reviewed', 'verified'] });
    expect(l.primary).toBe('implementing');
    expect(l.edges.size).toBe(3);
    expect(l.edges.has(edgeId('planned', 'implementing'))).toBe(true);
    expect(l.events.size).toBe(3);
  });
  it('wildcard', () => {
    const l = lit({ kind: 'wildcard', to: 'implementing', from: ['reviewed'] });
    expect(arr(l.edges)).toEqual(['reviewed->implementing']);
    expect(arr(l.states)).toEqual(['implementing', 'planned', 'reviewed', 'verified']);
    expect(l.events.size).toBe(1);
  });
  it('AC6 developer', () => {
    const l = lit({ kind: 'developer', subject: 'ada' });
    expect(arr(l.developers)).toEqual(['ada']);
    expect(l.avatars).toBe(true);
    const mine = tasksFixture.filter((t) => t.developers.includes('ada'));
    expect(l.tasks.size).toBe(mine.length);
    let sum = 0;
    for (const n of l.counts!.values()) sum += n;
    expect(sum).toBe(mine.length);
    expect(l.counts!.get('implementing')).toBe(
      mine.filter((t) => t.state === 'implementing').length,
    );
    expect(l.edges.size).toBeGreaterThan(0);
  });
  it('repo', () => {
    const l = lit({ kind: 'repo', key: 'rig-ui' });
    const mine = tasksFixture.filter((t) => t.repo === 'rig-ui');
    expect(l.tasks.size).toBe(mine.length);
    expect(arr(l.repos)).toEqual(['rig-ui']);
    expect(l.counts).not.toBeNull();
    expect(l.avatars).toBe(false);
  });
  it('team', () => {
    const l = lit({ kind: 'team', name: 'platform' });
    expect(arr(l.repos)).toEqual(['rig', 'rig-hq']);
    expect(l.tasks.size).toBe(tasksFixture.filter((t) => t.repo !== 'rig-ui').length);
    expect(l.events.size).toBe(transitionIds().length + 1);
  });
  it('AC4 task trail from events', () => {
    const l = lit({ kind: 'task', key: FL });
    expect(l.primary).toBe('implementing');
    expect(arr(l.edges)).toEqual(
      [
        'planned->implementing',
        'implementing->reviewed',
        'reviewed->implementing',
        'reviewed->verified',
        'verified->implementing',
      ].sort(),
    );
    expect(l.avatars).toBe(true);
    expect(arr(l.developers)).toEqual(['ada', 'ben']);
    expect(l.tasks.size).toBe(1);
  });
  it('AC4 task without events uses previous -> state', () => {
    seed(false);
    const l = lit({ kind: 'task', key: FL });
    expect(arr(l.edges)).toEqual(['verified->implementing']);
    expect(l.avatars).toBe(true);
  });
  it('event', () => {
    const item = fixLoopHistoryFixture.find((i) => i.event.kind === 'transition')!;
    const l = lit({ kind: 'event', eventId: item.event.id });
    expect(arr(l.events)).toEqual([item.event.id]);
    expect(arr(l.edges)).toEqual(['planned->implementing']);
    expect(l.primary).toBe('implementing');
    expect(l.tasks.has(FL)).toBe(true);
    expect(l.avatars).toBe(true);
  });
  it('event on a task in another workflow still lights event, task, developer, repo', () => {
    const item = fixLoopHistoryFixture.find((i) => i.event.kind === 'transition')!;
    const other = { ...graph, name: 'other-workflow' };
    useStore.getState().setFocus({ kind: 'event', eventId: item.event.id });
    const l = selectLit(useStore.getState(), other);
    expect(arr(l.events)).toEqual([item.event.id]);
    expect(l.tasks.has(FL)).toBe(true);
    expect(l.developers.has(item.developer)).toBe(true);
    expect(l.repos.has(item.repo)).toBe(true);
    expect(l.states.size + l.edges.size).toBe(0);
    expect(l.primary).toBeNull();
  });
  it('task-creation event in the shown workflow lights its destination, primary = to', () => {
    const base = fixLoopHistoryFixture.find((i) => i.event.kind === 'transition')!;
    const ev = {
      ...base.event,
      id: 'e-create',
      data: { from: '', to: 'planned' },
    } as typeof base.event;
    const item = { ...base, event: ev } as typeof base;
    useStore.setState({ events: [{ cursor: ev.id, item, event: ev }] });
    const l = lit({ kind: 'event', eventId: ev.id });
    expect(l.primary).toBe('planned');
    expect(arr(l.states)).toEqual(['planned']);
    expect(l.edges.size).toBe(0);
    expect(l.events.has(ev.id)).toBe(true);
  });
  it('AC5 kpi fix-loop', () => {
    const l = lit({ kind: 'kpi', kpi: 'fix-loop' });
    expect(arr(l.edges)).toEqual(['reviewed->implementing', 'verified->implementing']);
    expect(arr(l.tasks)).toEqual([FL]);
    expect(l.counts!.get('implementing')).toBe(1);
    expect(l.events.size).toBe(2);
  });
  it('AC5 kpi in-progress', () => {
    const l = lit({ kind: 'kpi', kpi: 'in-progress' });
    expect(arr(l.states)).toEqual(['implementing', 'planned', 'reviewed', 'verified']);
    expect(arr(l.edges)).toEqual(
      ['planned->implementing', 'implementing->reviewed', 'reviewed->verified'].sort(),
    );
    expect(l.tasks.size).toBe(tasksFixture.filter((t) => t.state !== 'merged').length);
    expect(l.counts).toBeNull();
  });
});

describe('* edges', () => {
  const wild = {
    ...graph,
    states: [...graph.states, { name: 'stopped', final: false, count: 0 }],
    edges: [{ from: '*', to: 'stopped', count: 2 }, ...graph.edges],
  };
  const base = fixLoopHistoryFixture.find((i) => i.event.kind === 'transition')!;
  const ev = {
    ...base.event,
    id: 'e-stop',
    data: { from: 'reviewed', to: 'stopped' },
  } as typeof base.event;
  const withStop = () =>
    useStore.setState({
      events: [{ cursor: ev.id, item: { ...base, event: ev } as typeof base, event: ev }],
    });
  const litW = (focus: Focus) => {
    useStore.getState().setFocus(focus);
    return selectLit(useStore.getState(), wild);
  };

  it('AC7 an event with no explicit edge lights *->X and its concrete states', () => {
    withStop();
    const l = litW({ kind: 'event', eventId: ev.id });
    expect(arr(l.edges)).toEqual(['*->stopped']);
    expect(arr(l.states)).toEqual(['reviewed', 'stopped']);
    expect(l.states.has('*')).toBe(false);
  });
  it('AC7 state focus lights *->X without adding * to states', () => {
    const l = litW({ kind: 'state', state: 'stopped' });
    expect(arr(l.edges)).toEqual(['*->stopped']);
    expect(arr(l.states)).toEqual(['stopped']);
  });
  it('AC7 edge focus on *->X lights the events that resolve to it', () => {
    withStop();
    const l = litW({ kind: 'edge', from: '*', to: 'stopped' });
    expect(arr(l.edges)).toEqual(['*->stopped']);
    expect(arr(l.events)).toEqual(['e-stop']);
    expect(l.states.has('*')).toBe(false);
  });
  it('AC7 developer focus lights *->X for folded transitions', () => {
    withStop();
    const l = litW({ kind: 'developer', subject: base.developer });
    expect(l.edges.has('*->stopped')).toBe(true);
    expect(l.states.has('*')).toBe(false);
  });
  it('AC7 an explicit edge wins over *->X', () => {
    const both = { ...wild, edges: [...wild.edges, { from: 'reviewed', to: 'stopped', count: 1 }] };
    withStop();
    useStore.getState().setFocus({ kind: 'event', eventId: ev.id });
    const l = selectLit(useStore.getState(), both);
    expect(arr(l.edges)).toEqual(['reviewed->stopped']);
  });
});
