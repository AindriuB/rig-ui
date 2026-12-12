import { tasksFixture } from '../../api/fixtures';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import type { FeedItem, RigEvent } from '../../api/types';
import { resetStore, useStore, type StoredEvent } from '../../state';
import { EventsPanel, describe as describeItem, displayKind } from './index';

let seq = 0;
function item(
  kind: RigEvent['kind'],
  data: unknown,
  o: Partial<FeedItem> & { time?: string } = {},
): FeedItem {
  seq++;
  const { time = '2026-11-30T10:00:00.000Z', ...rest } = o;
  return {
    repo: 'rig-hq',
    task: 't-1',
    developer: 'ann',
    clone: 'c',
    receivedAt: time,
    event: { v: 1, id: `e${seq}`, seq, time, actor: 'ann', kind, data } as RigEvent,
    ...rest,
  };
}

const stored = (items: FeedItem[]): StoredEvent[] =>
  items.map((i, n) => ({ cursor: String(n), item: i, event: i.event }));

const tr = (
  o?: Partial<FeedItem> & { time?: string },
  data: object = { from: 'planned', to: 'implementing' },
) => item('transition', data, o);

beforeEach(() => {
  resetStore();
  seq = 0;
});
afterEach(() => vi.restoreAllMocks());

describe('displayKind and describe', () => {
  it('maps every kind', () => {
    expect(displayKind(tr())).toBe('transition');
    expect(displayKind(tr({}, { from: 'a', to: 'b', pr: 12 }))).toBe('tracker');
    for (const k of ['tracker-sync', 'tracker-report', 'tracker-push'] as const)
      expect(displayKind(item(k, {}))).toBe('tracker');
    expect(displayKind(item('external', { ref: 'jira:PROJ-1' }))).toBe('tracker');
    expect(displayKind(item('finding', {}))).toBe('finding');
    expect(displayKind(item('finding-status', {}))).toBe('finding');
    expect(displayKind(item('note', {}))).toBe('note');
    expect(displayKind(item('created', {}))).toBe('created');
    expect(displayKind(item('field', { name: 'x', value: 1 }))).toBe('other');
    expect(displayKind(item('count', { name: 'x', value: 1 }))).toBe('other');
    expect(displayKind(item('parent', {}))).toBe('other');
  });

  it('describes', () => {
    expect(describeItem(tr())).toBe('planned → implementing');
    expect(describeItem(tr({}, { from: 'a', to: 'b', pr: 12 }))).toBe('opened PR #12');
    expect(describeItem(tr({}, { from: 'a', to: 'b', pr: { number: 7 } }))).toBe('opened PR #7');
    expect(describeItem(item('finding', { status: 'open' }))).toBe('finding open');
    expect(describeItem(item('finding-status', { status: 'fixed' }))).toBe('finding fixed');
    expect(describeItem(item('external', { ref: 'jira:PROJ-1' }))).toBe('ticket PROJ-1');
    expect(describeItem(item('created', {}))).toBe('task created');
  });
});

