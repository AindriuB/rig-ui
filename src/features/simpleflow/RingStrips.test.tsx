import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { api } from '../../api/client';
import type { FeedItem, FlowSnapshot, FlowWorkflow, Me } from '../../api/types';
import { flowFixture } from '../../api/fixtures/flow';
import kitLoop from './fixtures/workflows/kit-loop-v7.json';
import { RingStrips } from './RingStrips';
import { flowHref, parseFilters, useUrlFilters, type PageFilters } from './url';
import type { Flow } from './useFlow';

class FakeES {
  static instances: FakeES[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeES.instances.push(this);
  }
  close() {
    this.closed = true;
  }
}
const stream = () => FakeES.instances.at(-1)!;

let widths: (width: number) => void;
let hidden = false;
let reducedMotion = false;

beforeEach(() => {
  vi.useFakeTimers();
  FakeES.instances = [];
  hidden = false;
  reducedMotion = false;
  const observers: ResizeObserverCallback[] = [];
  widths = (width) =>
    act(() =>
      observers.forEach((cb) =>
        cb([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver),
      ),
    );
  vi.stubGlobal('EventSource', FakeES);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: ResizeObserverCallback) {
        observers.push(cb);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: reducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.spyOn(api, 'getMe').mockResolvedValue({} as Me);
  window.history.replaceState(null, '', '/flow');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type State = FlowWorkflow['states'][number];
const workflow = (
  version: number,
  counts: Record<string, Partial<State>> = {},
  more: Partial<FlowWorkflow> = {},
): FlowWorkflow => ({
  name: 'kit-loop',
  version,
  basis: 'declared',
  initial: 'planned',
  oldInitial: 0,
  edges: kitLoop.edges.map((e) => ({ ...e, declared: true })),
  states: kitLoop.states.map((s) => {
    const c = { yours: 0, stuck: 0, onTrack: 0, unassessed: 0, finished: 0, ...counts[s.name] };
    const open = c.yours + c.stuck + c.onTrack + c.unassessed;
    return { ...s, declared: true, ...c, open };
  }),
  ...more,
});

const page = { ...flowFixture } as FlowSnapshot;
const flowOf = (strips: FlowWorkflow[], more: Partial<Flow> = {}): Flow => ({
  page,
  strips,
  shown: parseFilters(''),
  phase: 'loaded',
  stale: false,
  epoch: 0,
  hqVersion: undefined,
  refresh: vi.fn(),
  ...more,
});

function Page({ flow }: { flow: Flow }) {
  const [filters, setFilters] = useUrlFilters(parseFilters, flowHref);
  return <RingStrips flow={flow} filters={filters} setFilters={setFilters} />;
}

const strip = (name: string) => screen.getByRole('region', { name });
const rings = (name: string) =>
  within(within(strip(name)).getByRole('list'))
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label'));

const move = (from: string, to: string, more: Partial<FeedItem> = {}) =>
  ({
    repo: 'rig',
    developer: 'ada',
    workflow: { name: 'kit-loop', version: 7 },
    event: { kind: 'transition', data: { from, to } },
    ...more,
  }) as FeedItem;
function batch(...items: FeedItem[]) {
  act(() => {
    for (const item of items) stream().onmessage?.({ data: JSON.stringify(item) } as MessageEvent);
    vi.advanceTimersByTime(3000);
  });
}
const marks = (kind: 'dot' | 'pulse', name?: string) =>
  [...(name ? strip(name) : document.body).querySelectorAll(`[data-mark="${kind}"]`)].map(
    (el) => el as HTMLElement,
  );
const dots = (name?: string) =>
  marks('dot', name).map((d) => [d.dataset.from, d.dataset.to, d.dataset.way, d.textContent]);
const pulsing = (name: string) => marks('pulse', name).map((p) => p.dataset.ring);
const two = () => [workflow(7), workflow(8)];
const withState = (w: FlowWorkflow, name: string): FlowWorkflow => ({
  ...w,
  states: [...w.states, { ...w.states[0]!, name }],
});
const shown = (filters: Partial<PageFilters>) => ({ ...parseFilters(''), ...filters });
// Another team comes first, so only the team named by the filter gives the right repositories.
const core = (...repos: string[]) => ({
  items: [
    { name: 'platform', members: [], repos: ['rig-ui'], createdAt: '' },
    { name: 'core', members: [], repos, createdAt: '' },
  ],
});
const quiet = () => screen.queryByText(/No change has arrived/);

describe('rings', () => {
  it('draws the rings of kit-loop version 7 in order with their counts', () => {
    const flow = flowOf([
      workflow(7, {
        planned: { onTrack: 4 },
        implementing: { yours: 1, stuck: 2 },
        merged: { finished: 6 },
        changes: { stuck: 1 },
      }),
    ]);
    render(<Page flow={flow} />);
    expect(rings('kit-loop v7')).toEqual([
      'planned, 4',
      'implementing, 3, 1 yours',
      'reviewed, 0',
      'verified, 0',
      'pr_open, 0',
      'ci_green, 0',
      'ready, 0',
      'Finished, 6, 6 merged',
    ]);
    const side = within(strip('kit-loop v7')).getByRole('group', { name: 'Off the main path' });
    expect(
      within(side)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['changes 1']);
  });

  it('hides the side line with no open tasks there, and says when rings are observed', () => {
    render(<Page flow={flowOf([workflow(7, {}, { basis: 'observed' })])} />);
    expect(screen.queryByRole('group', { name: 'Off the main path' })).toBeNull();
    expect(strip('kit-loop v7')).toHaveTextContent('Based on activity so far');
  });

  it('filters through the URL from a ring and clears on a second choice', () => {
    render(<Page flow={flowOf([workflow(7, { changes: { stuck: 1 } })])} />);
    const ring = () => screen.getByRole('button', { name: 'Finished, 0, last 7 days' });
    expect(ring()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(ring());
    expect(parseFilters(window.location.search)).toMatchObject({
      workflow: 'kit-loop v7',
      states: ['approved', 'dropped', 'merged'],
    });
    expect(ring()).toHaveAttribute('aria-pressed', 'true');
    expect(rings('kit-loop v7')).toHaveLength(8);
    fireEvent.click(ring());
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'changes, 1' }));
    expect(parseFilters(window.location.search).states).toEqual(['changes']);
  });

  it('keeps the other page filters when a ring is chosen and chosen again', () => {
    window.history.replaceState(null, '', '/flow?team=core&repo=rig&dev=ada');
    vi.spyOn(api, 'getTeams').mockResolvedValue(core('rig'));
    render(<Page flow={flowOf([workflow(7)])} />);
    const ring = () => screen.getByRole('button', { name: 'Finished, 0, last 7 days' });
    const others = { team: 'core', repos: ['rig'], developers: ['ada'] };
    fireEvent.click(ring());
    expect(parseFilters(window.location.search)).toMatchObject({
      ...others,
      workflow: 'kit-loop v7',
    });
    fireEvent.click(ring());
    expect(parseFilters(window.location.search)).toEqual({ ...others, states: [] });
  });

  it('presses a chosen ring in its own strip only', () => {
    render(<Page flow={flowOf(two())} />);
    const finished = (name: string) =>
      within(strip(name)).getByRole('button', { name: 'Finished, 0, last 7 days' });
    fireEvent.click(finished('kit-loop v7'));
    expect(finished('kit-loop v7')).toHaveAttribute('aria-pressed', 'true');
    expect(finished('kit-loop v8')).toHaveAttribute('aria-pressed', 'false');
  });

  it('presses an off-path state and clears it on a second choice', () => {
    render(<Page flow={flowOf([workflow(7, { changes: { stuck: 1 } })])} />);
    const side = () => screen.getByRole('button', { name: 'changes, 1' });
    fireEvent.click(side());
    expect(side()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(side());
    expect(side()).toHaveAttribute('aria-pressed', 'false');
    expect(window.location.search).toBe('');
  });

  it('can clear a chosen side state that has no open tasks left', () => {
    window.history.replaceState(
      null,
      '',
      flowHref(shown({ workflow: 'kit-loop v7', states: ['changes'] })),
    );
    render(<Page flow={flowOf([workflow(7)])} />);
    fireEvent.click(screen.getByRole('button', { name: 'changes, 0', pressed: true }));
    expect(window.location.search).toBe('');
  });

  it('shows three strips, then the rest, and holds their order through live refreshes', () => {
    const four = (open: number[]) =>
      open.map((n, i) => workflow(i + 1, { planned: { onTrack: n } }));
    const titles = () => screen.getAllByRole('heading').map((h) => h.textContent);
    const { rerender } = render(<Page flow={flowOf(four([1, 4, 3, 2]))} />);
    expect(titles()).toEqual(['kit-loop v2', 'kit-loop v3', 'kit-loop v4']);
    rerender(<Page flow={flowOf(four([9, 4, 3, 2]))} />);
    expect(titles()).toEqual(['kit-loop v2', 'kit-loop v3', 'kit-loop v4']);
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }));
    expect(titles()).toEqual(['kit-loop v2', 'kit-loop v3', 'kit-loop v4', 'kit-loop v1']);
  });

  it('starts each segment of a ring where the one before it ends', () => {
    render(<Page flow={flowOf([workflow(7, { reviewed: { stuck: 2, onTrack: 1 } })])} />);
    const ring = screen.getByRole('button', { name: 'reviewed, 3, 2 stuck' });
    expect(
      [...ring.querySelectorAll('[data-segment]')].map((s) => s.getAttribute('stroke-dashoffset')),
    ).toEqual(['0', '-2']);
  });

  it('turns vertical below 72px a ring, with the same order and text', () => {
    render(<Page flow={flowOf([workflow(7, { reviewed: { stuck: 2, onTrack: 1 } })])} />);
    const list = () => within(strip('kit-loop v7')).getByRole('list');
    const drawn = () => {
      const ring = within(list()).getByRole('button', { name: 'reviewed, 3, 2 stuck' });
      for (const text of ['reviewed', '3', '2 stuck'])
        expect(within(ring).getByText(text)).toBeInTheDocument();
      expect(
        [...ring.querySelectorAll('[data-segment]')].map((s) => [
          s.getAttribute('data-segment'),
          s.getAttribute('data-count'),
        ]),
      ).toEqual([
        ['stuck', '2'],
        ['on_track', '1'],
      ]);
    };
    widths(8 * 72);
    expect(list().closest('[data-layout]')).toHaveAttribute('data-layout', 'row');
    drawn();
    const wide = list().textContent;
    widths(8 * 72 - 1);
    expect(list().closest('[data-layout]')).toHaveAttribute('data-layout', 'column');
    drawn();
    expect(list().textContent).toBe(wide);
  });
});

