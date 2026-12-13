import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_NOW, tasksFixture, workflowsFixture } from '../../api/fixtures';
import { taskKey } from '../../api/types';
import { formatDuration, orderStates } from '../../lib';
import { emitTransition, resetStore, useStore, type TransitionEmit } from '../../state';
import { developerColour, initials, stateColour } from '../../theme';
import { FlowPanel, UNAVAILABLE_MESSAGE } from './index';
import { busLayout, toBusInput } from './bus';
import { kitLoopFixture } from './bus/fixtures';
import { FlowGraph } from './FlowGraph';
import { ARRIVED_MS, MAX_TOKENS, TOKEN_MS } from './graph/constants';

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock('../../theme', async (orig) => ({
  ...(await orig<typeof import('../../theme')>()),
  usePrefersReducedMotion: () => reduced.value,
}));
vi.mock('../lanes', () => ({ Lanes: () => <div data-testid="lanes-stub" /> }));

const workflow = workflowsFixture[0]!;
const states = orderStates(workflow);

function load() {
  useStore.setState({
    tasks: new Map(tasksFixture.map((t) => [taskKey(t.repo, t.id), t])),
    workflows: workflowsFixture,
  });
}

async function ready() {
  render(<FlowPanel />);
  fireEvent.click(screen.getByRole('button', { name: 'Map' }));
  await screen.findByTestId('flow-node-planned');
}

let seq = 0;
function transition(taskIdx: number, over: Partial<TransitionEmit> = {}): TransitionEmit {
  const t = tasksFixture[taskIdx]!;
  seq++;
  return {
    key: taskKey(t.repo, t.id),
    workflow: 'default',
    from: 'planned',
    to: 'implementing',
    developer: 'ada',
    at: FIXTURE_NOW,
    cursor: String(seq),
    seq,
    eventId: `e-${seq}`,
    ...over,
  };
}

