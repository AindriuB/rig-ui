import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_NOW, tasksFixture, workflowsFixture } from '../../api/fixtures';
import { taskKey, type TaskSummary } from '../../api/types';
import { formatDuration, orderStates } from '../../lib';
import { resetStore, activityContributor, useStore } from '../../state';
import { Lanes } from './index';

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock('../../theme', async (orig) => ({
  ...(await orig<typeof import('../../theme')>()),
  usePrefersReducedMotion: () => reduced.value,
}));

const workflow = workflowsFixture[0]!;
const columns = orderStates(workflow);
const keyOf = (t: TaskSummary) => taskKey(t.repo, t.id);

function load(tasks: TaskSummary[] = tasksFixture) {
  useStore.setState({
    tasks: new Map(tasks.map((t) => [keyOf(t), t])),
    workflows: workflowsFixture,
  });
}

const owner = (t: TaskSummary) => activityContributor(useStore.getState(), keyOf(t));

beforeEach(() => {
  resetStore();
  reduced.value = false;
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(FIXTURE_NOW) });
  load();
});
afterEach(() => {
  vi.useRealTimers();
});

const lanesShown = () =>
  screen.getAllByTestId(/^lane-[^-]+$/).map((l) => l.dataset.testid!.replace('lane-', ''));

describe('lanes', () => {
  it('AC1 lanes and columns match a hand computation, and chips sit in their state column', () => {
    render(<Lanes />);
    const heads = screen.getAllByTestId(/^lanes-col-/).map((c) => c.textContent);
    expect(heads).toEqual(columns);
    const expected = [...new Set(tasksFixture.map(owner))].sort();
    expect(lanesShown()).toEqual(expected);
    for (const t of tasksFixture) {
      const cell = screen.getByTestId(`lane-${owner(t)}-${t.state}`);
      expect(within(cell).getByTestId(`lane-chip-${keyOf(t)}`)).toBeInTheDocument();
    }
    expect(screen.getAllByTestId(/^lane-chip-/)).toHaveLength(tasksFixture.length);
  });

  it('AC1 the lane header shows avatar, subject and WIP count', () => {
    render(<Lanes />);
    const lane = screen.getByTestId('lane-ada');
    expect(within(lane).getByTitle('ada')).toBeInTheDocument();
    const wip = tasksFixture.filter(
      (t) => owner(t) === 'ada' && !['planned', 'merged'].includes(t.state),
    ).length;
    expect(within(lane).getByTitle('Work in progress')).toHaveTextContent(String(wip));
  });

  it('AC1 without workflows the columns are the visible states, merged last', () => {
    useStore.setState({ workflows: 'unavailable' });
    render(<Lanes />);
    const heads = screen.getAllByTestId(/^lanes-col-/).map((c) => c.textContent);
    const states = [...new Set(tasksFixture.map((t) => t.state))].sort();
    expect(heads).toEqual([...states.filter((s) => s !== 'merged'), 'merged']);
  });

  it('AC2 a task owned by unknown goes in the last, unassigned lane', () => {
    const orphan = { ...tasksFixture[0]!, id: 't-orphan', developers: [] };
    load([...tasksFixture, orphan]);
    render(<Lanes />);
    const shown = lanesShown();
    expect(shown.at(-1)).toBe('unassigned');
    expect(shown.slice(0, -1)).toEqual([...shown.slice(0, -1)].sort());
    const cell = screen.getByTestId(`lane-unassigned-${orphan.state}`);
    expect(within(cell).getByTestId(`lane-chip-${keyOf(orphan)}`)).toBeInTheDocument();
  });

  it('AC3 shows the ticket key, the short id, and a PR chip only when pr is set', () => {
    const base = tasksFixture[0]!;
    const a = { ...base, id: 't-a', short: 'sa', external: 'jira:PROJ-1', pr: undefined };
    const b = { ...base, id: 't-b', short: 'sb', external: null, pr: { number: 7 } };
    load([a, b]);
    render(<Lanes />);
    const ca = screen.getByTestId(`lane-chip-${keyOf(a)}`);
    const cb = screen.getByTestId(`lane-chip-${keyOf(b)}`);
    expect(within(ca).getByText('PROJ-1')).toBeInTheDocument();
    expect(ca.querySelector('[data-link="pr"]')).toBeNull();
    expect(within(cb).getByText('sb')).toBeInTheDocument();
    expect(within(cb).getByText('#7')).toBeInTheDocument();
  });

  it('AC3 shows the time in state', () => {
    const t = tasksFixture[0]!;
    const since = new Date(Date.parse(FIXTURE_NOW) - 3 * 3600_000).toISOString();
    useStore.setState({ stateSince: new Map([[keyOf(t), since]]) });
    render(<Lanes />);
    expect(screen.getByTestId(`lane-chip-${keyOf(t)}`)).toHaveTextContent(formatDuration(3 * 3600));
  });

  describe('AC4 transitions', () => {
    let animate: ReturnType<typeof vi.fn>;
    const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
    let jitter = 0;
    let rect: typeof HTMLElement.prototype.getBoundingClientRect;
    beforeEach(() => {
      animate = vi.fn();
      jitter = 0;
      proto.animate = animate;
      rect = HTMLElement.prototype.getBoundingClientRect;
      // Lay chips out by their state column so a state change moves them.
      HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        const x = this.dataset.state ? columns.indexOf(this.dataset.state) * 100 + jitter : 0;
        return { left: x, top: 0, right: x, bottom: 0, width: 0, height: 0, x, y: 0 } as DOMRect;
      };
    });
    afterEach(() => {
      delete proto.animate;
      HTMLElement.prototype.getBoundingClientRect = rect;
    });

    const move = () => {
      const t = tasksFixture.find((x) => x.state === 'planned')!;
      render(<Lanes />);
      act(() => {
        useStore.setState((s) => ({
          tasks: new Map(s.tasks).set(keyOf(t), { ...t, state: 'implementing' }),
        }));
      });
      return t;
    };

    it('moves the chip and animates its transform over 300 ms', () => {
      const t = move();
      const cell = screen.getByTestId(`lane-${owner(t)}-implementing`);
      const chip = within(cell).getByTestId(`lane-chip-${keyOf(t)}`);
      expect(animate).toHaveBeenCalledTimes(1);
      expect(animate.mock.instances[0]).toBe(chip);
      const [frames, opts] = animate.mock.calls[0]!;
      expect(frames[0].transform).toBe('translate(-100px, 0px)');
      expect(Object.keys(frames[0])).toEqual(['transform']);
      expect(opts.duration).toBe(300);
    });

    it('does not animate again when a re-render moves no chip', () => {
      move();
      animate.mockClear();
      jitter = 7; // as if measured mid-glide
      act(() => {
        useStore.setState((s) => ({ tasks: new Map(s.tasks) }));
      });
      expect(animate).not.toHaveBeenCalled();
    });

    it('does not animate under reduced motion', () => {
      reduced.value = true;
      const t = move();
      const cell = screen.getByTestId(`lane-${owner(t)}-implementing`);
      expect(within(cell).getByTestId(`lane-chip-${keyOf(t)}`)).toBeInTheDocument();
      expect(animate).not.toHaveBeenCalled();
    });
  });

  it('AC5 a developer filter removes the other developers lanes', () => {
    render(<Lanes />);
    expect(lanesShown().length).toBeGreaterThan(1);
    act(() => useStore.getState().setFilters({ developers: ['ada'] }));
    expect(lanesShown()).toEqual(['ada']);
  });

  it('AC6 clicking a chip sets the task selection', () => {
    const t = tasksFixture[3]!;
    render(<Lanes />);
    fireEvent.click(screen.getByTestId(`lane-chip-${keyOf(t)}`));
    expect(useStore.getState().selection).toEqual({ kind: 'task', key: keyOf(t) });
  });
});

