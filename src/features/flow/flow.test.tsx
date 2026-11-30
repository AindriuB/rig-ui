import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_NOW, tasksFixture, workflowsFixture } from '../../api/fixtures';
import { taskKey } from '../../api/types';
import { formatDuration, orderStates } from '../../lib';
import { emitTransition, resetStore, useStore, type TransitionEmit } from '../../state';
import { developerColour, initials, stateColour } from '../../theme';
import { FlowPanel, UNAVAILABLE_MESSAGE } from './index';
import { MAX_TOKENS, TOKEN_MS } from './layout';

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
  it('AC1 renders one node per state in order and one edge per edge, two dashed', async () => {
    await ready();
    const nodes = screen.getAllByTestId(/^flow-node-/).map((n) => n.dataset.testid);
    expect(nodes).toEqual(states.map((s) => `flow-node-${s}`));
    const edges = screen.getAllByTestId(/^flow-edge-/);
    expect(edges).toHaveLength(workflow.edges.length);
    const dashed = edges.filter((e) => e.getAttribute('stroke-dasharray'));
    expect(dashed.map((e) => e.dataset.testid).sort()).toEqual([
      'flow-edge-reviewed-implementing',
      'flow-edge-verified-implementing',
    ]);
  });

  it('AC2 node count and oldest wait match a hand computation, and follow the repo filter', async () => {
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
    expect(screen.getByTestId('flow-node-implementing')).toHaveAttribute('title', '5 total');
  });

  it('final states show no wait; owners are capped at 5 plus a remainder', async () => {
    await ready();
    expect(screen.queryByTestId('flow-wait-merged')).toBeNull();
    const owners = [...new Set(tasksFixture.map((t) => t.developers.at(-1)!))];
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
    expect(owners.length).toBeGreaterThan(0);
    const box = screen.getByTestId('flow-owners-merged');
    expect(box.querySelectorAll('.ui-avatar')).toHaveLength(4);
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
    expect(box.querySelectorAll('.ui-avatar')).toHaveLength(5);
    expect(box).toHaveTextContent('+2');
  });

  it('AC3 stroke width never decreases with traffic, and a live transition adds one', async () => {
    await ready();
    const edges = () =>
      screen.getAllByTestId(/^flow-edge-/).map((e) => ({
        count: Number(e.dataset.count),
        width: Number(e.getAttribute('stroke-width')),
        id: e.dataset.testid!,
      }));
    const check = () => {
      const all = edges();
      for (const a of all)
        for (const b of all) {
          if (a.count > b.count) expect(a.width).toBeGreaterThanOrEqual(b.width);
          expect(a.width).toBeGreaterThanOrEqual(1);
          expect(a.width).toBeLessThanOrEqual(6);
        }
    };
    check();
    const before = edges().find((e) => e.id === 'flow-edge-planned-implementing')!;
    act(() => emitTransition(transition(0)));
    const after = edges().find((e) => e.id === 'flow-edge-planned-implementing')!;
    expect(after.count).toBe(before.count + 1);
    check();
  });

  it('AC4 a transition adds one token with the developer colour and initial, removed after the animation', async () => {
    await ready();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => emitTransition(transition(0, { developer: 'ben' })));
    const token = screen.getByTestId('flow-token');
    expect(screen.getAllByTestId('flow-token')).toHaveLength(1);
    const circle = token.querySelector('circle')!;
    expect(circle).toHaveAttribute('fill', developerColour('ben'));
    expect(circle).toHaveAttribute('stroke', stateColour('implementing', 'dark'));
    expect(token).toHaveTextContent(initials('ben'));
    act(() => {
      vi.advanceTimersByTime(TOKEN_MS + 10);
    });
    expect(screen.queryByTestId('flow-token')).toBeNull();
  });

  it('AC4 reduced motion adds no token but the count still moves', async () => {
    reduced.value = true;
    await ready();
    const before = Number(screen.getByTestId('flow-count-planned').textContent);
    const t = tasksFixture[0]!;
    act(() => {
      useStore.setState({
        tasks: new Map(useStore.getState().tasks).set(taskKey(t.repo, t.id), {
          ...t,
          state: 'implementing',
        }),
      });
      emitTransition(transition(0));
    });
    expect(screen.queryByTestId('flow-token')).toBeNull();
    expect(screen.getByTestId('flow-count-planned')).toHaveTextContent(String(before - 1));
  });

  it('AC4 a 41st concurrent token is not rendered', async () => {
    await ready();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => {
      for (let i = 0; i < MAX_TOKENS + 1; i++) emitTransition(transition(i % tasksFixture.length));
    });
    expect(screen.getAllByTestId('flow-token')).toHaveLength(MAX_TOKENS);
  });

  it('AC5 a transition for a task outside the filters adds no token', async () => {
    await ready();
    const out = tasksFixture.find((t) => t.repo !== 'rig-ui')!;
    act(() => useStore.getState().setFilters({ repos: ['rig-ui'] }));
    const idx = tasksFixture.indexOf(out);
    act(() => emitTransition(transition(idx)));
    expect(screen.queryByTestId('flow-token')).toBeNull();
    const inside = tasksFixture.findIndex((t) => t.repo === 'rig-ui');
    act(() => emitTransition(transition(inside)));
    expect(screen.getAllByTestId('flow-token')).toHaveLength(1);
  });

  it('transitions of another workflow add no token', async () => {
    await ready();
    act(() => emitTransition(transition(0, { workflow: 'other' })));
    expect(screen.queryByTestId('flow-token')).toBeNull();
  });

  it('AC6 clicking a node sets the state selection', async () => {
    await ready();
    fireEvent.click(screen.getByTestId('flow-node-reviewed'));
    expect(useStore.getState().selection).toEqual({
      kind: 'state',
      workflow: 'default',
      state: 'reviewed',
    });
  });

  it('AC6 the switch sets flowMode and By developer renders Lanes', async () => {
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

  it('AC7 unavailable workflows show the message and no canvas', () => {
    useStore.setState({ workflows: 'unavailable' });
    render(<FlowPanel />);
    const panel = screen.getByTestId('panel-flow');
    expect(within(panel).getByText(UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(panel.querySelector('.react-flow')).toBeNull();
    expect(screen.queryByTestId('flow-canvas')).toBeNull();
  });
});