beforeEach(() => {
  resetStore();
  reduced.value = false;
  load();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('flow graph', () => {
  it('AC1 renders one row per state in order under column headings, with markers', async () => {
    await ready();
    const nodes = screen.getAllByTestId(/^flow-node-/).map((n) => n.dataset.testid);
    expect(nodes).toEqual(states.map((s) => `flow-node-${s}`));
    const canvas = screen.getByTestId('flow-canvas');
    for (const h of ['State', 'Tasks here', 'Oldest has waited', 'Contributors']) {
      expect(within(canvas).getByText(h)).toBeInTheDocument();
    }
    expect(within(canvas).queryByText('Next step')).toBeNull();
    expect(screen.getByTestId('flow-node-planned')).toHaveTextContent('start');
    expect(screen.getByTestId('flow-node-merged')).toHaveTextContent('done');
    expect(screen.getByTestId('flow-node-implementing')).not.toHaveTextContent('start');
  });

  it('AC1 exactly one non-final row carries the longest tag, on the longest wait', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(FIXTURE_NOW) });
    await ready();
    const tags = screen.getAllByTestId('flow-longest');
    expect(tags).toHaveLength(1);
    const row = tags[0]!.closest('[data-testid^="flow-node-"]')!;
    const waits = states
      .map((s) => screen.queryByTestId(`flow-wait-${s}`))
      .filter((n): n is HTMLElement => n !== null);
    const oldest = Math.min(
      ...tasksFixture.filter((t) => t.state !== 'merged').map((t) => Date.parse(t.updated)),
    );
    const state = tasksFixture.find((t) => Date.parse(t.updated) === oldest)!.state;
    expect(row).toHaveAttribute('data-testid', `flow-node-${state}`);
    expect(waits.length).toBeGreaterThan(0);
  });

  it('AC1 node count and oldest wait match a hand computation, and follow the repo filter', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(FIXTURE_NOW) });
    await ready();
    const mine = (repos: string[]) =>
      tasksFixture.filter(
        (t) => t.state === 'implementing' && (repos.length === 0 || repos.includes(t.repo)),
      );
    const expectNode = (repos: string[]) => {
      const list = mine(repos);
      expect(screen.getByTestId('flow-count-implementing')).toHaveTextContent(String(list.length));
      const oldest = Math.min(...list.map((t) => Date.parse(t.updated)));
      expect(screen.getByTestId('flow-wait-implementing')).toHaveTextContent(
        formatDuration((Date.parse(FIXTURE_NOW) - oldest) / 1000),
      );
    };
    expectNode([]);
    const before = screen.getByTestId('flow-count-implementing').textContent;
    act(() => useStore.getState().setFilters({ repos: ['rig-ui'] }));
    expectNode(['rig-ui']);
    expect(screen.getByTestId('flow-count-implementing').textContent).not.toBe(before);
  });

  it('final states show no wait; owners are capped at 5 plus a remainder', async () => {
    await ready();
    expect(screen.queryByTestId('flow-wait-merged')).toBeNull();
    const merged = tasksFixture.filter((t) => t.state === 'merged');
    act(() =>
      useStore.setState({
        tasks: new Map(
          tasksFixture.map((t) => [
            taskKey(t.repo, t.id),
            merged.includes(t) ? { ...t, developers: [`dev-${t.id}`] } : t,
          ]),
        ),
      }),
    );
    const box = screen.getByTestId('flow-owners-merged');
    expect(box.querySelectorAll('[data-avatar]')).toHaveLength(4);
    act(() =>
      useStore.setState({
        tasks: new Map(
          [
            ...tasksFixture,
            ...[1, 2, 3].map((i) => ({
              ...merged[0]!,
              id: `x-${i}`,
              developers: [`extra-${i}`],
            })),
          ].map((t) => [taskKey(t.repo, t.id), t]),
        ),
      }),
    );
    expect(box.querySelectorAll('[data-avatar]')).toHaveLength(5);
    expect(box).toHaveTextContent('+2');
  });

  it('AC2 spine arrows show their counts, a two-way pair reads n down and n up', async () => {
    await ready();
    const spine = ['planned-implementing', 'implementing-reviewed', 'reviewed-verified'];
    for (const id of spine) {
      const [from, to] = id.split('-');
      const edge = workflow.edges.find((e) => e.from === from && e.to === to)!;
      expect(screen.getByTestId(`flow-edge-${id}`)).toHaveAttribute(
        'data-count',
        String(edge.count),
      );
      expect(screen.getByTestId(`flow-edge-${id}`)).toHaveAttribute('marker-end');
    }
    expect(screen.getByTestId('flow-edge-count-implementing-reviewed')).toHaveTextContent(
      /18 ↓.*· 4 ↑.*sent back/,
    );
    expect(screen.getByTestId('flow-edge-count-planned-implementing')).toHaveTextContent('20');
    act(() => emitTransition(transition(0)));
    expect(screen.getByTestId('flow-edge-planned-implementing')).toHaveAttribute(
      'data-count',
      '21',
    );
  });

  it('AC14 a two-way spine pair is one rework-coloured text line', async () => {
    await ready();
    const label = screen.getByTestId('flow-edge-count-implementing-reviewed');
    expect(screen.queryByTestId('flow-edge-count-reviewed-implementing')).toBeNull();
    expect(label.querySelectorAll('text')).toHaveLength(1);
    expect(label.querySelector('[dy], tspan[y]')).toBeNull();
    expect(label).toHaveTextContent('18 ↓');
    expect(label).toHaveTextContent('4 ↑');
    expect(label).toHaveTextContent('sent back');
    const back = label.querySelector('tspan.flow-rework')!;
    expect(back).toHaveTextContent('4 ↑');
    expect(back).toHaveTextContent('sent back');
    expect(label.querySelector('tspan.flow-num:not(.flow-rework)')).toHaveTextContent('18 ↓');
  });

  it('AC2 buses, taps with junction dots and their arrows follow the layout', async () => {
    await ready();
    const layout = busLayout(toBusInput(workflow));
    expect(layout.buses.length).toBeGreaterThan(0);
    for (const b of layout.buses) {
      const bus = screen.getByTestId(`flow-bus-${b.to}`);
      expect(bus).toHaveAttribute('data-side', b.side);
      expect(bus.querySelector('path[marker-end]')).not.toBeNull();
      for (const t of b.taps) {
        const tap = screen.getByTestId(`flow-tap-${t.from}-${b.to}`);
        expect(tap.querySelector('[data-testid="flow-junction"]')).not.toBeNull();
      }
    }
  });

  it('AC2 bus counts show only while lit', async () => {
    await ready();
    expect(screen.queryAllByTestId(/^flow-buscount-/)).toHaveLength(0);
    fireEvent.mouseEnter(screen.getByTestId('flow-node-implementing'));
    expect(screen.getByTestId('flow-buscount-verified->implementing')).toHaveTextContent(
      '2 sent back',
    );
    fireEvent.mouseLeave(screen.getByTestId('flow-node-implementing'));
    expect(screen.queryAllByTestId(/^flow-buscount-/)).toHaveLength(0);
  });

  it('AC2 gaps and stubs are drawn where the layout puts them', () => {
    const g = {
      name: 'kit-loop',
      version: null,
      states: kitLoopFixture.states.map((s) => ({ name: s.name, final: s.final, count: 1 })),
      edges: [...kitLoopFixture.edges, { from: '*', to: 'stopped', count: 3 }],
    };
    const expected = busLayout(toBusInput(g));
    expect(expected.gaps.length).toBeGreaterThan(0);
    expect(expected.stubs).toHaveLength(1);
    render(<FlowGraph graph={g} now={new Date(FIXTURE_NOW)} />);
    expect(screen.getAllByTestId('flow-gap')).toHaveLength(expected.gaps.length);
    expect(screen.getByTestId('flow-stub-stopped')).toHaveTextContent('from any active state');
    fireEvent.mouseEnter(screen.getByTestId('flow-stub-stopped').querySelector('.flow-hit')!);
    expect(useStore.getState().focus).toMatchObject({ kind: 'wildcard', to: 'stopped' });
    expect(screen.getByTestId('flow-stub-stopped')).toHaveAttribute('data-focus', 'lit');
  });

  it('AC3 rework edges are dashed, use the rework class and read sent back', async () => {
    await ready();
    const dashed = [...document.querySelectorAll('[stroke-dasharray]')].filter((e) =>
      e.classList.contains('flow-rework'),
    );
    expect(dashed.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId('flow-edge-reviewed-implementing')).toHaveAttribute(
      'stroke-dasharray',
    );
    expect(screen.getByTestId('flow-edge-reviewed-implementing')).toHaveClass('flow-rework');
    expect(screen.getByTestId('flow-edge-implementing-reviewed')).not.toHaveAttribute(
      'stroke-dasharray',
    );
    expect(screen.getByTestId('flow-edge-count-implementing-reviewed')).toHaveTextContent(
      'sent back',
    );
    expect(screen.getByTestId('flow-tap-verified-implementing')).toHaveClass('flow-rework');
    expect(
      screen.getByTestId('flow-tap-verified-implementing').querySelector('[stroke-dasharray]'),
    ).not.toBeNull();
  });

  it('AC4 hovering a row sets state focus, leaving clears it, lit and dim follow', async () => {
    await ready();
    expect(screen.getByTestId('flow-node-merged')).not.toHaveAttribute('data-focus');
    fireEvent.mouseEnter(screen.getByTestId('flow-node-reviewed'));
    expect(useStore.getState().focus).toEqual({ kind: 'state', state: 'reviewed' });
    expect(screen.getByTestId('flow-node-reviewed')).toHaveAttribute('data-focus', 'lit');
    expect(screen.getByTestId('flow-node-implementing')).toHaveAttribute('data-focus', 'lit');
    expect(screen.getByTestId('flow-node-merged')).toHaveAttribute('data-focus', 'dim');
    expect(screen.getByTestId('flow-edge-planned-implementing')).toHaveAttribute(
      'data-focus',
      'dim',
    );
    expect(screen.getByTestId('flow-edge-reviewed-verified')).toHaveAttribute('data-focus', 'lit');
    fireEvent.mouseLeave(screen.getByTestId('flow-node-reviewed'));
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    expect(screen.getByTestId('flow-node-merged')).not.toHaveAttribute('data-focus');
  });

  it('AC4 hovering a spine edge or a bus sets edge and bus focus', async () => {
    await ready();
    const spine = screen.getByTestId('flow-edge-planned-implementing').nextElementSibling!;
    fireEvent.mouseEnter(spine);
    expect(useStore.getState().focus).toEqual({
      kind: 'edge',
      from: 'planned',
      to: 'implementing',
    });
    fireEvent.mouseLeave(spine);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    const bus = screen.getByTestId('flow-bus-implementing');
    fireEvent.mouseEnter(bus.querySelector('.flow-hit')!);
    expect(useStore.getState().focus).toEqual({
      kind: 'bus',
      to: 'implementing',
      from: ['verified'],
    });
    expect(bus).toHaveAttribute('data-focus', 'lit');
    expect(screen.getByTestId('flow-node-verified')).toHaveAttribute('data-focus', 'lit');
  });

  it('AC4 clicking a row sets the state selection', async () => {
    await ready();
    fireEvent.click(screen.getByTestId('flow-node-reviewed'));
    expect(useStore.getState().selection).toEqual({
      kind: 'state',
      workflow: 'default v1',
      state: 'reviewed',
    });
  });

  it('AC14 with focus none, the pinned state selection lights its routes with bus counts', async () => {
    await ready();
    expect(screen.getByTestId('flow-node-merged')).not.toHaveAttribute('data-focus');
    act(() =>
      useStore
        .getState()
        .setSelection({ kind: 'state', workflow: 'default v1', state: 'reviewed' }),
    );
    expect(screen.getByTestId('flow-node-reviewed')).toHaveAttribute('data-focus', 'lit');
    expect(screen.getByTestId('flow-node-merged')).toHaveAttribute('data-focus', 'dim');
    expect(screen.getByTestId('flow-edge-reviewed-verified')).toHaveAttribute('data-focus', 'lit');
    act(() => useStore.getState().setFocus({ kind: 'state', state: 'merged' }));
    expect(screen.getByTestId('flow-node-merged')).toHaveAttribute('data-focus', 'lit');
    expect(screen.getByTestId('flow-node-reviewed')).toHaveAttribute('data-focus', 'dim');
    act(() => useStore.getState().setFocus({ kind: 'none' }));
    act(() => useStore.getState().setSelection({ kind: 'none' }));
    expect(screen.getByTestId('flow-node-merged')).not.toHaveAttribute('data-focus');
  });

  it('AC5 developer focus reads N of M and rings that developer', async () => {
    await ready();
    act(() => useStore.getState().setFocus({ kind: 'developer', subject: 'ada' }));
    for (const s of states) {
      const here = tasksFixture.filter((t) => t.state === s);
      const mine = here.filter((t) => t.developers.includes('ada'));
      expect(screen.getByTestId(`flow-count-${s}`)).toHaveTextContent(
        `${mine.length} of ${here.length}`,
      );
    }
    const avatars = [...document.querySelectorAll<HTMLElement>('[data-avatar]')];
    expect(avatars.some((a) => a.dataset.ring === 'true')).toBe(true);
    for (const a of avatars) {
      expect(a.dataset.ring === 'true').toBe(a.dataset.avatar === 'ada');
      expect(a.dataset.fade === 'true').toBe(a.dataset.avatar !== 'ada');
    }
    act(() => useStore.getState().setFocus({ kind: 'none' }));
    expect(screen.getByTestId('flow-count-planned')).toHaveTextContent(/^\d+$/);
  });

  it('AC6 the selected row has a ring in the foreground colour, no other does', async () => {
    await ready();
    expect(screen.getByTestId('flow-ring-reviewed')).toHaveStyle({ opacity: '0' });
    act(() =>
      useStore
        .getState()
        .setSelection({ kind: 'state', workflow: 'default v1', state: 'reviewed' }),
    );
    const ring = screen.getByTestId('flow-ring-reviewed');
    expect(ring.style.stroke).toBe('var(--fg)');
    expect(ring).toHaveStyle({ opacity: '1' });
    expect(screen.getByTestId('flow-node-reviewed')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('flow-ring-planned')).toHaveStyle({ opacity: '0' });
  });

  it('AC7 no native titles; custom tooltips for state, edge, bus and stub', async () => {
    await ready();
    expect(document.querySelectorAll('[title], title')).toHaveLength(0);
    expect(screen.queryByTestId('flow-tip')).toBeNull();
    const row = screen.getByTestId('flow-node-implementing');
    fireEvent.mouseMove(row);
    const oldest = tasksFixture
      .filter((t) => t.state === 'implementing')
      .sort((a, b) => Date.parse(a.updated) - Date.parse(b.updated))[0]!;
    expect(screen.getByTestId('flow-tip')).toHaveTextContent(`The oldest, ${oldest.id}`);
    fireEvent.mouseLeave(row);
    expect(screen.queryByTestId('flow-tip')).toBeNull();

    const edgeHit = screen.getByTestId('flow-edge-reviewed-implementing').nextElementSibling!;
    fireEvent.mouseMove(edgeHit);
    expect(screen.getByTestId('flow-tip')).toHaveTextContent('Sent back for fixes 4 times');
    fireEvent.mouseLeave(edgeHit);

    const busHit = screen.getByTestId('flow-bus-implementing').querySelector('.flow-hit')!;
    fireEvent.mouseMove(busHit);
    expect(screen.getByTestId('flow-tip')).toHaveTextContent('verified (2)');
    expect(screen.getByTestId('flow-tip')).toHaveTextContent('2 in total');
  });

  it('AC7 an edge tooltip carries the latest move from loaded events', () => {
    const g = {
      name: 'kit-loop',
      version: null,
      states: kitLoopFixture.states.map((s) => ({ name: s.name, final: s.final, count: 1 })),
      edges: [...kitLoopFixture.edges, { from: '*', to: 'stopped', count: 3 }],
    };
    const event = {
      v: 1,
      id: 'e1',
      seq: 1,
      time: FIXTURE_NOW,
      actor: 'ada',
      kind: 'transition' as const,
      data: { from: 'intake', to: 'planned' },
    };
    const task = {
      ...tasksFixture[0]!,
      id: 't-0001',
      repo: 'rig',
      workflow: { name: g.name, version: 0 },
    };
    const other = { ...task, repo: 'other', workflow: { name: g.name, version: 1 } };
    useStore.setState({
      tasks: new Map([task, other].map((t) => [taskKey(t.repo, t.id), t])),
      events: ['unknown', 'other', 'rig'].map((repo, i) => ({
        cursor: String(3 - i),
        item: {
          repo,
          task: task.id,
          developer: repo === 'rig' ? 'ada' : 'wrong',
          clone: 'c',
          receivedAt: FIXTURE_NOW,
          event,
        },
        event,
      })),
    });
    render(<FlowGraph graph={g} now={new Date(FIXTURE_NOW)} />);
    const hit = screen.getByTestId('flow-edge-intake-planned').nextElementSibling!;
    fireEvent.mouseMove(hit);
    expect(screen.getByTestId('flow-tip')).toHaveTextContent('Latest: t-0001 by ada');
    fireEvent.mouseLeave(hit);
    fireEvent.mouseMove(screen.getByTestId('flow-stub-stopped').querySelector('.flow-hit')!);
    expect(screen.getByTestId('flow-tip')).toHaveTextContent('Any active state → stopped');
  });

  it('counts hidden and visible transitions once per version and keeps task history separate', async () => {
    reduced.value = true;
    const second = { ...workflow, version: 2 };
    const task = {
      ...tasksFixture[0]!,
      repo: 'other',
      workflow: { name: workflow.name, version: 2 },
    };
    const key = taskKey(task.repo, task.id);
    useStore.setState({
      tasks: new Map(useStore.getState().tasks).set(key, task),
      workflows: [workflow, second],
    });
    await ready();
    const choose = (version: number) =>
      fireEvent.change(screen.getByLabelText('Workflow'), {
        target: { value: 'default v' + version },
      });
    const count = () =>
      Number(screen.getByTestId('flow-edge-planned-implementing').getAttribute('data-count'));
    const base = count();
    act(() => emitTransition(transition(0)));
    expect(count()).toBe(base + 1);
    choose(2);
    expect(count()).toBe(base);
    act(() => emitTransition(transition(0)));
    expect(count()).toBe(base);
    act(() => emitTransition(transition(0, { key })));
    expect(count()).toBe(base + 1);
    choose(1);
    expect(count()).toBe(base + 2);
    const trail = {
      step: 'implementing',
      states: new Set(['implementing']),
      entries: new Map(),
      edges: new Map([['planned->implementing', 7]]),
    };
    const taskMap = render(
      <FlowGraph graph={workflow} now={new Date(FIXTURE_NOW)} trail={trail} />,
    );
    act(() => emitTransition(transition(0)));
    expect(within(taskMap.container).getByTestId('flow-edge-planned-implementing')).toHaveAttribute(
      'data-count',
      '7',
    );
    taskMap.unmount();
    expect(count()).toBe(base + 3);
    act(() => useStore.setState({ workflows: [{ ...workflow }, second] }));
    expect(count()).toBe(base);
  });

  it('AC8 a legend sits under the graph', async () => {
    await ready();
    const legend = screen.getByTestId('flow-legend');
    expect(legend).toHaveTextContent('sent back for fixes');
    expect(legend).toHaveTextContent('passes under');
    expect(legend).toHaveTextContent('joins a bus');
    const canvas = screen.getByTestId('flow-canvas');
    expect(canvas.lastElementChild).toBe(legend);
  });

  it('AC9 a transition moves one token along its route, dims the rest, then lands', async () => {
    await ready();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const emitted = transition(0, { developer: 'ben', from: 'verified', to: 'implementing' });
    act(() => emitTransition(emitted));
    const token = screen.getByTestId('flow-token');
    expect(screen.getAllByTestId('flow-token')).toHaveLength(1);
    const circle = token.querySelector('circle')!;
    expect(circle).toHaveAttribute('fill', developerColour('ben'));
    expect(circle).toHaveAttribute('stroke', stateColour('implementing', 'dark'));
    expect(token).toHaveTextContent(initials('ben'));
    const route = busLayout(toBusInput(workflow)).routes.get('verified->implementing')!;
    expect(token.querySelector('animateMotion')).toHaveAttribute('path', route);
    expect(screen.getByTestId('flow-token-caption')).toHaveTextContent(
      `${tasksFixture[0]!.id} verified → implementing`,
    );
    expect(screen.getByTestId('flow-delta-out-verified')).toHaveTextContent('−1');
    expect(screen.getByTestId('flow-delta-in-implementing')).toHaveTextContent('+1');
    expect(screen.getByTestId('flow-node-verified')).toHaveAttribute('data-focus', 'lit');
    expect(screen.getByTestId('flow-node-reviewed')).toHaveAttribute('data-focus', 'dim');
    expect(screen.getByTestId('flow-edge-planned-implementing')).toHaveAttribute(
      'data-focus',
      'dim',
    );
    expect(screen.getByTestId('flow-buscount-verified->implementing')).toBeInTheDocument();
    expect(useStore.getState().landing).toBeNull();

    act(() => {
      vi.advanceTimersByTime(TOKEN_MS + 10);
    });
    expect(screen.queryByTestId('flow-token')).toBeNull();
    expect(screen.queryByTestId('flow-delta-out-verified')).toBeNull();
    expect(useStore.getState().landing?.eventId).toBe(emitted.eventId);
    expect(screen.getByTestId('flow-arrived-implementing')).toHaveTextContent(
      `${tasksFixture[0]!.id} arrived`,
    );
    expect(screen.getByTestId('flow-node-implementing')).toHaveAttribute('data-pulse', 'true');
    expect(screen.getByTestId('flow-node-merged')).not.toHaveAttribute('data-focus');
    act(() => {
      vi.advanceTimersByTime(ARRIVED_MS + 10);
    });
    expect(screen.queryByTestId('flow-arrived-implementing')).toBeNull();
    expect(screen.getByTestId('flow-node-implementing')).not.toHaveAttribute('data-pulse');
  });

  it('AC9 a 41st concurrent token is not rendered', async () => {
    await ready();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => {
      for (let i = 0; i < MAX_TOKENS + 1; i++) emitTransition(transition(i % tasksFixture.length));
    });
    expect(screen.getAllByTestId('flow-token')).toHaveLength(MAX_TOKENS);
  });

  it('AC9 a transition for a task outside the filters adds no token', async () => {
    await ready();
    const out = tasksFixture.find((t) => t.repo !== 'rig-ui')!;
    act(() => useStore.getState().setFilters({ repos: ['rig-ui'] }));
    act(() => emitTransition(transition(tasksFixture.indexOf(out))));
    expect(screen.queryByTestId('flow-token')).toBeNull();
    const inside = tasksFixture.findIndex((t) => t.repo === 'rig-ui');
    act(() => emitTransition(transition(inside)));
    expect(screen.getAllByTestId('flow-token')).toHaveLength(1);
  });

  it('AC9 transitions of another workflow add no token', async () => {
    await ready();
    act(() => emitTransition(transition(0, { workflow: 'other' })));
    expect(screen.queryByTestId('flow-token')).toBeNull();
    expect(useStore.getState().landing).toBeNull();
  });

  it('AC10 reduced motion: no token, the count moves and land is called at once', async () => {
    reduced.value = true;
    await ready();
    const before = Number(screen.getByTestId('flow-count-planned').textContent);
    const t = tasksFixture[0]!;
    const emitted = transition(0);
    act(() => {
      useStore.setState({
        tasks: new Map(useStore.getState().tasks).set(taskKey(t.repo, t.id), {
          ...t,
          state: 'implementing',
        }),
      });
      emitTransition(emitted);
    });
    expect(screen.queryByTestId('flow-token')).toBeNull();
    expect(screen.getByTestId('flow-count-planned')).toHaveTextContent(String(before - 1));
    expect(useStore.getState().landing?.eventId).toBe(emitted.eventId);
  });

  it('AC12 the switch sets flowMode and By developer renders Lanes', async () => {
    await ready();
    expect(screen.queryByTestId('lanes-stub')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'By developer' }));
    expect(useStore.getState().flowMode).toBe('byDeveloper');
    expect(screen.getByTestId('lanes-stub')).toBeInTheDocument();
    expect(screen.queryByTestId('flow-canvas')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Combined' }));
    expect(useStore.getState().flowMode).toBe('combined');
    await screen.findByTestId('flow-node-planned');
  });

  it('shows the KPIs for the visible tasks of the workflow', async () => {
    await ready();
    const open = tasksFixture.filter((t) => t.state !== 'merged').length;
    const fix = tasksFixture.filter((t) => t.rounds > 1).length;
    expect(screen.getByTestId('flow-kpi-in-progress')).toHaveTextContent(String(open));
    expect(screen.getByTestId('flow-kpi-fix-loop')).toHaveTextContent(
      `${Math.round((fix / tasksFixture.length) * 100)}%`,
    );
  });

  it('AC12 unavailable workflows show the message and no canvas', () => {
    useStore.setState({ workflows: 'unavailable' });
    render(<FlowPanel />);
    const panel = screen.getByTestId('panel-flow');
    expect(within(panel).getByText(UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByTestId('flow-canvas')).toBeNull();
  });
});

