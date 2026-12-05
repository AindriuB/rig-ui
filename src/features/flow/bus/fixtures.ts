import type { BusInput } from './layout';

const st = (name: string, final = false) => ({ name, final, count: 1 });

/** kit-loop as rig-hq serves it today: observed edges only, no gates, no `*`. */
export const kitLoopFixture: BusInput = {
  name: 'kit-loop',
  states: [
    st('intake'),
    st('planned'),
    st('implementing'),
    st('reviewed'),
    st('verified'),
    st('pr_open'),
    st('ci_green'),
    st('ready'),
    st('merged', true),
    st('changes'),
    st('stopped'),
    st('resumed'),
  ],
  edges: [
    { from: 'intake', to: 'planned', count: 12 },
    { from: 'planned', to: 'intake', count: 2 },
    { from: 'planned', to: 'implementing', count: 20 },
    { from: 'implementing', to: 'reviewed', count: 18 },
    { from: 'implementing', to: 'stopped', count: 1 },
    { from: 'reviewed', to: 'verified', count: 14 },
    { from: 'reviewed', to: 'changes', count: 4 },
    { from: 'verified', to: 'pr_open', count: 8 },
    { from: 'verified', to: 'merged', count: 3 },
    { from: 'verified', to: 'changes', count: 1 },
    { from: 'pr_open', to: 'ci_green', count: 7 },
    { from: 'pr_open', to: 'merged', count: 1 },
    { from: 'ci_green', to: 'ready', count: 6 },
    { from: 'ci_green', to: 'merged', count: 1 },
    { from: 'ready', to: 'merged', count: 5 },
    { from: 'ready', to: 'changes', count: 1 },
    { from: 'changes', to: 'implementing', count: 5 },
    { from: 'stopped', to: 'resumed', count: 1 },
    { from: 'resumed', to: 'implementing', count: 1 },
  ],
};

/** kit-loop once the contract grows: `*` edge, gates, actions and human steps. */
export const kitLoopWildcardFixture: BusInput = {
  ...kitLoopFixture,
  initial: 'planned',
  states: kitLoopFixture.states.map((s) => ({
    ...s,
    action: { intake: 'plan', planned: 'fanout', implementing: 'review', ready: 'merge' }[s.name],
    human: s.name === 'ready' || s.name === 'stopped' || s.name === 'resumed',
  })),
  edges: [
    ...kitLoopFixture.edges
      .filter((e) => !(e.from === 'implementing' && e.to === 'stopped'))
      .map((e) => (e.to === 'merged' ? { ...e, gate: 'sha = verified' } : e)),
    { from: '*', to: 'stopped', count: 3, gate: 'decide' },
  ],
};

/** kit-loop where `intake` has been seen but has no observed edges. */
export const kitLoopEdgelessIntakeFixture: BusInput = {
  ...kitLoopFixture,
  edges: kitLoopFixture.edges.filter((e) => e.from !== 'intake' && e.to !== 'intake'),
};