describe('Events tab', () => {
  it('shows the buffer newest first and applies filters', () => {
    const a = tr({ repo: 'rig-hq', developer: 'ann' });
    const b = item('note', {}, { repo: 'rig', developer: 'bob', task: 't-2' });
    const c = item('created', {}, { repo: 'rig-ui', developer: 'ann', task: 't-3' });
    useStore.setState({
      events: stored([c, b, a]),
      teams: [{ name: 'platform', members: [], repos: ['rig', 'rig-hq'], createdAt: '' }],
    });
    render(<EventsPanel />);
    const repos = () =>
      screen.getAllByRole('listitem').map((li) => li.querySelector('.ev-repo')!.textContent);
    expect(repos()).toEqual(['rig-ui', 'rig', 'rig-hq']);
    act(() => useStore.getState().setFilters({ team: 'platform' }));
    expect(repos()).toEqual(['rig', 'rig-hq']);
    act(() => useStore.getState().toggleRepo('rig-hq'));
    expect(repos()).toEqual(['rig-hq']);
    act(() => useStore.getState().clearFilters());
    act(() => useStore.getState().toggleDeveloper('bob'));
    expect(repos()).toEqual(['rig']);
  });

  it('is a polite live region with a count', () => {
    useStore.setState({ events: stored([tr()]) });
    render(<EventsPanel />);
    expect(screen.getByRole('list')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('1 events')).toBeInTheDocument();
  });

  it('keeps existing row nodes when a new event arrives', () => {
    const a = tr();
    const b = item('note', {});
    useStore.setState({ events: [{ cursor: 'c1', item: a, event: a.event }] });
    render(<EventsPanel />);
    const before = screen.getAllByRole('listitem')[0];
    act(() =>
      useStore.setState({
        events: [
          { cursor: 'c2', item: b, event: b.event },
          { cursor: 'c1', item: a, event: a.event },
        ],
      }),
    );
    expect(screen.getAllByRole('listitem')[1]).toBe(before);
  });

  it('opens the run on click only for rows with a task', () => {
    useStore.setState({ events: stored([item('note', {}, { task: null }), tr()]) });
    render(<EventsPanel />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button'));
    expect(useStore.getState().runTask).toBe('rig-hq/t-1');
    expect(useStore.getState().portalTab).toBe('run');
  });

  it('renders tracker and PR chips', () => {
    useStore.setState({
      events: stored([
        item('external', { ref: 'jira:PROJ-1' }),
        tr({}, { from: 'a', to: 'b', pr: 12 }),
      ]),
    });
    render(<EventsPanel />);
    const [first, second] = screen.getAllByRole('listitem');
    expect(within(first!).getByText('PROJ-1')).toHaveAttribute('data-link', 'tracker');
    expect(within(second!).getByText('#12')).toHaveAttribute('data-link', 'pr');
  });

  it('renders the prompt and a blinking cursor, still under reduced motion', () => {
    const { unmount } = render(<EventsPanel />);
    expect(screen.getByText(/\$ rig-hq events --follow/)).toBeInTheDocument();
    expect(document.querySelector('.ev-cursor')).toHaveAttribute('data-animated', 'true');
    unmount();
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      render(<EventsPanel />);
      expect(document.querySelector('.ev-cursor')).toHaveAttribute('data-animated', 'false');
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('row', () => {
  it('shows local time, kind, repo, task, avatar and subject', () => {
    const t = '2026-11-30T10:05:09.000Z';
    useStore.setState({ events: stored([tr({ time: t })]) });
    render(<EventsPanel />);
    const d = new Date(t);
    const p = (n: number) => String(n).padStart(2, '0');
    const li = screen.getByRole('listitem');
    expect(
      within(li).getByText(`${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`),
    ).toBeInTheDocument();
    expect(within(li).getByText('transition')).toBeInTheDocument();
    expect(within(li).getByText('t-1')).toBeInTheDocument();
    expect(within(li).getByText('ann', { selector: '.ev-subject' })).toBeInTheDocument();
    expect(within(li).getByTitle('ann')).toBeInTheDocument();
  });

  it('prefers the task short name', () => {
    useStore.setState({
      events: stored([tr()]),
      tasks: new Map([['rig-hq/t-1', { short: '07-shell' } as never]]),
    });
    render(<EventsPanel />);
    expect(screen.getByText('07-shell')).toBeInTheDocument();
  });
});

describe('Findings tab', () => {
  it('lists only finding kinds, newest first, including audit results', async () => {
    const f1 = item('finding', {}, { time: '2026-11-30T09:00:00.000Z' });
    const f2 = item('finding-status', { status: 'fixed' }, { time: '2026-11-30T11:00:00.000Z' });
    useStore.setState({ events: stored([tr(), f1, item('note', {})]) });
    vi.spyOn(api, 'getEvents').mockResolvedValue({ items: [f2], next: 'x' });
    render(<EventsPanel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Audit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(api.getEvents).toHaveBeenCalled());
    vi.mocked(api.getEvents).mockResolvedValue({ items: [], next: 'x' });
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    fireEvent.click(screen.getByRole('tab', { name: 'Findings' }));
    const descs = screen
      .getAllByRole('listitem')
      .map((li) => li.querySelector('.ev-desc')!.textContent);
    expect(descs).toEqual(['finding fixed', 'finding open']);
  });
});

describe('Audit tab', () => {
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('prefills from the store filters', () => {
    useStore.setState({ eventsTab: 'audit' });
    useStore.getState().toggleDeveloper('ann');
    useStore.getState().toggleRepo('rig');
    render(<EventsPanel />);
    expect(screen.getByLabelText('Developer')).toHaveValue('ann');
    expect(screen.getByLabelText('Repo')).toHaveValue('rig');
  });

  it('pages from the beginning and keeps matching items', async () => {
    const hit = tr({ developer: 'ann' }, { from: 'a', to: 'in-window' });
    const early = tr({ developer: 'ann', time: '2026-11-29T10:00:00.000Z' });
    const other = tr({ developer: 'bob' });
    const spy = vi
      .spyOn(api, 'getEvents')
      .mockResolvedValueOnce({ items: [hit, early, other], next: '3' })
      .mockResolvedValueOnce({ items: [], next: '3' });
    useStore.setState({ eventsTab: 'audit' });
    render(<EventsPanel />);
    fill('Developer', 'ann');
    fill('From', '2026-11-30T00:00');
    fill('To', '2026-11-30T23:59');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByText('a → in-window');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(spy.mock.calls[0]![0]).toEqual({ limit: 1000 });
    expect(spy.mock.calls[1]![0]).toEqual({ since: '3', limit: 1000 });
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('stops after 20 pages and Load more resumes from the stored cursor', async () => {
    let n = 0;
    const spy = vi.spyOn(api, 'getEvents').mockImplementation(async () => {
      n++;
      return { items: [tr({ developer: 'ann' })], next: `c${n}` };
    });
    useStore.setState({ eventsTab: 'audit' });
    render(<EventsPanel />);
    fill('Developer', 'ann');
    fill('Repo', 'rig-hq');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const more = await screen.findByRole('button', { name: 'Load more' });
    expect(spy).toHaveBeenCalledTimes(20);
    expect(screen.getAllByRole('listitem')).toHaveLength(20);
    fireEvent.click(more);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(40));
    expect(spy.mock.calls[20]![0]).toEqual({ since: 'c20', limit: 1000 });
    await screen.findByRole('button', { name: 'Load more' });
    expect(screen.getAllByRole('listitem')).toHaveLength(40);
  });

  it('shows an error and keeps the cursor to retry', async () => {
    vi.spyOn(api, 'getEvents').mockRejectedValue(new Error('down'));
    useStore.setState({ eventsTab: 'audit' });
    render(<EventsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('down');
  });
});

describe('graph linking', () => {
  const wf = {
    name: 'kit',
    version: 1,
    states: [
      { name: 'planned', final: false, count: 0 },
      { name: 'implementing', final: false, count: 0 },
      { name: 'reviewing', final: false, count: 0 },
    ],
    edges: [
      { from: 'planned', to: 'implementing', count: 0 },
      { from: 'implementing', to: 'reviewing', count: 0 },
      { from: 'reviewing', to: 'implementing', count: 0 },
    ],
  };
  const withWf = () =>
    useStore.setState({
      workflows: [wf],
      tasks: new Map([
        [
          'rig-hq/t-1',
          { ...tasksFixture[0]!, repo: 'rig-hq', id: 't-1', workflow: { name: 'kit', version: 1 } },
        ],
      ]),
    });
  it('does not attach unknown or other-version tasks to the active graph', () => {
    withWf();
    useStore.setState({
      workflows: [wf, { ...wf, version: 2 }],
      queueWorkflow: 'kit v2',
      events: stored([tr({ task: 'missing' }), tr({}, { from: 'reviewing', to: 'implementing' })]),
    });
    render(<EventsPanel />);
    expect(screen.queryByRole('button', { name: /Select state/ })).not.toBeInTheDocument();
    expect(screen.queryByText('sent back')).not.toBeInTheDocument();
  });
  const rowOf = (id: string) => screen.getByTestId(`ev-to-${id}`).closest('li')!;

  it('shows swatches for from and to', () => {
    withWf();
    const a = tr();
    useStore.setState({ events: stored([a]) });
    render(<EventsPanel />);
    const li = rowOf(a.event.id);
    const sw = li.querySelectorAll<HTMLElement>('.ev-swatch');
    expect(sw).toHaveLength(2);
    expect(sw[0]!.style.background).not.toBe('');
    expect(sw[0]!.style.background).not.toBe(sw[1]!.style.background);
    expect(li).toHaveTextContent('planned → implementing');
  });

  it('tags rework transitions as sent back', () => {
    withWf();
    useStore.setState({
      events: stored([tr({}, { from: 'reviewing', to: 'implementing' }), tr()]),
    });
    render(<EventsPanel />);
    expect(screen.getAllByText('sent back')).toHaveLength(1);
  });

  it('sets event focus on hover and clears it on leave; not for other rows', () => {
    const a = tr();
    const n = item('note', {});
    useStore.setState({ events: stored([a, n]) });
    render(<EventsPanel />);
    const [first, second] = screen.getAllByRole('listitem');
    fireEvent.mouseEnter(first!);
    expect(useStore.getState().focus).toEqual({ kind: 'event', eventId: a.event.id });
    fireEvent.mouseLeave(first!);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    fireEvent.mouseEnter(second!);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
  });

  it('Audit rows set no focus on hover and carry no data-focus', async () => {
    const a = tr();
    const spy = vi
      .spyOn(api, 'getEvents')
      .mockResolvedValueOnce({ items: [a], next: 'c' })
      .mockResolvedValueOnce({ items: [], next: 'c' });
    useStore.setState({ eventsTab: 'audit' });
    render(<EventsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await screen.findByRole('button', { name: 'Search' });
    const li = (await screen.findAllByRole('listitem'))[0]!;
    fireEvent.mouseEnter(li);
    expect(useStore.getState().focus).toEqual({ kind: 'none' });
    act(() => useStore.getState().setFocus({ kind: 'event', eventId: a.event.id }));
    expect(li).not.toHaveAttribute('data-focus');
  });

  it('selects the destination state without opening the run', () => {
    withWf();
    const a = tr();
    useStore.setState({ events: stored([a]) });
    render(<EventsPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Select state implementing' }));
    expect(useStore.getState().selection).toEqual({
      kind: 'state',
      workflow: 'kit v1',
      state: 'implementing',
    });
    expect(useStore.getState().runTask).toBeNull();
  });

  it('marks rows lit or dim from the focus, and none without focus', () => {
    withWf();
    const a = tr();
    const b = tr({}, { from: 'implementing', to: 'reviewing' });
    useStore.setState({ events: stored([a, b]) });
    render(<EventsPanel />);
    const [r1, r2] = screen.getAllByRole('listitem');
    expect(r1).not.toHaveAttribute('data-focus');
    act(() => useStore.getState().setFocus({ kind: 'event', eventId: a.event.id }));
    expect(r1).toHaveAttribute('data-focus', 'lit');
    expect(r2).toHaveAttribute('data-focus', 'dim');
  });

  it('flashes the landing row for about 1.5 s', () => {
    vi.useFakeTimers();
    try {
      const a = tr();
      useStore.setState({ events: stored([a]) });
      render(<EventsPanel />);
      const li = screen.getByRole('listitem');
      expect(li).not.toHaveClass('ev-flash');
      act(() => useStore.getState().land(a.event.id));
      expect(li).toHaveClass('ev-flash');
      act(() => void vi.advanceTimersByTime(1600));
      expect(li).not.toHaveClass('ev-flash');
    } finally {
      vi.useRealTimers();
    }
  });
});