describe('declared shape', () => {
  const declared = {
    ...workflow,
    initial: 'planned',
    states: [
      ...workflow.states,
      { name: 'stopped', final: false, count: 0 },
      { name: 'parked', final: false, count: 0 },
    ],
    edges: [
      { from: '*', to: 'stopped', count: 2 },
      { from: 'implementing', to: 'verified', count: 0 },
      ...workflow.edges,
    ],
  };

  it('AC9 a transition folded into *->X bumps the stub count and flies the stub route', async () => {
    useStore.setState({ workflows: [declared] });
    await ready();
    expect(screen.getByTestId('flow-stub-stopped')).toHaveAttribute('data-count', '2');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => emitTransition(transition(0, { from: 'reviewed', to: 'stopped' })));
    expect(screen.getByTestId('flow-stub-stopped')).toHaveAttribute('data-count', '3');
    const route = busLayout(toBusInput(declared)).routes.get('*->stopped')!;
    expect(screen.getByTestId('flow-token').querySelector('animateMotion')).toHaveAttribute(
      'path',
      route,
    );
  });

  it('AC9 a transition with no edge at all adds no count', async () => {
    useStore.setState({ workflows: [declared] });
    await ready();
    act(() => emitTransition(transition(0, { from: 'merged', to: 'planned' })));
    expect(screen.getByTestId('flow-stub-stopped')).toHaveAttribute('data-count', '2');
  });

  it('AC10 zero-count states and edges render 0 and are never the longest wait', async () => {
    useStore.setState({ workflows: [declared] });
    await ready();
    expect(screen.getByTestId('flow-count-parked')).toHaveTextContent('0');
    expect(screen.getByTestId('flow-count-stopped')).toHaveTextContent('0');
    expect(screen.getByTestId('flow-link-implementing-verified')).toHaveAttribute(
      'data-count',
      '0',
    );
    expect(screen.getAllByTestId('flow-longest')).toHaveLength(1);
    for (const n of ['parked', 'stopped']) {
      expect(within(screen.getByTestId(`flow-node-${n}`)).queryByTestId('flow-longest')).toBeNull();
    }
  });
});