describe('motion', () => {
  const show = (flow = flowOf([workflow(7)])) => {
    const view = render(<Page flow={flow} />);
    return { flow, ...view };
  };

  it('draws a dot between two rings and pulses both for five minutes', () => {
    const { flow } = show();
    expect(marks('pulse')).toHaveLength(0);
    batch(move('implementing', 'reviewed'));
    expect(dots()).toEqual([['state:implementing', 'state:reviewed', 'forward', '']]);
    expect(pulsing('kit-loop v7')).toEqual(['state:implementing', 'state:reviewed']);
    expect(flow.refresh).toHaveBeenCalledExactlyOnceWith('live');
    act(() => vi.advanceTimersByTime(3000));
    expect(dots()).toEqual([]);
    act(() => vi.advanceTimersByTime(5 * 60_000 - 3001));
    expect(marks('pulse')).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(marks('pulse')).toHaveLength(0);
  });

  it.each([
    ['forward', 'implementing', 'verified'],
    ['return', 'verified', 'implementing'],
  ])('runs a %s dot between the centres of rings two apart', (way, from, to) => {
    show();
    batch(move(from, to));
    expect(dots()).toEqual([[`state:${from}`, `state:${to}`, way, '']]);
    // Eight rings: the second centre is at 1.5/8 and the fourth is 2/8 further on.
    const run = marks('dot')[0]!.closest<HTMLElement>('.rs-run')!;
    expect(run.style.getPropertyValue('--rs-start')).toBe('18.75%');
    expect(run.style.getPropertyValue('--rs-length')).toBe('25%');
  });

  it('only pulses for a move inside a ring', () => {
    const { flow } = show();
    batch(move('dropped', 'merged'));
    expect(dots()).toEqual([]);
    expect(pulsing('kit-loop v7')).toEqual(['final']);
    expect(flow.refresh).toHaveBeenCalledOnce();
  });

  it('only pulses the main-path ring of a move to or from a side state', () => {
    show();
    batch(move('reviewed', 'changes'), move('changes', 'implementing'));
    expect(dots()).toEqual([]);
    expect(pulsing('kit-loop v7').sort()).toEqual(['state:implementing', 'state:reviewed']);
  });

  it('draws a move naming one of two versions in that strip only', () => {
    show(flowOf(two()));
    batch(move('implementing', 'reviewed', { workflow: { name: 'kit-loop', version: 8 } }));
    expect(dots('kit-loop v8')).toHaveLength(1);
    expect(dots('kit-loop v7')).toEqual([]);
    expect(pulsing('kit-loop v7')).toEqual([]);
  });

  it.each([
    [
      'a null member, fitting several strips',
      move('implementing', 'reviewed', { workflow: null }),
      two(),
    ],
    [
      'a missing member, fitting several strips',
      move('implementing', 'reviewed', { workflow: undefined }),
      two(),
    ],
    [
      'no member, fitting no strip',
      move('implementing', 'elsewhere', { workflow: undefined }),
      two(),
    ],
    [
      'a name with no strip',
      move('implementing', 'reviewed', { workflow: { name: 'other', version: 7 } }),
      [workflow(7)],
    ],
    [
      'a strip lacking a state that another strip holds',
      move('implementing', 'elsewhere'),
      [workflow(7), withState(workflow(8), 'elsewhere')],
    ],
  ])('draws nothing for %s', (_, item, strips) => {
    const { flow } = show(flowOf(strips));
    batch(item);
    expect(dots()).toEqual([]);
    expect(marks('pulse')).toHaveLength(0);
    expect(flow.refresh).toHaveBeenCalledOnce();
  });

  it('draws a move without a workflow when one strip fits', () => {
    show();
    batch(move('implementing', 'reviewed', { workflow: null }));
    expect(dots()).toHaveLength(1);
  });

  it.each([
    ['null', null],
    ['missing', undefined],
  ])('draws and describes a move with a %s workflow under the No workflow filter', (_, member) => {
    const unnamed = workflow(0, {}, { name: '' });
    show(flowOf([unnamed], { shown: shown({ workflow: ' v0' }) }));
    batch(move('implementing', 'reviewed', { workflow: member }));
    expect(dots()).toHaveLength(1);
    expect(marks('pulse')).toHaveLength(2);
    expect(screen.getByText(/1 change: 1 to reviewed/)).toBeInTheDocument();
  });

  it.each<[string, Partial<PageFilters>, Partial<FeedItem>?]>([
    ['repository', { repos: ['other'] }],
    ['developer', { developers: ['ben'] }],
    ['team', { team: 'core' }],
    ['workflow', { workflow: 'kit-loop v8' }],
    ['workflow (member null)', { workflow: 'kit-loop v7' }, { workflow: null }],
    ['workflow (member missing)', { workflow: 'kit-loop v7' }, { workflow: undefined }],
  ])('draws and describes nothing for a move outside the %s filter', async (_, filter, more) => {
    vi.spyOn(api, 'getTeams').mockResolvedValue(core('rig-hq'));
    const { flow } = show(flowOf([workflow(7)], { shown: shown(filter) }));
    await act(async () => {});
    batch(move('implementing', 'reviewed', more));
    expect(marks('dot')).toHaveLength(0);
    expect(marks('pulse')).toHaveLength(0);
    expect(quiet()).toBeInTheDocument();
    expect(flow.refresh).toHaveBeenCalledOnce();
  });

  it('draws a move in a repository of the filtered team', async () => {
    vi.spyOn(api, 'getTeams').mockResolvedValue(core('rig'));
    show(flowOf([workflow(7)], { shown: shown({ team: 'core' }) }));
    await act(async () => {});
    batch(move('implementing', 'reviewed'));
    expect(dots()).toHaveLength(1);
  });

  it('draws a move of a team chosen after the page opened', async () => {
    vi.spyOn(api, 'getTeams').mockResolvedValue(core('rig'));
    const { flow, rerender } = show();
    rerender(<Page flow={{ ...flow, shown: shown({ team: 'core' }) }} />);
    await act(async () => {});
    batch(move('implementing', 'reviewed'));
    expect(dots()).toHaveLength(1);
  });

  it.each([
    ['has not answered', () => new Promise<never>(() => {})],
    ['has failed', () => Promise.reject(new Error('down'))],
  ])('draws nothing under a team filter when getTeams %s', async (_, answer) => {
    vi.spyOn(api, 'getTeams').mockImplementation(answer);
    show(flowOf([workflow(7)], { shown: shown({ team: 'core' }) }));
    await act(async () => {});
    batch(move('implementing', 'reviewed'));
    expect(marks('dot')).toHaveLength(0);
    expect(marks('pulse')).toHaveLength(0);
  });

  it('reads the teams again on the next batch after a failed read, until one succeeds', async () => {
    const getTeams = vi
      .spyOn(api, 'getTeams')
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(core('rig'));
    show(flowOf([workflow(7)], { shown: shown({ team: 'core' }) }));
    await act(async () => {});
    act(() => stream().onerror?.());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    act(() => stream().onopen?.());
    expect(getTeams).toHaveBeenCalledTimes(1);
    batch(move('implementing', 'reviewed'));
    await act(async () => {});
    batch(move('implementing', 'reviewed'));
    expect(dots()).toHaveLength(1);
    expect(getTeams).toHaveBeenCalledTimes(2);
  });

  it('has one read of the teams open at a time', async () => {
    const getTeams = vi
      .spyOn(api, 'getTeams')
      .mockRejectedValueOnce(new Error('down'))
      .mockImplementation(() => new Promise<never>(() => {}));
    show(flowOf([workflow(7)], { shown: shown({ team: 'core' }) }));
    await act(async () => {});
    batch(move('implementing', 'reviewed'));
    batch(move('implementing', 'reviewed'));
    expect(getTeams).toHaveBeenCalledTimes(2);
  });

  it('sends a dot again when the same rings move in the next batch', () => {
    show();
    batch(move('implementing', 'reviewed'));
    const first = marks('dot')[0];
    batch(move('implementing', 'reviewed'));
    expect(dots()).toHaveLength(1);
    expect(marks('dot')[0]).not.toBe(first);
  });

  it('gives the latest change the time its batch arrived', () => {
    vi.setSystemTime(new Date('2026-12-28T10:00:00Z'));
    show();
    batch(move('implementing', 'reviewed'));
    expect(document.querySelector('time')).toHaveAttribute('datetime', '2026-12-28T10:00:03.000Z');
  });

  it('says that motion is off instead of offering Pause under reduced motion', () => {
    reducedMotion = true;
    show();
    expect(screen.getByText(/motion is off/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
  });

  it('keeps only the marks and counts that new filters include', () => {
    const { flow, rerender } = show();
    batch(move('implementing', 'reviewed'), move('verified', 'pr_open', { developer: 'ben' }));
    expect(dots()).toHaveLength(2);
    rerender(<Page flow={{ ...flow, shown: shown({ developers: ['ben'] }) }} />);
    expect(dots()).toEqual([['state:verified', 'state:pr_open', 'forward', '']]);
    expect(pulsing('kit-loop v7')).toEqual(['state:verified', 'state:pr_open']);
    expect(screen.getByText(/1 change: 1 to pr_open/)).toBeInTheDocument();
    rerender(<Page flow={{ ...flow, shown: shown({ developers: ['cy'] }) }} />);
    expect(dots()).toEqual([]);
    expect(marks('pulse')).toHaveLength(0);
    expect(quiet()).toBeInTheDocument();
  });

  it.each<[string, Partial<FeedItem>, Partial<PageFilters>]>([
    ['developer', { developer: 'ben' }, { developers: ['ada'] }],
    ['repository', { repo: 'other' }, { repos: ['rig'] }],
    ['workflow', { workflow: null }, { workflow: 'kit-loop v7' }],
  ])('times a pulse from the last move inside the %s filter', (_, later, filter) => {
    const { flow, rerender } = show();
    batch(move('implementing', 'reviewed'));
    act(() => vi.advanceTimersByTime(4 * 60_000));
    batch(move('implementing', 'reviewed', later));
    rerender(<Page flow={{ ...flow, shown: shown(filter) }} />);
    expect(marks('pulse')).toHaveLength(2);
    act(() => vi.advanceTimersByTime(60_000));
    expect(marks('pulse')).toHaveLength(0);
  });

  it('runs the five minutes of a pulse from the last move', () => {
    show();
    batch(move('implementing', 'reviewed'));
    act(() => vi.advanceTimersByTime(4 * 60_000));
    batch(move('implementing', 'reviewed'));
    act(() => vi.advanceTimersByTime(5 * 60_000 - 1));
    expect(marks('pulse')).toHaveLength(2);
    act(() => vi.advanceTimersByTime(1));
    expect(marks('pulse')).toHaveLength(0);
  });

  it('refreshes once for a batch with no transition', () => {
    const { flow } = show();
    const claim = move('implementing', 'reviewed', {
      event: { kind: 'claim', data: {} } as FeedItem['event'],
    });
    batch(claim, claim);
    expect(flow.refresh).toHaveBeenCalledExactlyOnceWith('live');
    expect(quiet()).toBeInTheDocument();
  });

  it('keeps the latest change through a batch with nothing to describe', () => {
    show(flowOf([workflow(7)], { shown: shown({ repos: ['rig'] }) }));
    batch(move('implementing', 'reviewed'));
    batch(
      move('implementing', 'reviewed', { event: { kind: 'claim', data: {} } as FeedItem['event'] }),
    );
    batch(move('reviewed', 'verified', { repo: 'other' }));
    expect(screen.getByText(/1 change: 1 to reviewed/)).toBeInTheDocument();
  });

  it('refreshes but draws nothing for a hidden tab or after a reconnect', async () => {
    const { flow } = show();
    hidden = true;
    batch(move('implementing', 'reviewed'));
    hidden = false;
    expect(flow.refresh).toHaveBeenCalledTimes(1);
    act(() => stream().onerror?.());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    act(() => stream().onopen?.());
    expect(flow.refresh).toHaveBeenCalledTimes(2);
    expect(flow.refresh).toHaveBeenLastCalledWith('live');
    expect(marks('dot')).toHaveLength(0);
    expect(marks('pulse')).toHaveLength(0);
  });

  it('draws nothing while paused, and still refreshes and describes the change', () => {
    const { flow } = show();
    batch(move('implementing', 'reviewed'));
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(marks('dot')).toHaveLength(0);
    expect(marks('pulse')).toHaveLength(0);
    batch(move('reviewed', 'verified'));
    expect(flow.refresh).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/1 change: 1 to verified/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(pulsing('kit-loop v7')).not.toContain('state:verified');
  });

  it('draws nothing with reduced motion', () => {
    reducedMotion = true;
    const { flow } = show();
    batch(move('implementing', 'reviewed'));
    expect(marks('dot')).toHaveLength(0);
    expect(marks('pulse')).toHaveLength(0);
    expect(flow.refresh).toHaveBeenCalledOnce();
  });

  it('draws one counted dot for a ring pair and another for the way back', () => {
    show();
    const there = move('implementing', 'reviewed');
    batch(there, there, there, move('reviewed', 'implementing'));
    expect(dots()).toEqual([
      ['state:implementing', 'state:reviewed', 'forward', '3'],
      ['state:reviewed', 'state:implementing', 'return', ''],
    ]);
  });

  it('refreshes at most once per batch under load', () => {
    const { flow } = show();
    for (let i = 0; i < 100; i++) {
      act(() => {
        stream().onmessage?.({ data: JSON.stringify(move('ready', 'merged')) } as MessageEvent);
        vi.advanceTimersByTime(100);
      });
    }
    act(() => vi.advanceTimersByTime(3000));
    expect(vi.mocked(flow.refresh).mock.calls.length).toBeGreaterThan(0);
    expect(vi.mocked(flow.refresh).mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('hides dots and pulses from assistive technology and closes the stream on unmount', () => {
    const { unmount } = show();
    batch(move('implementing', 'reviewed'));
    for (const mark of [...marks('dot'), ...marks('pulse')])
      expect(mark.closest('[aria-hidden="true"]')).not.toBeNull();
    const source = stream();
    unmount();
    expect(source.closed).toBe(true);
  });
});