describe('scroll hint', () => {
  const dims = { scrollWidth: 0, clientWidth: 0, scrollLeft: 0 };
  const saved = new Map<string, PropertyDescriptor | undefined>();
  beforeEach(() => {
    for (const k of Object.keys(dims) as (keyof typeof dims)[]) {
      saved.set(k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k));
      Object.defineProperty(HTMLElement.prototype, k, {
        configurable: true,
        get: () => dims[k],
        set: (v: number) => {
          dims[k] = v;
        },
      });
    }
  });
  afterEach(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(HTMLElement.prototype, k, d);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
    }
  });

  it('AC1 shows a text hint when overflowing and not at the right end', () => {
    Object.assign(dims, { scrollWidth: 1000, clientWidth: 400, scrollLeft: 0 });
    render(<Lanes />);
    expect(screen.getByTestId('lanes-scroll-hint')).toHaveTextContent(/more columns/i);
  });

  it('AC2 is absent without overflow and hides within 1 px of the right end', () => {
    Object.assign(dims, { scrollWidth: 400, clientWidth: 400, scrollLeft: 0 });
    const { unmount } = render(<Lanes />);
    expect(screen.queryByTestId('lanes-scroll-hint')).toBeNull();
    unmount();

    Object.assign(dims, { scrollWidth: 1000, clientWidth: 400, scrollLeft: 0 });
    render(<Lanes />);
    expect(screen.getByTestId('lanes-scroll-hint')).toBeInTheDocument();
    dims.scrollLeft = 599;
    fireEvent.scroll(screen.getByTestId('lanes'));
    expect(screen.queryByTestId('lanes-scroll-hint')).toBeNull();
    dims.scrollLeft = 100;
    fireEvent.scroll(screen.getByTestId('lanes'));
    expect(screen.getByTestId('lanes-scroll-hint')).toBeInTheDocument();
    dims.scrollWidth = 400;
    fireEvent(window, new Event('resize'));
    expect(screen.queryByTestId('lanes-scroll-hint')).toBeNull();
  });

  it('AC3 lets clicks pass through and keeps the hint outside the chip tree', () => {
    Object.assign(dims, { scrollWidth: 1000, clientWidth: 400, scrollLeft: 0 });
    render(<Lanes />);
    const hint = screen.getByTestId('lanes-scroll-hint');
    expect(screen.getByTestId('lanes').contains(hint)).toBe(false);
    const t = tasksFixture[0]!;
    fireEvent.click(screen.getByTestId(`lane-chip-${keyOf(t)}`));
    expect(useStore.getState().selection).toEqual({ kind: 'task', key: keyOf(t) });
  });
});