describe('fit to the panel', () => {
  const size = { w: 0, h: 0 };
  const restore: (() => void)[] = [];
  function measured(w: number, h: number) {
    const set = (k: 'clientWidth' | 'clientHeight', v: number) => {
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
      restore.push(() => delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k]);
    };
    size.w = w;
    size.h = h;
    set('clientWidth', w);
    set('clientHeight', h);
  }
  afterEach(() => {
    restore.splice(0).forEach((f) => f());
  });

  it('AC3 AC4 renders at 60/34/1 when nothing is measured', async () => {
    await ready();
    const canvas = screen.getByTestId('flow-canvas');
    expect(canvas).toHaveAttribute('data-row-pitch', '60');
    expect(canvas).toHaveAttribute('data-bar-height', '34');
    expect(canvas).toHaveAttribute('data-scale', '1');
    const l = busLayout(toBusInput(workflow));
    const svg = canvas.querySelector('svg.flow-svg')!;
    expect(svg).toHaveAttribute('width', String(l.width));
    expect(svg).toHaveAttribute('height', String(l.height));
  });

  it('AC3 AC10 compacts to the panel, and a token follows the rendered layout', async () => {
    measured(1400, 300);
    await ready();
    const canvas = screen.getByTestId('flow-canvas');
    const pitch = Number(canvas.getAttribute('data-row-pitch'));
    const bar = Number(canvas.getAttribute('data-bar-height'));
    expect(pitch).toBeLessThan(60);
    expect(canvas).toHaveAttribute('data-scale', '1');
    const l = busLayout(toBusInput(workflow), { rowPitch: pitch, barHeight: bar });
    const svg = canvas.querySelector('svg.flow-svg')!;
    expect(svg).toHaveAttribute('height', String(l.height));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() =>
      emitTransition(transition(0, { developer: 'ben', from: 'verified', to: 'implementing' })),
    );
    const token = screen.getByTestId('flow-token');
    expect(svg).toContainElement(token);
    expect(token.querySelector('animateMotion')).toHaveAttribute(
      'path',
      l.routes.get('verified->implementing'),
    );
  });

  it('AC3 scales the svg size by data-scale and AC4 disconnects on unmount', async () => {
    measured(1400, 100);
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect = disconnect;
      },
    );
    const { unmount } = render(<FlowPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Map' }));
    await screen.findByTestId('flow-node-planned');
    const canvas = screen.getByTestId('flow-canvas');
    const scale = Number(canvas.getAttribute('data-scale'));
    expect(scale).toBe(0.75);
    const l = busLayout(toBusInput(workflow), {
      rowPitch: Number(canvas.getAttribute('data-row-pitch')),
      barHeight: Number(canvas.getAttribute('data-bar-height')),
    });
    expect(canvas.querySelector('svg.flow-svg')).toHaveAttribute('width', String(l.width * scale));
    unmount();
    expect(disconnect).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe('zoom controls', () => {
  async function canvasReady() {
    await ready();
    return screen.getByTestId('flow-canvas');
  }

  it('AC1 renders the group inside the canvas with its buttons and level', async () => {
    const canvas = await canvasReady();
    const group = within(canvas).getByRole('group', { name: 'Zoom' });
    expect(group).toBe(screen.getByTestId('flow-zoom'));
    for (const id of ['fit', 'out', 'in', 'reset']) {
      expect(within(group).getByTestId(`flow-zoom-${id}`)).toHaveAccessibleName();
    }
    expect(screen.getByTestId('flow-zoom-level')).toHaveTextContent('100%');
    expect(canvas).toHaveAttribute('data-zoom', 'auto');
  });

  it('AC2 steps by 1.25, goes manual, and 100% sets scale 1', async () => {
    const canvas = await canvasReady();
    fireEvent.click(screen.getByTestId('flow-zoom-out'));
    expect(canvas).toHaveAttribute('data-zoom', 'manual');
    expect(Number(canvas.getAttribute('data-scale'))).toBeCloseTo(0.8);
    expect(screen.getByTestId('flow-zoom-level')).toHaveTextContent('80%');
    fireEvent.click(screen.getByTestId('flow-zoom-reset'));
    expect(canvas).toHaveAttribute('data-scale', '1');
    fireEvent.click(screen.getByTestId('flow-zoom-in'));
    expect(canvas).toHaveAttribute('data-scale', '1.25');
  });

  it('AC2 disables the buttons at the limits', async () => {
    const canvas = await canvasReady();
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByTestId('flow-zoom-in'));
    expect(canvas).toHaveAttribute('data-scale', '2');
    expect(screen.getByTestId('flow-zoom-in')).toBeDisabled();
    expect(screen.getByTestId('flow-zoom-out')).toBeEnabled();
    for (let i = 0; i < 12; i++) fireEvent.click(screen.getByTestId('flow-zoom-out'));
    expect(canvas).toHaveAttribute('data-scale', '0.5');
    expect(screen.getByTestId('flow-zoom-out')).toBeDisabled();
  });

  it('AC3 Fit returns to auto', async () => {
    const canvas = await canvasReady();
    fireEvent.click(screen.getByTestId('flow-zoom-in'));
    fireEvent.click(screen.getByTestId('flow-zoom-fit'));
    expect(canvas).toHaveAttribute('data-zoom', 'auto');
    expect(canvas).toHaveAttribute('data-scale', '1');
  });

  it('AC8 the focused canvas takes + - 0 keys', async () => {
    const canvas = await canvasReady();
    fireEvent.keyDown(canvas, { key: '+' });
    expect(canvas).toHaveAttribute('data-scale', '1.25');
    fireEvent.keyDown(canvas, { key: '-' });
    fireEvent.keyDown(canvas, { key: '-' });
    expect(Number(canvas.getAttribute('data-scale'))).toBeCloseTo(0.8);
    fireEvent.keyDown(canvas, { key: '0' });
    expect(canvas).toHaveAttribute('data-scale', '1');
  });

  it('ctrl+wheel zooms and is cancelled; a plain wheel is not', async () => {
    const canvas = await canvasReady();
    const plain = new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true });
    canvas.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    expect(canvas).toHaveAttribute('data-zoom', 'auto');
    const ctrl = new WheelEvent('wheel', {
      deltaY: -100,
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    act(() => {
      canvas.dispatchEvent(ctrl);
    });
    expect(ctrl.defaultPrevented).toBe(true);
    expect(Number(canvas.getAttribute('data-scale'))).toBeGreaterThan(1);
  });

  it('a pan ends when the button was released outside the canvas', async () => {
    const dims = { scrollWidth: 2000, scrollHeight: 2000, clientWidth: 500, clientHeight: 300 };
    for (const [k, v] of Object.entries(dims))
      Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
    try {
      const canvas = await canvasReady();
      fireEvent.click(screen.getByTestId('flow-zoom-in'));
      await waitFor(() => expect(canvas).toHaveAttribute('data-pan', 'ready'));
      const before = canvas.scrollLeft;
      fireEvent.pointerDown(canvas, {
        button: 0,
        buttons: 1,
        pointerId: 1,
        clientX: 10,
        clientY: 10,
      });
      // released outside: the next hover has no button held
      fireEvent.pointerMove(canvas, { buttons: 0, pointerId: 1, clientX: 200, clientY: 10 });
      fireEvent.pointerMove(canvas, { buttons: 0, pointerId: 1, clientX: 300, clientY: 10 });
      expect(canvas).toHaveAttribute('data-pan', 'ready');
      expect(canvas.scrollLeft).toBe(before);
    } finally {
      for (const k of Object.keys(dims))
        delete (HTMLElement.prototype as never as Record<string, unknown>)[k];
    }
  });
});
